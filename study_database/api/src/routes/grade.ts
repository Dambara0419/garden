// ============================================================================
// POST /api/grade … 章末演習を採点する
//
// 本文は {questionId, sql}。採点の中身は grader.ts にある。
// ここでやるのは入力の確認と、演習が実在するかの確認だけ。
//
// 採点したら必ず提出を記録する（app.attempts に 1 行、app.question_progress を更新）。
// 記録するのはここだけ。提出を受ける口が /api/grade しか無いため、
// ここで呼ばないと演習の進捗が一生動かない。
// ============================================================================

import { Hono } from 'hono';
import { getContent } from '../content.js';
import { gradeQuestion } from '../grader.js';
import { recordAttempt } from '../progress.js';
import type { GradeResult } from '../types.js';

const router = new Hono();

router.post('/', async (c) => {
  const body = await c.req.json().catch(() => null);
  if (body === null || typeof body !== 'object') {
    return c.json({ ok: false, error: { message: 'リクエストの本文が JSON ではありません。' } }, 400);
  }
  const { questionId, sql } = body as { questionId?: unknown; sql?: unknown };

  if (typeof questionId !== 'string' || questionId === '') {
    return c.json({ ok: false, error: { message: 'questionId がありません。' } }, 400);
  }
  if (typeof sql !== 'string' || sql.trim() === '') {
    return c.json({ ok: false, error: { message: 'sql が空です。答えの SQL を書いてください。' } }, 400);
  }

  const content = await getContent();
  const question = content.questions.get(questionId);
  if (question === undefined) {
    return c.json({ ok: false, error: { message: `演習 ${questionId} はありません。` } }, 404);
  }

  const result: GradeResult = await gradeQuestion(question, sql);

  // 提出を記録する。記録に失敗しても採点結果は返す（学習の邪魔をしない）。
  try {
    await recordAttempt({
      questionId,
      lessonId: question.lessonId,
      sql,
      passed: result.passed,
      error: result.run.error?.message ?? null,
      durationMs: result.run.totalMs,
    });
  } catch (err) {
    console.error('提出の記録に失敗しました:', err);
  }

  return c.json(result);
});

export default router;
