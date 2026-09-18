// ============================================================================
// GET /api/review … 今日復習すべきクイズ
//
// 出すのは 2 種類。
//   ・復習日（due_on）が今日以前のもの
//   ・一度間違えて、まだ正解していないもの
//
// 並びは章の順。1 回の復習が長くなりすぎないよう既定で 20 問までにする。
// 打ち切った分も分かるよう、対象の総数（total）も返す。
// ============================================================================

import { Hono } from 'hono';
import { getContent } from '../content.js';
import {
  loadDueQuizzes,
  loadQuizStates,
  toQuizForClient,
  type ReviewItem,
  type ReviewQueue,
} from '../quiz.js';
import { loadQuizContent } from './quiz.js';

const router = new Hono();

/** 1 回に出す上限。多すぎると復習が終わらない */
const DEFAULT_LIMIT = 20;

/** 上限として受け付ける最大値 */
const MAX_LIMIT = 200;

/** 章 ID から「何番目の章か」と題名を引ける表を作る */
async function loadLessonIndex(): Promise<Map<string, { title: string; order: number }>> {
  const content = await getContent();
  const index = new Map<string, { title: string; order: number }>();
  for (const lesson of content.lessons.values()) {
    index.set(lesson.id, { title: lesson.title, order: lesson.order });
  }
  return index;
}

router.get('/', async (c) => {
  const limit = parseLimit(c.req.query('limit'));
  const due = await loadDueQuizzes();
  const lessons = await loadLessonIndex();

  // 章の順に並べる。同じ章の中は節の順、さらに同じならクイズ ID の順
  const sorted = [...due].sort((a, b) => {
    const orderA = lessons.get(a.lessonId)?.order ?? Number.MAX_SAFE_INTEGER;
    const orderB = lessons.get(b.lessonId)?.order ?? Number.MAX_SAFE_INTEGER;
    if (orderA !== orderB) return orderA - orderB;
    const sectionA = a.sectionNo ?? Number.MAX_SAFE_INTEGER;
    const sectionB = b.sectionNo ?? Number.MAX_SAFE_INTEGER;
    if (sectionA !== sectionB) return sectionA - sectionB;
    return a.quizId.localeCompare(b.quizId);
  });

  const states = await loadQuizStates(sorted.map((quiz) => quiz.quizId));

  const items: ReviewItem[] = [];
  for (const entry of sorted) {
    const quiz = await loadQuizContent(entry.quizId);
    // 教材から消えたクイズは、記録が残っていても出さない
    if (quiz === null) continue;
    items.push({
      quiz: toQuizForClient(quiz, states.get(entry.quizId) ?? null),
      lessonId: entry.lessonId,
      lessonTitle: lessons.get(entry.lessonId)?.title ?? entry.lessonId,
      sectionNo: entry.sectionNo,
      dueOn: entry.dueOn,
    });
  }

  const queue: ReviewQueue = { items: items.slice(0, limit), total: items.length };
  return c.json(queue);
});

/** ?limit= の指定を読む。おかしな値なら既定値に戻す */
function parseLimit(value: string | undefined): number {
  if (value === undefined) return DEFAULT_LIMIT;
  const limit = Number(value);
  if (!Number.isInteger(limit) || limit < 1) return DEFAULT_LIMIT;
  return Math.min(limit, MAX_LIMIT);
}

export default router;
