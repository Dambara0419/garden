// ============================================================================
// /api/sessions … 2 つの接続を並べて使う（第 10 章）
//
//   GET    /          開いている接続の一覧
//   POST   /          {label, isolationLevel?} で専用接続を 1 本作る
//   POST   /:id/exec  {sql} をその接続で実行する（autocommit しない）
//   GET    /:id/state トランザクション状態・保持しているロック・待ちの有無
//   DELETE /:id       接続を解放する（未コミットは巻き戻る）
//
// 実体は sessions.ts にある。ここは HTTP との境目だけ。
// ============================================================================

import { Hono } from 'hono';
import {
  closeSession,
  createSession,
  execInSession,
  getSessionState,
  isolationLevelChoices,
  listSessionStates,
} from '../sessions.js';
import type { RunResult } from '../types.js';

const router = new Hono();

/** ラベルの長さの上限。画面に並べるものなので短くする */
const MAX_LABEL_LENGTH = 40;

// ---------------------------------------------------------------- 一覧

router.get('/', async (c) => {
  return c.json(await listSessionStates());
});

// ---------------------------------------------------------------- 作る

router.post('/', async (c) => {
  const body = await c.req.json().catch(() => null);
  if (body === null || typeof body !== 'object') {
    return c.json(errorBody('リクエストの本文が JSON ではありません。'), 400);
  }
  const { label, isolationLevel } = body as { label?: unknown; isolationLevel?: unknown };

  if (typeof label !== 'string' || label.trim() === '') {
    return c.json(errorBody('label を付けてください（「セッション A」など）。'), 400);
  }
  if (label.length > MAX_LABEL_LENGTH) {
    return c.json(errorBody(`label は ${MAX_LABEL_LENGTH} 文字までにしてください。`), 400);
  }
  if (isolationLevel !== undefined && typeof isolationLevel !== 'string') {
    return c.json(
      errorBody(`isolationLevel は文字列で指定してください（${isolationLevelChoices().join(' / ')}）。`),
      400,
    );
  }

  try {
    const state = await createSession(label.trim(), isolationLevel);
    return c.json(state, 201);
  } catch (err) {
    // 分離レベルの指定間違いは学習者が直せるので 400 で返す
    const message = err instanceof Error ? err.message : String(err);
    return c.json(errorBody(message), 400);
  }
});

// ---------------------------------------------------------------- 実行

router.post('/:id/exec', async (c) => {
  const id = c.req.param('id');
  const body = await c.req.json().catch(() => null);
  if (body === null || typeof body !== 'object') {
    return c.json(runErrorBody('リクエストの本文が JSON ではありません。'), 400);
  }
  const { sql } = body as { sql?: unknown };
  if (typeof sql !== 'string' || sql.trim() === '') {
    return c.json(runErrorBody('sql が空です。実行する SQL を書いてください。'), 400);
  }

  // BEGIN も COMMIT も学習者が自分で打つ。ここでは何も足さない
  const result = await execInSession(id, sql);
  if (result === null) {
    return c.json(runErrorBody(`その接続は開いていません: ${id}`), 404);
  }
  return c.json(result);
});

// ---------------------------------------------------------------- 様子を見る

router.get('/:id/state', async (c) => {
  const id = c.req.param('id');
  const state = await getSessionState(id);
  if (state === null) {
    return c.json(errorBody(`その接続は開いていません: ${id}`), 404);
  }
  return c.json(state);
});

// ---------------------------------------------------------------- 閉じる

router.delete('/:id', async (c) => {
  const id = c.req.param('id');
  const closed = await closeSession(id);
  if (!closed) {
    return c.json(errorBody(`その接続は開いていません: ${id}`), 404);
  }
  return c.json({ ok: true });
});

/** web の api.ts が message を拾える形に揃える */
function errorBody(message: string): { ok: false; error: { message: string } } {
  return { ok: false, error: { message } };
}

/** exec は RunResult を返す約束なので、失敗も RunResult の形で返す */
function runErrorBody(message: string): RunResult {
  return { ok: false, statements: [], error: { message }, totalMs: 0, rolledBack: false };
}

export default router;
