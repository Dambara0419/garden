// ============================================================================
// 学習の進み具合を読み書きする。
//
// 使うのは app スキーマの 3 つのテーブル。
//   app.section_progress  … 解説の節を読んだ記録
//   app.question_progress … 演習ごとの到達状況（todo / in_progress / done / skipped）
//   app.attempts          … 演習の提出履歴。成功でも失敗でも 1 行残す
//
// 「全部で何節・何問あるか」を知っているのは教材（content.ts）で、
// 「どこまでやったか」を知っているのは app スキーマ。
// この 2 つを突き合わせて進捗を組み立てるのがこのファイルの仕事。
// 教材からは「数」だけを取り出して LessonOutline にし、本文には触らない。
// ============================================================================

import { getContent, type LessonContent } from './content.js';
import { query } from './db.js';
import type { Course, LessonSummary } from './types.js';

// ---------------------------------------------------------------- 型

/** GET /api/progress が返す形。CONTRACT.md の Course から summary をそのまま借りる */
export type Progress = {
  summary: Course['summary'];
  lessons: LessonSummary[];
};

/**
 * 進捗を数えるために教材側から欲しい情報だけを取り出したもの。
 * 「何節あるか」「何問あるか」が分かれば、あとは app スキーマの数と突き合わせられる。
 */
export type LessonOutline = {
  id: string;
  title: string;
  summary: string;
  order: number;
  sectionCount: number;
  quizCount: number;
  questionCount: number;
};

export type QuestionStatus = 'todo' | 'in_progress' | 'done' | 'skipped';

/** 章 ID をキーにした「どこまでやったか」の集計。値はすべて件数 */
export type ProgressCounts = {
  sectionsRead: Map<string, number>;
  questionsDone: Map<string, number>;
  quizzesAnswered: Map<string, number>;
  quizzesCorrect: Map<string, number>;
  quizzesDue: Map<string, number>;
};

/** 演習 1 問の進み具合。演習ページの復元に使う */
export type QuestionProgress = {
  status: QuestionStatus;
  attemptCount: number;
  lastSql: string | null;
};

/** 演習を 1 回提出した記録。採点そのものは grader.ts が行い、結果をここに渡してくる */
export type AttemptRecord = {
  /** "03_join/q01" */
  questionId: string;
  /** "03_join" */
  lessonId: string;
  /** 学習者が提出した SQL */
  sql: string;
  /** 採点に通ったか */
  passed: boolean;
  /** 失敗したときのエラーメッセージ。無ければ null */
  error?: string | null;
  /** 実行にかかった時間（ミリ秒）。分からなければ null */
  durationMs?: number | null;
};

/** 提出を記録した後の、その演習の状態 */
export type AttemptSaved = {
  status: QuestionStatus;
  attemptCount: number;
};

/** status に使ってよい値か */
export function isQuestionStatus(value: unknown): value is QuestionStatus {
  return value === 'todo' || value === 'in_progress' || value === 'done' || value === 'skipped';
}

// ---------------------------------------------------------------- 数える

/**
 * 章ごとの進捗を数える。教材は見ず app スキーマだけを読む。
 * 値はすべて文字列で返ってくる（db.ts が型変換を切っているため）ので Number で直す。
 */
export async function loadProgressCounts(): Promise<ProgressCounts> {
  const sectionRows = await query<{ lesson_id: string; n: string }>(
    `SELECT lesson_id, count(*)::text AS n
       FROM app.section_progress
      GROUP BY lesson_id`,
  );

  const questionRows = await query<{ lesson_id: string; n: string }>(
    `SELECT lesson_id, count(*)::text AS n
       FROM app.question_progress
      WHERE status = 'done'
      GROUP BY lesson_id`,
  );

  // クイズは 1 回で 3 つ数える。
  // due（今日やるべき）は「復習日が今日以前」または「間違えたままで正解していない」もの。
  const quizRows = await query<{ lesson_id: string; answered: string; correct: string; due: string }>(
    `SELECT lesson_id,
            count(*)::text                                      AS answered,
            count(*) FILTER (WHERE last_correct)::text          AS correct,
            count(*) FILTER (WHERE due_on <= CURRENT_DATE
                                OR last_correct IS FALSE)::text AS due
       FROM app.quiz_results
      GROUP BY lesson_id`,
  );

  const quizzesAnswered = new Map<string, number>();
  const quizzesCorrect = new Map<string, number>();
  const quizzesDue = new Map<string, number>();
  for (const row of quizRows) {
    quizzesAnswered.set(row.lesson_id, Number(row.answered));
    quizzesCorrect.set(row.lesson_id, Number(row.correct));
    quizzesDue.set(row.lesson_id, Number(row.due));
  }

  return {
    sectionsRead: toCountMap(sectionRows),
    questionsDone: toCountMap(questionRows),
    quizzesAnswered,
    quizzesCorrect,
    quizzesDue,
  };
}

/** 「章 ID → 件数」の Map にする */
function toCountMap(rows: { lesson_id: string; n: string }[]): Map<string, number> {
  const map = new Map<string, number>();
  for (const row of rows) map.set(row.lesson_id, Number(row.n));
  return map;
}

// ---------------------------------------------------------------- 組み立てる

/** 教材の数え上げと進捗の数え上げを合わせて、章 1 つ分のまとめを作る */
export function buildLessonSummary(lesson: LessonOutline, counts: ProgressCounts): LessonSummary {
  return {
    id: lesson.id,
    title: lesson.title,
    summary: lesson.summary,
    order: lesson.order,
    sectionCount: lesson.sectionCount,
    sectionsRead: Math.min(counts.sectionsRead.get(lesson.id) ?? 0, lesson.sectionCount),
    quizCount: lesson.quizCount,
    quizzesCorrect: counts.quizzesCorrect.get(lesson.id) ?? 0,
    questionCount: lesson.questionCount,
    questionsDone: Math.min(counts.questionsDone.get(lesson.id) ?? 0, lesson.questionCount),
  };
}

/**
 * コース全体のまとめを作る。
 * 章の一覧から合計するので、教材から消えた章の古い記録は数に入らない。
 */
export function buildCourseSummary(
  lessons: LessonOutline[],
  counts: ProgressCounts,
): Course['summary'] {
  let questionCount = 0;
  let questionsDone = 0;
  let quizCount = 0;
  let quizzesAnswered = 0;
  let quizzesDue = 0;

  for (const lesson of lessons) {
    questionCount += lesson.questionCount;
    questionsDone += Math.min(counts.questionsDone.get(lesson.id) ?? 0, lesson.questionCount);
    quizCount += lesson.quizCount;
    quizzesAnswered += counts.quizzesAnswered.get(lesson.id) ?? 0;
    quizzesDue += counts.quizzesDue.get(lesson.id) ?? 0;
  }

  return {
    lessonCount: lessons.length,
    questionCount,
    questionsDone,
    quizCount,
    quizzesAnswered,
    quizzesDue,
  };
}

/** 教材の章 1 つから、数え上げだけを取り出す */
export function toLessonOutline(lesson: LessonContent): LessonOutline {
  return {
    id: lesson.id,
    title: lesson.title,
    summary: lesson.summary,
    order: lesson.order,
    sectionCount: lesson.sections.length,
    // クイズは節の中にあるので、節をまたいで数える
    quizCount: lesson.sections.reduce((total, section) => total + section.quizzes.length, 0),
    questionCount: lesson.questions.length,
  };
}

/**
 * 教材から章の一覧を取り出して数える。course.yaml に並んだ順に返る。
 * GET /api/course も同じものを使えるよう、ここに置いてある。
 */
export async function loadLessonOutlines(): Promise<LessonOutline[]> {
  const content = await getContent();
  const outlines: LessonOutline[] = [];
  for (const lessonId of content.lessonIds) {
    const lesson = content.lessons.get(lessonId);
    if (lesson !== undefined) outlines.push(toLessonOutline(lesson));
  }
  return outlines;
}

/** GET /api/progress の中身。章の一覧を渡すと進捗を数えて返す */
export async function loadProgress(lessons: LessonOutline[]): Promise<Progress> {
  const counts = await loadProgressCounts();
  return {
    summary: buildCourseSummary(lessons, counts),
    lessons: lessons.map((lesson) => buildLessonSummary(lesson, counts)),
  };
}

// ---------------------------------------------------------------- 書き込む

/**
 * 演習の状態を手で設定する（「できた」「とばす」のボタン）。
 * done を付けたときは完了時刻も入れる。done を外したら完了時刻は消す。
 */
export async function setQuestionStatus(
  questionId: string,
  lessonId: string,
  status: QuestionStatus,
): Promise<void> {
  await query(
    `INSERT INTO app.question_progress (question_id, lesson_id, status, completed_at, updated_at)
     VALUES ($1, $2, $3::app.progress_status,
             CASE WHEN $3 = 'done' THEN now() END, now())
     ON CONFLICT (question_id) DO UPDATE
        SET status       = EXCLUDED.status,
            -- 一度入れた完了時刻は「初めてできた日」なので、done のままなら上書きしない
            completed_at = CASE WHEN EXCLUDED.status = 'done'
                                THEN coalesce(app.question_progress.completed_at, now())
                                ELSE NULL END,
            updated_at   = now()`,
    [questionId, lessonId, status],
  );
}

/**
 * 節を既読にする。
 * 同じ節を二度読んでもエラーにしない（DO NOTHING）。最初に読んだ時刻を残す。
 */
export async function markSectionRead(lessonId: string, sectionNo: number): Promise<void> {
  await query(
    `INSERT INTO app.section_progress (lesson_id, section_no)
     VALUES ($1, $2)
     ON CONFLICT (lesson_id, section_no) DO NOTHING`,
    [lessonId, sectionNo],
  );
}

/**
 * 演習の提出を 1 回記録する。採点したのは grader.ts で、ここはその結果を受け取るだけ。
 * 成功でも失敗でも app.attempts に必ず 1 行残し、app.question_progress を更新する。
 *
 * 2 つの書き込みを 1 文にまとめてあるので、片方だけ残ることがない
 * （データを書き換える CTE。第 8 章で読む書き方）。
 */
export async function recordAttempt(record: AttemptRecord): Promise<AttemptSaved> {
  const rows = await query<{ status: QuestionStatus; attempt_count: string }>(
    `WITH saved_attempt AS (
         INSERT INTO app.attempts (question_id, lesson_id, sql, passed, error, duration_ms)
         VALUES ($1, $2, $3, $4, $5, $6)
         RETURNING question_id
     )
     INSERT INTO app.question_progress
            (question_id, lesson_id, status, attempt_count, last_sql, completed_at, updated_at)
     SELECT $1, $2,
            CASE WHEN $4 THEN 'done' ELSE 'in_progress' END::app.progress_status,
            1, $3,
            CASE WHEN $4 THEN now() END,
            now()
       FROM saved_attempt
     ON CONFLICT (question_id) DO UPDATE
        SET attempt_count = app.question_progress.attempt_count + 1,
            last_sql      = EXCLUDED.last_sql,
            -- 一度できた演習は、後から間違えても done のままにする
            status        = CASE WHEN $4 OR app.question_progress.status = 'done'
                                 THEN 'done'::app.progress_status
                                 ELSE 'in_progress'::app.progress_status END,
            completed_at  = CASE WHEN $4
                                 THEN coalesce(app.question_progress.completed_at, now())
                                 ELSE app.question_progress.completed_at END,
            updated_at    = now()
     RETURNING status, attempt_count::text AS attempt_count`,
    [
      record.questionId,
      record.lessonId,
      record.sql,
      record.passed,
      record.error ?? null,
      record.durationMs ?? null,
    ],
  );

  const row = rows[0];
  if (row === undefined) {
    // ON CONFLICT DO UPDATE は必ず 1 行返すので、ここには来ない
    return { status: record.passed ? 'done' : 'in_progress', attemptCount: 1 };
  }
  return { status: row.status, attemptCount: Number(row.attempt_count) };
}

// ---------------------------------------------------------------- 1 問だけ読む

/** 演習 1 問の進み具合。まだ一度も触っていなければ null */
export async function loadQuestionProgress(questionId: string): Promise<QuestionProgress | null> {
  const rows = await query<{ status: QuestionStatus; attempt_count: string; last_sql: string | null }>(
    `SELECT status, attempt_count::text AS attempt_count, last_sql
       FROM app.question_progress
      WHERE question_id = $1`,
    [questionId],
  );
  const row = rows[0];
  if (row === undefined) return null;
  return {
    status: row.status,
    attemptCount: Number(row.attempt_count),
    lastSql: row.last_sql,
  };
}

/** 章に属する演習の状態をまとめて読む。章のページで一覧に印を付けるのに使う */
export async function loadQuestionStatuses(lessonId: string): Promise<Map<string, QuestionStatus>> {
  const rows = await query<{ question_id: string; status: QuestionStatus }>(
    `SELECT question_id, status FROM app.question_progress WHERE lesson_id = $1`,
    [lessonId],
  );
  const map = new Map<string, QuestionStatus>();
  for (const row of rows) map.set(row.question_id, row.status);
  return map;
}

/** 章のうち既読になっている節の番号。章のページで既読の印を付けるのに使う */
export async function loadReadSections(lessonId: string): Promise<Set<number>> {
  const rows = await query<{ section_no: string }>(
    `SELECT section_no::text AS section_no FROM app.section_progress WHERE lesson_id = $1`,
    [lessonId],
  );
  return new Set(rows.map((row) => Number(row.section_no)));
}
