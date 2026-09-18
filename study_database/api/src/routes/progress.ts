// ============================================================================
// /api/progress … 学習の進み具合
//
//   GET  /            全体の進捗（章ごとの数と合計）
//   POST /question    演習に done / skipped を手で付ける
//   POST /section     節を既読にする
//
// 「全部で何節・何問あるか」は教材（content.ts）が、
// 「どこまでやったか」は app スキーマ（progress.ts）が知っている。
// ここはその 2 つを呼んで繋ぐだけ。
// ============================================================================

import { Hono } from 'hono';
import {
  isQuestionStatus,
  loadLessonOutlines,
  loadProgress,
  markSectionRead,
  setQuestionStatus,
} from '../progress.js';

const router = new Hono();

/** 演習 ID の形。"03_join/q01" */
const QUESTION_ID_PATTERN = /^[A-Za-z0-9_-]+\/[A-Za-z0-9_-]+$/;

/** 章 ID の形。"03_join" */
const LESSON_ID_PATTERN = /^[A-Za-z0-9_-]+$/;

// ---------------------------------------------------------------- GET /

router.get('/', async (c) => {
  // 「全部で何節・何問あるか」は教材から、「どこまでやったか」は app スキーマから
  const lessons = await loadLessonOutlines();
  return c.json(await loadProgress(lessons));
});

// ---------------------------------------------------------------- POST /question

router.post('/question', async (c) => {
  const body = await c.req.json().catch(() => null);
  if (body === null || typeof body !== 'object') {
    return c.json(errorBody('リクエストの本文が JSON ではありません。'), 400);
  }
  const { questionId, status } = body as { questionId?: unknown; status?: unknown };

  if (typeof questionId !== 'string' || !QUESTION_ID_PATTERN.test(questionId)) {
    return c.json(errorBody(`questionId の形が不正です: ${String(questionId)}`), 400);
  }
  if (!isQuestionStatus(status)) {
    return c.json(
      errorBody('status は todo / in_progress / done / skipped のどれかにしてください。'),
      400,
    );
  }

  // 演習 ID の前半が章 ID。"03_join/q01" なら "03_join"
  const [lessonId = ''] = questionId.split('/');
  await setQuestionStatus(questionId, lessonId, status);
  return c.json({ ok: true });
});

// ---------------------------------------------------------------- POST /section

router.post('/section', async (c) => {
  const body = await c.req.json().catch(() => null);
  if (body === null || typeof body !== 'object') {
    return c.json(errorBody('リクエストの本文が JSON ではありません。'), 400);
  }
  const { lessonId, sectionNo } = body as { lessonId?: unknown; sectionNo?: unknown };

  if (typeof lessonId !== 'string' || !LESSON_ID_PATTERN.test(lessonId)) {
    return c.json(errorBody(`lessonId の形が不正です: ${String(lessonId)}`), 400);
  }
  if (typeof sectionNo !== 'number' || !Number.isInteger(sectionNo) || sectionNo < 1) {
    return c.json(errorBody('sectionNo は 1 以上の整数で指定してください。'), 400);
  }

  // 同じ節を二度読んでもエラーにはしない
  await markSectionRead(lessonId, sectionNo);
  return c.json({ ok: true });
});

/** web の api.ts が message を拾える形に揃える */
function errorBody(message: string): { ok: false; error: { message: string } } {
  return { ok: false, error: { message } };
}

export default router;
