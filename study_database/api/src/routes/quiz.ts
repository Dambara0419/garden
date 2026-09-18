// ============================================================================
// POST /api/quiz/answer … 解説の途中のクイズに答える
//
// 採点そのものは quiz.ts が行う。ここは
//   1. 本文を確かめ
//   2. 教材（content.ts）からそのクイズを引き
//   3. quiz.ts に渡して結果を返す
// だけを受け持つ。
// ============================================================================

import { Hono } from 'hono';
import { getContent, type QuizContent } from '../content.js';
import { answerQuiz } from '../quiz.js';

const router = new Hono();

/**
 * 教材からクイズを 1 問引く。見つからなければ null。
 * 復習のルーター（routes/review.ts）からも使う。
 */
export async function loadQuizContent(quizId: string): Promise<QuizContent | null> {
  const content = await getContent();
  return content.quizzes.get(quizId) ?? null;
}

router.post('/answer', async (c) => {
  const body = await c.req.json().catch(() => null);
  if (body === null || typeof body !== 'object') {
    return c.json(errorBody('リクエストの本文が JSON ではありません。'), 400);
  }
  const { quizId, answer } = body as { quizId?: unknown; answer?: unknown };

  // クイズ ID は "03_join#inner-join-rowcount" の形。教材の Map を引くだけなので
  // 形のふるいは緩くてよい（見つからなければ 404 になる）
  if (typeof quizId !== 'string' || !quizId.includes('#')) {
    return c.json(errorBody(`quizId の形が不正です: ${String(quizId)}`), 400);
  }
  if (answer === undefined || answer === null) {
    return c.json(errorBody('answer がありません。答えを選んでから送ってください。'), 400);
  }

  const quiz = await loadQuizContent(quizId);
  if (quiz === null) {
    return c.json(errorBody(`そのクイズは見つかりません: ${quizId}`), 404);
  }

  // 採点し、predict なら実際に実行し、結果を記録して返す
  return c.json(await answerQuiz(quiz, answer));
});

/** web の api.ts が message を拾える形に揃える */
function errorBody(message: string): { ok: false; error: { message: string } } {
  return { ok: false, error: { message } };
}

export default router;
