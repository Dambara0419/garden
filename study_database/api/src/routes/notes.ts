// ============================================================================
// /api/notes/:lessonId … 章ごとの自由メモ
//
//   GET  /:lessonId   保存してあるメモを読む
//   PUT  /:lessonId   メモを保存する（空文字も保存できる＝消せる）
//
// 保存先は app.notes。1 章につき 1 行なので、INSERT ... ON CONFLICT で上書きする。
// ============================================================================

import { Hono } from 'hono';
import { query } from '../db.js';

const router = new Hono();

/** 章 ID の形。"03_join" */
const LESSON_ID_PATTERN = /^[A-Za-z0-9_-]+$/;

/** 章のメモを読む。まだ何も書いていなければ空文字。章のページからも使う */
export async function readNote(lessonId: string): Promise<string> {
  const rows = await query<{ body: string }>(`SELECT body FROM app.notes WHERE lesson_id = $1`, [
    lessonId,
  ]);
  return rows[0]?.body ?? '';
}

/** 章のメモを保存する。空文字もそのまま保存する */
export async function writeNote(lessonId: string, body: string): Promise<void> {
  await query(
    `INSERT INTO app.notes (lesson_id, body, updated_at)
     VALUES ($1, $2, now())
     ON CONFLICT (lesson_id) DO UPDATE
        SET body = EXCLUDED.body, updated_at = now()`,
    [lessonId, body],
  );
}

router.get('/:lessonId', async (c) => {
  const lessonId = c.req.param('lessonId');
  if (!LESSON_ID_PATTERN.test(lessonId)) {
    return c.json(errorBody(`lessonId の形が不正です: ${lessonId}`), 400);
  }
  const rows = await query<{ body: string; updated_at: string }>(
    `SELECT body, updated_at::text AS updated_at FROM app.notes WHERE lesson_id = $1`,
    [lessonId],
  );
  const row = rows[0];
  return c.json({
    lessonId,
    body: row?.body ?? '',
    updatedAt: row?.updated_at ?? null,
  });
});

router.put('/:lessonId', async (c) => {
  const lessonId = c.req.param('lessonId');
  if (!LESSON_ID_PATTERN.test(lessonId)) {
    return c.json(errorBody(`lessonId の形が不正です: ${lessonId}`), 400);
  }

  const payload = await c.req.json().catch(() => null);
  if (payload === null || typeof payload !== 'object') {
    return c.json(errorBody('リクエストの本文が JSON ではありません。'), 400);
  }
  const { body } = payload as { body?: unknown };
  // 空文字はメモを消したいとき。エラーにしない
  if (typeof body !== 'string') {
    return c.json(errorBody('body は文字列で指定してください。'), 400);
  }

  await writeNote(lessonId, body);
  return c.json({ ok: true });
});

/** web の api.ts が message を拾える形に揃える */
function errorBody(message: string): { ok: false; error: { message: string } } {
  return { ok: false, error: { message } };
}

export default router;
