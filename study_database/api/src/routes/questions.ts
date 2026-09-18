// ============================================================================
// GET /api/questions/:lessonId/:name … 章末演習 1 問
//
// 演習 ID は "00_intro/q01" のようにスラッシュを含むので、パスを 2 つに分けて受ける。
// 模範解答（solution.sql）と check.sql はここでは返さない。答えそのものだから。
// ============================================================================

import { Hono } from 'hono';
import { getContent } from '../content.js';
import { query } from '../db.js';
import type { Question, QuestionSummary } from '../types.js';

const router = new Hono();

type ProgressRow = { status: string; attempt_count: string; last_sql: string | null };

router.get('/:lessonId/:name', async (c) => {
  const questionId = `${c.req.param('lessonId')}/${c.req.param('name')}`;
  const content = await getContent();
  const question = content.questions.get(questionId);
  if (question === undefined) {
    return c.json({ ok: false, error: { message: `演習 ${questionId} はありません。` } }, 404);
  }

  const rows = await query<ProgressRow>(
    `SELECT status::text AS status, attempt_count::text AS attempt_count, last_sql
       FROM app.question_progress
      WHERE question_id = $1`,
    [questionId],
  );
  const progress = rows[0];

  // 前後の演習は同じ章の中で決める。章をまたぐ移動は章のページから行う
  const lesson = content.lessons.get(question.lessonId);
  const siblings = lesson?.questions ?? [];
  const index = siblings.findIndex((item) => item.id === questionId);
  const prevQuestionId = index > 0 ? siblings[index - 1]?.id ?? null : null;
  const nextQuestionId = index >= 0 ? siblings[index + 1]?.id ?? null : null;

  const body: Question = {
    id: question.id,
    title: question.title,
    type: question.type,
    difficulty: question.difficulty,
    status: toStatus(progress?.status),
    section: question.section,
    lessonId: question.lessonId,
    lessonTitle: question.lessonTitle,
    markdown: question.markdown,
    hints: question.hints,
    starter: question.starter,
    ordered: question.ordered,
    lastSql: progress?.last_sql ?? null,
    attemptCount: progress === undefined ? 0 : Number(progress.attempt_count),
    prevQuestionId,
    nextQuestionId,
  };
  return c.json(body);
});

/** app.progress_status の値を QuestionSummary['status'] に直す。行が無ければ todo */
function toStatus(value: string | undefined): QuestionSummary['status'] {
  if (value === 'in_progress' || value === 'done' || value === 'skipped') return value;
  return 'todo';
}

export default router;
