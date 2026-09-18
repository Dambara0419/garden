// ============================================================================
// 解説の途中に挟まるクイズの採点と、復習の予定づくり。
//
// クイズは 4 種類ある。
//   choice  … 選択肢から 1 つ選ぶ
//   multi   … 選択肢から複数選ぶ
//   predict … SQL の結果を予想する。答え合わせの後に実際に実行して見せる
//   sql     … 短い SQL を書く。模範解答と結果を比べる
//
// 答えた結果は app.quiz_attempts（毎回の記録）と app.quiz_results（今の状態）の
// 両方に残す。次にいつ出すかは Leitner 方式で決める。
//
// 教材そのものは読まない。読むのは content.ts で、ここは読み込まれたクイズ
// （QuizContent。答えが入っている）を受け取って採点するだけ。
// ============================================================================

import type { QuizContent } from './content.js';
import { query, withRollback } from './db.js';
import { compareResults, lastResultStatement, matchesPredict } from './grader.js';
import { applyStatementTimeout, executeSql } from './runner.js';
import type { GradeResult, QuizAnswerResult, QuizForClient, ResultDiff, RunResult } from './types.js';

// ---------------------------------------------------------------- 型

/** app.quiz_results に入っている、そのクイズの今の状態 */
export type QuizState = {
  answered: boolean;
  lastCorrect: boolean | null;
  box: number;
  dueOn: string | null;
  sectionNo: number | null;
};

/** GET /api/review の 1 件分 */
export type ReviewItem = {
  quiz: QuizForClient;
  lessonId: string;
  lessonTitle: string;
  sectionNo: number | null;
  dueOn: string;
};

/** GET /api/review が返す形 */
export type ReviewQueue = {
  items: ReviewItem[];
  /** 今日やるべきクイズの総数。items は上限で切ってあるので、この数の方が多いことがある */
  total: number;
};

/** 復習の対象になっているクイズ 1 件（app.quiz_results から読んだもの） */
export type DueQuiz = {
  quizId: string;
  lessonId: string;
  sectionNo: number | null;
  dueOn: string;
  box: number;
  lastCorrect: boolean | null;
};

// ---------------------------------------------------------------- Leitner

/**
 * 箱ごとの「次に出すまでの日数」。
 * 間違えると箱 0 に戻って翌日また出る。正解を重ねるほど間隔が伸びる。
 */
export const BOX_INTERVALS = [1, 1, 3, 7, 14, 30];

/** 箱の最大値。app.quiz_results の CHECK 制約（0..5）と合わせてある */
export const MAX_BOX = BOX_INTERVALS.length - 1;

/** 正解したら箱を 1 つ上げる（最大 5）。間違えたら箱 0 に戻す */
export function nextBox(box: number, correct: boolean): number {
  if (!correct) return 0;
  return Math.min(box + 1, MAX_BOX);
}

/** その箱の次回までの日数 */
export function daysUntilNext(box: number): number {
  return BOX_INTERVALS[box] ?? 1;
}

// ---------------------------------------------------------------- 答え合わせ

/**
 * 選択肢や予想の答え合わせ。sql 型はここでは見ない（実際に実行して比べるため）。
 * 答えの形が型と合っていなければ不正解として扱う。
 */
export function judgeAnswer(quiz: QuizContent, answer: unknown): boolean {
  switch (quiz.type) {
    case 'choice':
      return typeof answer === 'number' && answer === quiz.answer;

    case 'multi': {
      if (!Array.isArray(answer)) return false;
      if (!Array.isArray(quiz.answer)) return false;
      // 選んだ順番は問わない。集合として一致すれば正解
      const chosen = new Set(answer.filter((value): value is number => typeof value === 'number'));
      if (chosen.size !== answer.length) return false;
      if (chosen.size !== quiz.answer.length) return false;
      return quiz.answer.every((index) => chosen.has(index));
    }

    case 'predict': {
      // 選択肢があるときは添字、無いときは自由入力の文字列で比べる
      if (quiz.choices !== null) {
        return typeof answer === 'number' && answer === quiz.answer;
      }
      if (typeof answer !== 'string') return false;
      // 数値の表記ゆれ（223 と 223.0）は演習の採点と同じ規則で吸収する
      return matchesPredict(String(quiz.answer), answer);
    }

    case 'sql':
      // sql 型は実際に実行して比べる。ここでは判定しない
      return false;
  }
}

// ---------------------------------------------------------------- 結果の比較
//
// sql 型クイズの比較は、章末演習の採点（grader.ts）とまったく同じ規則で行う。
// 同じ教材の中で「クイズでは通るのに演習では通らない」が起きないようにするため、
// 比較そのものは書かず grader.ts の関数を借りる。
//   lastResultStatement … 最後に結果の表を返した文を選ぶ
//   compareResults      … 列数と値を比べて ResultDiff にする（列名は見ない）
// 出す言葉（feedback）だけはクイズ用にここで作る。

/** 差から日本語の指摘を作る。多すぎても読めないので 5 件まで */
function buildFeedback(diff: ResultDiff, expectedRows: number, actualRows: number): string[] {
  const feedback: string[] = [];
  if (diff.columnCountMismatch) {
    feedback.push('列の数が違います。選ぶ列を見直してください。');
  }
  if (diff.orderOnly) {
    feedback.push('行の中身は合っていますが、並び順が違います。ORDER BY を確かめてください。');
  }
  if (expectedRows !== actualRows) {
    feedback.push(`行数が違います（期待 ${expectedRows} 行 / 実際 ${actualRows} 行）。`);
  }
  if (diff.missing.length > 0) {
    feedback.push(`期待した行のうち ${diff.missing.length} 行が出ていません。`);
  }
  if (diff.unexpected.length > 0) {
    feedback.push(`期待していない行が ${diff.unexpected.length} 行出ています。`);
  }
  return feedback.slice(0, 5);
}

// ---------------------------------------------------------------- SQL を動かす

/** クイズの SQL を実行する。題材データを壊さないよう必ず巻き戻す */
export async function runQuizSql(sql: string): Promise<RunResult> {
  return withRollback(async (client) =>
    executeSql(client, sql, {
      statementTimeout: '5s',
      timeoutScope: 'local',
      rolledBack: true,
    }),
  );
}

/**
 * sql 型クイズの採点。
 * 1 つのトランザクションの中で模範解答と学習者の SQL を順に実行し、最後に巻き戻す。
 * 模範解答の副作用が学習者の SQL に影響しないよう、間で SAVEPOINT まで戻す。
 */
export async function gradeQuizSql(
  learnerSql: string,
  solutionSql: string,
  ordered: boolean,
): Promise<GradeResult> {
  return withRollback(async (client): Promise<GradeResult> => {
    await applyStatementTimeout(client, '5s', 'local');

    await client.query('SAVEPOINT quiz_grade');
    const solutionRun = await executeSql(client, solutionSql, { rolledBack: true });
    await client.query('ROLLBACK TO SAVEPOINT quiz_grade');

    const learnerRun = await executeSql(client, learnerSql, { rolledBack: true });

    const solutionStatement = lastResultStatement(solutionRun);
    if (!solutionRun.ok || solutionStatement === null) {
      // 模範解答が動かないのは教材側の問題。学習者のせいにしない
      return {
        passed: false,
        type: 'query',
        run: learnerRun,
        feedback: ['このクイズの模範解答が実行できませんでした。教材の側の問題です。'],
      };
    }

    const expected = {
      fields: solutionStatement.fields,
      rows: solutionStatement.rows,
      rowCount: solutionStatement.rows.length,
      truncated: solutionStatement.truncated,
    };

    if (!learnerRun.ok) {
      return {
        passed: false,
        type: 'query',
        run: learnerRun,
        expected,
        feedback: ['SQL がエラーになりました。エラーメッセージを読んで直してください。'],
      };
    }

    const learnerStatement = lastResultStatement(learnerRun);
    if (learnerStatement === null) {
      return {
        passed: false,
        type: 'query',
        run: learnerRun,
        expected,
        feedback: ['結果の表を返す文がありません。SELECT を書いてください。'],
      };
    }

    const diff = compareResults(solutionStatement, learnerStatement, ordered);
    const passed =
      !diff.columnCountMismatch &&
      diff.missing.length === 0 &&
      diff.unexpected.length === 0 &&
      !diff.orderOnly;

    return {
      passed,
      type: 'query',
      run: learnerRun,
      expected,
      diff,
      feedback: passed
        ? []
        : buildFeedback(diff, expected.rows.length, learnerStatement.rows.length),
    };
  });
}

// ---------------------------------------------------------------- 記録する

/** そのクイズの今の状態を読む。まだ答えたことが無ければ null */
export async function loadQuizState(quizId: string): Promise<QuizState | null> {
  const states = await loadQuizStates([quizId]);
  return states.get(quizId) ?? null;
}

/** 複数のクイズの状態をまとめて読む。章のページで一度に引くのに使う */
export async function loadQuizStates(quizIds: string[]): Promise<Map<string, QuizState>> {
  const states = new Map<string, QuizState>();
  if (quizIds.length === 0) return states;

  const rows = await query<{
    quiz_id: string;
    box: string;
    last_correct: string | null;
    due_on: string;
    section_no: string | null;
  }>(
    `SELECT quiz_id, box::text AS box, last_correct::text AS last_correct,
            due_on::text AS due_on, section_no::text AS section_no
       FROM app.quiz_results
      WHERE quiz_id = ANY($1)`,
    [quizIds],
  );

  for (const row of rows) {
    states.set(row.quiz_id, {
      answered: true,
      // 値は文字列で返る（db.ts が型変換を切っているため）ので 'true' と比べる
      lastCorrect: row.last_correct === null ? null : row.last_correct === 'true',
      box: Number(row.box),
      dueOn: row.due_on,
      sectionNo: row.section_no === null ? null : Number(row.section_no),
    });
  }
  return states;
}

/**
 * 答えた結果を記録する。
 * app.quiz_attempts には毎回 1 行積み、app.quiz_results は今の状態に更新する。
 * 次回の復習日は Leitner の箱から決める（CURRENT_DATE に日数を足した日）。
 */
export async function recordQuizAnswer(
  quiz: QuizContent,
  answer: unknown,
  correct: boolean,
): Promise<{ box: number; dueOn: string }> {
  // 今の箱を読んでから次の箱を決める。学習者はひとりなので競合は考えなくてよい
  const current = await loadQuizState(quiz.id);
  const box = nextBox(current?.box ?? 0, correct);
  const days = daysUntilNext(box);

  await query(
    `INSERT INTO app.quiz_attempts (quiz_id, lesson_id, answer, correct)
     VALUES ($1, $2, $3::jsonb, $4)`,
    [quiz.id, quiz.lessonId, JSON.stringify(answer ?? null), correct],
  );

  const rows = await query<{ due_on: string }>(
    `INSERT INTO app.quiz_results
            (quiz_id, lesson_id, section_no, box, correct_count, wrong_count,
             last_correct, answered_at, due_on)
     VALUES ($1, $2, $3, $4,
             CASE WHEN $5 THEN 1 ELSE 0 END,
             CASE WHEN $5 THEN 0 ELSE 1 END,
             $5, now(), CURRENT_DATE + $6::integer)
     ON CONFLICT (quiz_id) DO UPDATE
        SET lesson_id     = EXCLUDED.lesson_id,
            section_no    = EXCLUDED.section_no,
            box           = EXCLUDED.box,
            correct_count = app.quiz_results.correct_count + CASE WHEN $5 THEN 1 ELSE 0 END,
            wrong_count   = app.quiz_results.wrong_count   + CASE WHEN $5 THEN 0 ELSE 1 END,
            last_correct  = EXCLUDED.last_correct,
            answered_at   = now(),
            due_on        = EXCLUDED.due_on
     RETURNING due_on::text AS due_on`,
    [quiz.id, quiz.lessonId, quiz.sectionNo, box, correct, days],
  );

  return { box, dueOn: rows[0]?.due_on ?? '' };
}

// ---------------------------------------------------------------- 答える

/**
 * POST /api/quiz/answer の中身。
 * 採点し、predict なら実際に実行し、結果を記録して、答えと解説を返す。
 */
export async function answerQuiz(quiz: QuizContent, answer: unknown): Promise<QuizAnswerResult> {
  let correct = false;
  let actual: RunResult | undefined;
  let grade: GradeResult | undefined;

  if (quiz.type === 'sql') {
    const solution = quiz.solution ?? '';
    if (solution.trim() === '') {
      // 模範解答が無ければ採点しようがない。教材側の不足
      grade = {
        passed: false,
        type: 'query',
        run: { ok: false, statements: [], totalMs: 0, rolledBack: true },
        feedback: ['このクイズには模範解答が登録されていません。教材の側の問題です。'],
      };
    } else {
      const learnerSql = typeof answer === 'string' ? answer : '';
      grade = await gradeQuizSql(learnerSql, solution, quiz.ordered);
      correct = grade.passed;
    }
  } else {
    correct = judgeAnswer(quiz, answer);
    // predict は答え合わせの後に実際に動かして見せる。「予想して確かめる」の型
    if (quiz.type === 'predict' && quiz.sql !== null && quiz.sql.trim() !== '') {
      actual = await runQuizSql(quiz.sql);
    }
  }

  const saved = await recordQuizAnswer(quiz, answer, correct);

  const result: QuizAnswerResult = {
    correct,
    answer: quiz.type === 'sql' ? (quiz.solution ?? '') : quiz.answer,
    explain: quiz.explain,
    box: saved.box,
    dueOn: saved.dueOn,
  };
  if (actual !== undefined) result.actual = actual;
  if (grade !== undefined) result.grade = grade;
  return result;
}

// ---------------------------------------------------------------- 画面に渡す形

/** 教材のクイズと学習者の状態を合わせて、答えを隠した形にする */
export function toQuizForClient(quiz: QuizContent, state: QuizState | null): QuizForClient {
  const forClient: QuizForClient = {
    id: quiz.id,
    type: quiz.type,
    question: quiz.question,
    answered: state !== null,
    lastCorrect: state?.lastCorrect ?? null,
    box: state?.box ?? 0,
  };
  // 無い項目は付けない（答えを推測させないため、choices が無いクイズには choices を出さない）
  if (quiz.choices !== null) forClient.choices = quiz.choices;
  if (quiz.sql !== null) forClient.sql = quiz.sql;
  if (quiz.starter !== null) forClient.starter = quiz.starter;
  return forClient;
}

// ---------------------------------------------------------------- 復習

/**
 * 今日やるべきクイズを読む。
 * 「復習日が今日以前」または「一度間違えてまだ正解していない」もの。
 */
export async function loadDueQuizzes(): Promise<DueQuiz[]> {
  const rows = await query<{
    quiz_id: string;
    lesson_id: string;
    section_no: string | null;
    due_on: string;
    box: string;
    last_correct: string | null;
  }>(
    `SELECT quiz_id, lesson_id, section_no::text AS section_no, due_on::text AS due_on,
            box::text AS box, last_correct::text AS last_correct
       FROM app.quiz_results
      WHERE due_on <= CURRENT_DATE
         OR last_correct IS FALSE
      ORDER BY lesson_id, section_no NULLS LAST, quiz_id`,
  );

  return rows.map((row) => ({
    quizId: row.quiz_id,
    lessonId: row.lesson_id,
    sectionNo: row.section_no === null ? null : Number(row.section_no),
    dueOn: row.due_on,
    box: Number(row.box),
    lastCorrect: row.last_correct === null ? null : row.last_correct === 'true',
  }));
}
