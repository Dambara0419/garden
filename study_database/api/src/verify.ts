// ============================================================================
// make verify の中身。教材が本当に正しいかを DB に当てて確かめる。
//
// docs/CONTRACT.md「検証コマンド」の 9 項目を確認する。
//   1. course.yaml に並んだ章のディレクトリが全部あり、余分なディレクトリが無い
//   2. 各 lesson.md の frontmatter が揃っていて ## が 1 つ以上ある
//   3. クイズの id が章の中で重複していない
//   4. choice / multi の answer が choices の範囲に収まっている
//      （1〜4 は content.ts が読み込み時に見つけて problems にためている）
//   5. predict の sql が実際に流れ、answer が実際の結果と一致する
//   6. sql 型クイズの solution が流れる
//   7. 各演習の solution.sql を採点器にかけると passed: true になる
//   8. type: query の模範解答が 0 行を返していないか（警告）
//   9. type: mutation の check.sql が、何もしない状態では pass: false を返す
//
// 使い方
//   npm run verify                  … 全章
//   npm run verify -- --lesson 03_join … 1 章だけ
// 失敗があれば最後にまとめて出し、終了コード 1 で終わる。
// ============================================================================

import { closePool, withRollback } from './db.js';
import { getContent, CONTENT_DIR } from './content.js';
import type { CourseContent, LessonContent, QuestionContent, QuizContent } from './content.js';
import { gradeQuestion, matchesPredict, runChecksOnly, runPredictSql } from './grader.js';
import { applyStatementTimeout, executeSql } from './runner.js';

// ---------------------------------------------------------------- 出力の飾り

const useColor = process.stdout.isTTY === true;
const paint = (code: string, text: string): string => (useColor ? `\u001b[${code}m${text}\u001b[0m` : text);
const green = (text: string): string => paint('32', text);
const red = (text: string): string => paint('31', text);
const yellow = (text: string): string => paint('33', text);
const bold = (text: string): string => paint('1', text);
const dim = (text: string): string => paint('2', text);

const OK = () => green('○');
const NG = () => red('×');
const WARN = () => yellow('△');

/** 章の中の 1 項目（クイズ 1 問・演習 1 問）を 1 行で出す */
function printItem(mark: string, text: string): void {
  console.log(`    ${mark} ${text}`);
}

// ---------------------------------------------------------------- 見つかった問題

type Finding = {
  /** どの章か。course.yaml 自体の問題なら null */
  lessonId: string | null;
  /** どの問題か。"クイズ film-count" など */
  where: string;
  message: string;
};

const failures: Finding[] = [];
const warnings: Finding[] = [];

function fail(lessonId: string | null, where: string, message: string): void {
  failures.push({ lessonId, where, message });
}
function warn(lessonId: string | null, where: string, message: string): void {
  warnings.push({ lessonId, where, message });
}

// ---------------------------------------------------------------- 引数

/** --lesson <章ID> を読む。指定が無ければ null（全章） */
function readTargetLesson(argv: string[]): string | null {
  const index = argv.indexOf('--lesson');
  if (index === -1) return null;
  const value = argv[index + 1];
  if (value === undefined || value.startsWith('--')) {
    console.error('--lesson の後ろに章 ID を書いてください。例: --lesson 03_join');
    process.exit(2);
  }
  return value;
}

// ============================================================================
// クイズの確認（5 と 6）
// ============================================================================

async function verifyQuiz(lesson: LessonContent, quiz: QuizContent): Promise<void> {
  const label = `クイズ ${quiz.localId}`;
  const line = `${quiz.localId} ${dim(`(${quiz.type})`)}`;

  // choice / multi は読み込みの時点で答えの範囲まで確かめてある（4）
  if (quiz.type === 'choice' || quiz.type === 'multi') {
    printItem(OK(), `${line}`);
    return;
  }

  // ---- 5. predict は実際に流して、予想が本当に当たるかを確かめる
  if (quiz.type === 'predict') {
    const sql = quiz.sql ?? '';
    const { run, actual } = await runPredictSql(sql);
    if (!run.ok) {
      printItem(NG(), `${line}`);
      fail(lesson.id, label, `predict の sql が実行できません: ${run.error?.message ?? '原因不明'}`);
      return;
    }
    if (actual === null) {
      printItem(NG(), `${line}`);
      fail(lesson.id, label, 'predict の sql が結果を返しません。SELECT を書いてください。');
      return;
    }
    const expected = expectedPredictText(quiz);
    if (!matchesPredict(expected, actual)) {
      printItem(NG(), `${line}`);
      fail(lesson.id, label, `predict の答えが実際と違います（answer「${expected}」/ 実際「${actual}」）`);
      return;
    }
    printItem(OK(), `${line} ${dim(`= ${actual}`)}`);
    return;
  }

  // ---- 6. sql 型は模範解答が流れることを確かめる
  const solution = quiz.solution ?? '';
  const run = await withRollback(async (client) => {
    await applyStatementTimeout(client, '5s', 'local');
    return executeSql(client, solution, { rolledBack: true });
  });
  if (!run.ok) {
    printItem(NG(), `${line}`);
    fail(lesson.id, label, `sql クイズの solution が実行できません: ${run.error?.message ?? '原因不明'}`);
    return;
  }
  printItem(OK(), `${line}`);
}

/** predict クイズで期待している答えの文字列。choices があれば選ばれた選択肢の文 */
function expectedPredictText(quiz: QuizContent): string {
  if (quiz.choices !== null && typeof quiz.answer === 'number') {
    return quiz.choices[quiz.answer] ?? '';
  }
  return String(quiz.answer);
}

// ============================================================================
// 演習の確認（7・8・9）
// ============================================================================

async function verifyQuestion(lesson: LessonContent, question: QuestionContent): Promise<void> {
  const label = `演習 ${question.name}`;
  const line = `${question.name} ${question.title} ${dim(`(${question.type} / 難易度 ${question.difficulty})`)}`;

  // ---- 9. mutation は「何もしなければ落ちる」ことを先に確かめる
  if (question.type === 'mutation') {
    const before = await runChecksOnly(question);
    if (!before.ok) {
      printItem(NG(), `${line}`);
      fail(lesson.id, label, before.message ?? 'check.sql を実行できません。');
      return;
    }
    if (before.checks.length === 0) {
      printItem(NG(), `${line}`);
      fail(lesson.id, label, 'check.sql が 1 行も返しません。確認項目を書いてください。');
      return;
    }
    if (before.checks.every((check) => check.pass)) {
      printItem(NG(), `${line}`);
      fail(
        lesson.id,
        label,
        '学習者が何もしていない状態で check.sql が全部 pass になります。採点として成立していません。',
      );
      return;
    }
  }

  // ---- 7. 模範解答を採点器にかけて合格するか
  if (question.solutionSql === null) {
    printItem(NG(), `${line}`);
    fail(lesson.id, label, `${question.name}.solution.sql がありません。模範解答を置いてください。`);
    return;
  }
  const result = await gradeQuestion(question, question.solutionSql);
  if (!result.passed) {
    printItem(NG(), `${line}`);
    const why = result.feedback[0] ?? result.run.error?.message ?? '理由が分かりません';
    fail(lesson.id, label, `模範解答が採点に通りません: ${why}`);
    return;
  }

  // ---- 8. query の模範解答が 0 行なら警告（問題の設計ミスであることが多い）
  if (question.type === 'query' && result.expected?.rowCount === 0) {
    printItem(WARN(), `${line}`);
    warn(lesson.id, label, '模範解答が 0 行を返します。問題の条件を見直してください。');
    return;
  }

  const rows = result.expected === undefined ? '' : dim(`= ${result.expected.rowCount} 行`);
  printItem(OK(), `${line} ${rows}`);
}

// ============================================================================
// 章 1 つ分
// ============================================================================

async function verifyLesson(lesson: LessonContent): Promise<void> {
  console.log('');
  console.log(bold(`■ ${lesson.id}  ${lesson.title}`));
  console.log(
    dim(
      `  節 ${lesson.sections.length} / クイズ ${countQuizzes(lesson)} 問 / 演習 ${lesson.questions.length} 問`,
    ),
  );

  const quizzes = lesson.sections.flatMap((section) => section.quizzes);
  if (quizzes.length > 0) {
    console.log('  クイズ');
    for (const quiz of quizzes) await verifyQuiz(lesson, quiz);
  }
  if (lesson.questions.length > 0) {
    console.log('  演習');
    for (const question of lesson.questions) await verifyQuestion(lesson, question);
  }
}

function countQuizzes(lesson: LessonContent): number {
  return lesson.sections.reduce((total, section) => total + section.quizzes.length, 0);
}

// ============================================================================
// 入口
// ============================================================================

/** 読み込み時に見つかった形式の不備（1〜4）を failures に移す */
function collectContentProblems(content: CourseContent, targetLesson: string | null): void {
  for (const problem of content.problems) {
    // --lesson のときは、その章に関係する問題と course.yaml の問題だけを見る
    if (targetLesson !== null) {
      const aboutLesson = problem.includes(`lessons/${targetLesson}/`);
      const aboutCourse = problem.includes('course.yaml');
      if (!aboutLesson && !aboutCourse) continue;
    }
    fail(lessonIdInProblem(problem), '教材の形式', problem);
  }
}

/** 不備の文からどの章の話かを取り出す。"lessons/03_join/lesson.md: ..." → "03_join" */
function lessonIdInProblem(problem: string): string | null {
  return /(?:^|\s)lessons\/([^/\s]+)\//.exec(problem)?.[1] ?? null;
}

async function main(): Promise<number> {
  const targetLesson = readTargetLesson(process.argv.slice(2));

  console.log(bold('教材の検証'));
  console.log(dim(`  教材: ${CONTENT_DIR}`));
  if (targetLesson !== null) console.log(dim(`  対象: ${targetLesson} だけ`));

  let content: CourseContent;
  try {
    content = await getContent();
  } catch (err) {
    console.error('');
    console.error(red('教材を読み込めませんでした。'));
    console.error(`  ${err instanceof Error ? err.message : String(err)}`);
    return 1;
  }

  collectContentProblems(content, targetLesson);

  const lessonIds =
    targetLesson === null ? content.lessonIds : content.lessonIds.filter((id) => id === targetLesson);
  if (targetLesson !== null && lessonIds.length === 0) {
    console.error('');
    console.error(red(`章 ${targetLesson} は読み込めていません。`));
    console.error('  course.yaml に並んでいるか、lesson.md があるか確かめてください。');
    // 読み込み時の不備は下でまとめて出す
  }

  for (const lessonId of lessonIds) {
    const lesson = content.lessons.get(lessonId);
    if (lesson === undefined) continue;
    await verifyLesson(lesson);
  }

  // ---- まとめ
  console.log('');
  console.log(bold('────────────────────────────────────────'));
  if (warnings.length > 0) {
    console.log(yellow(`警告 ${warnings.length} 件`));
    for (const finding of warnings) {
      console.log(`  ${WARN()} ${finding.lessonId ?? '-'} / ${finding.where}`);
      console.log(`      ${finding.message}`);
    }
    console.log('');
  }
  if (failures.length === 0) {
    const scope = targetLesson === null ? `${lessonIds.length} 章` : `${targetLesson}`;
    console.log(green(`${scope} すべて通りました。`));
    return targetLesson !== null && lessonIds.length === 0 ? 1 : 0;
  }

  console.log(red(`失敗 ${failures.length} 件`));
  for (const finding of failures) {
    console.log(`  ${NG()} ${finding.lessonId ?? 'course.yaml'} / ${finding.where}`);
    console.log(`      ${finding.message}`);
  }
  return 1;
}

const code = await main()
  .catch((err: unknown) => {
    console.error(red('検証中に例外が起きました。'));
    console.error(err);
    return 1;
  })
  .finally(async () => {
    await closePool().catch(() => undefined);
  });

process.exit(code);
