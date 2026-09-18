// ============================================================================
// GET /api/course … コース全体の目次と進捗サマリ
//
// 目次は content/（教材ファイル）から、進捗は app スキーマから取る。
// 進捗のテーブルには、消した教材の行が残っていることがある。
// 数え間違えないよう、集計は「今ある教材」を軸にして TypeScript 側で行う。
// （進捗のテーブルはどれも数百行なので、まとめて読んでも十分速い）
// ============================================================================

import { Hono } from 'hono';
import { getContent } from '../content.js';
import { query } from '../db.js';
import type { Course, LessonSummary } from '../types.js';

const router = new Hono();

/** app.section_progress の 1 行。型変換を切ってあるので値は文字列で返る */
type SectionRow = { lesson_id: string; section_no: string };
/** app.quiz_results の 1 行。last_correct は 't' / 'f' / null */
type QuizRow = { quiz_id: string; last_correct: string | null; due: string };
/** app.question_progress の 1 行 */
type QuestionRow = { question_id: string; status: string };

router.get('/', async (c) => {
  const content = await getContent();

  const [sectionRows, quizRows, questionRows] = await Promise.all([
    query<SectionRow>(`SELECT lesson_id, section_no::text AS section_no FROM app.section_progress`),
    query<QuizRow>(
      // due（今日やるべき）の定義は progress.ts と必ず同じにする。
      // ずれるとホームの復習バナーと復習ページの件数が食い違う。
      `SELECT quiz_id, last_correct,
              (due_on <= CURRENT_DATE OR last_correct IS FALSE) AS due
         FROM app.quiz_results`,
    ),
    query<QuestionRow>(`SELECT question_id, status::text AS status FROM app.question_progress`),
  ]);

  // 引きやすい形に直す
  const readSections = new Set(sectionRows.map((row) => `${row.lesson_id}#${row.section_no}`));
  const quizById = new Map(quizRows.map((row) => [row.quiz_id, row]));
  const statusById = new Map(questionRows.map((row) => [row.question_id, row.status]));

  let quizCount = 0;
  let quizzesAnswered = 0;
  let quizzesDue = 0;
  let questionCount = 0;
  let questionsDone = 0;

  /** 章 1 つ分の目次と進捗を作る */
  const summarize = (lessonId: string): LessonSummary | null => {
    const lesson = content.lessons.get(lessonId);
    if (lesson === undefined) return null;

    const sectionsRead = lesson.sections.filter((section) =>
      readSections.has(`${lessonId}#${section.no}`),
    ).length;

    const quizzes = lesson.sections.flatMap((section) => section.quizzes);
    let quizzesCorrect = 0;
    for (const quiz of quizzes) {
      quizCount++;
      const row = quizById.get(quiz.id);
      if (row === undefined) continue;
      quizzesAnswered++;
      if (row.last_correct === 't') quizzesCorrect++;
      if (row.due === 't') quizzesDue++;
    }

    let lessonQuestionsDone = 0;
    for (const question of lesson.questions) {
      questionCount++;
      if (statusById.get(question.id) === 'done') {
        lessonQuestionsDone++;
        questionsDone++;
      }
    }

    return {
      id: lesson.id,
      title: lesson.title,
      summary: lesson.summary,
      order: lesson.order,
      sectionCount: lesson.sections.length,
      sectionsRead,
      quizCount: quizzes.length,
      quizzesCorrect,
      questionCount: lesson.questions.length,
      questionsDone: lessonQuestionsDone,
    };
  };

  const parts = content.parts.map((part) => ({
    id: part.id,
    title: part.title,
    description: part.description,
    lessons: part.lessonIds
      .map(summarize)
      .filter((lesson): lesson is LessonSummary => lesson !== null),
  }));

  const course: Course = {
    title: content.title,
    parts,
    summary: {
      lessonCount: content.lessons.size,
      questionCount,
      questionsDone,
      quizCount,
      quizzesAnswered,
      quizzesDue,
    },
  };
  return c.json(course);
});

export default router;
