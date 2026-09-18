// ============================================================================
// GET /api/lessons/:lessonId … 章の解説・クイズ・章末演習
//
// 解説は content/ から取り、既読やクイズの成績は app スキーマから取る。
// クイズは答え（answer / explain / solution）を落としてから返す。
// 答えを返すのは POST /api/quiz/answer（別担当）で、答えた後だけ。
// ============================================================================

import { Hono } from 'hono';
import { getContent } from '../content.js';
import type { QuizContent } from '../content.js';
import { query } from '../db.js';
import type { Lesson, QuestionSummary, QuizForClient, Section } from '../types.js';

const router = new Hono();

type SectionRow = { section_no: string };
type QuizRow = { quiz_id: string; box: string; last_correct: string | null };
type QuestionRow = { question_id: string; status: string };
type NoteRow = { body: string };

router.get('/:lessonId', async (c) => {
  const lessonId = c.req.param('lessonId');
  const content = await getContent();
  const lesson = content.lessons.get(lessonId);
  if (lesson === undefined) {
    return c.json({ ok: false, error: { message: `章 ${lessonId} はありません。` } }, 404);
  }

  const [sectionRows, quizRows, questionRows, noteRows] = await Promise.all([
    query<SectionRow>(
      `SELECT section_no::text AS section_no FROM app.section_progress WHERE lesson_id = $1`,
      [lessonId],
    ),
    query<QuizRow>(
      `SELECT quiz_id, box::text AS box, last_correct FROM app.quiz_results WHERE lesson_id = $1`,
      [lessonId],
    ),
    query<QuestionRow>(
      `SELECT question_id, status::text AS status FROM app.question_progress WHERE lesson_id = $1`,
      [lessonId],
    ),
    query<NoteRow>(`SELECT body FROM app.notes WHERE lesson_id = $1`, [lessonId]),
  ]);

  const readSections = new Set(sectionRows.map((row) => Number(row.section_no)));
  const quizById = new Map(quizRows.map((row) => [row.quiz_id, row]));
  const statusById = new Map(questionRows.map((row) => [row.question_id, row.status]));

  /** クイズから答えを落とし、学習者の成績を足す */
  const toClientQuiz = (quiz: QuizContent): QuizForClient => {
    const row = quizById.get(quiz.id);
    const forClient: QuizForClient = {
      id: quiz.id,
      type: quiz.type,
      question: quiz.question,
      answered: row !== undefined,
      lastCorrect: row === undefined || row.last_correct === null ? null : row.last_correct === 't',
      box: row === undefined ? 0 : Number(row.box),
    };
    if (quiz.choices !== null) forClient.choices = quiz.choices;
    if (quiz.sql !== null) forClient.sql = quiz.sql;
    if (quiz.starter !== null) forClient.starter = quiz.starter;
    return forClient;
  };

  const sections: Section[] = lesson.sections.map((section) => ({
    no: section.no,
    heading: section.heading,
    markdown: section.markdown,
    quizzes: section.quizzes.map(toClientQuiz),
    read: readSections.has(section.no),
  }));

  const questions: QuestionSummary[] = lesson.questions.map((question) => ({
    id: question.id,
    title: question.title,
    type: question.type,
    difficulty: question.difficulty,
    status: toStatus(statusById.get(question.id)),
    section: question.section,
  }));

  // 前後の章は course.yaml の並び順で決める
  const index = content.lessonIds.indexOf(lessonId);
  const prevLessonId = index > 0 ? content.lessonIds[index - 1] ?? null : null;
  const nextLessonId = index >= 0 ? content.lessonIds[index + 1] ?? null : null;

  const body: Lesson = {
    id: lesson.id,
    title: lesson.title,
    summary: lesson.summary,
    partId: lesson.partId,
    docs: lesson.docs,
    intro: lesson.intro,
    sections,
    questions,
    note: noteRows[0]?.body ?? '',
    prevLessonId,
    nextLessonId,
  };
  return c.json(body);
});

/** app.progress_status の値を QuestionSummary['status'] に直す。行が無ければ todo */
function toStatus(value: string | undefined): QuestionSummary['status'] {
  if (value === 'in_progress' || value === 'done' || value === 'skipped') return value;
  return 'todo';
}

export default router;
