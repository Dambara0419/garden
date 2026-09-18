// ============================================================================
// POST /api/run … 学習者が書いた SQL を実行する
//
// 2 つのモードがある。
//   questionId あり（演習ページの「実行」）
//     トランザクションの中で実行して必ず ROLLBACK する。
//     UPDATE や DELETE を書いても題材データ（Pagila）は壊れない。
//     その演習に setup.sql があれば、同じトランザクションで先に流す。
//   questionId なし（Playground）
//     autocommit。学習者が本当に変更を残せる場所。
// ============================================================================

import { Hono } from 'hono';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { withClient, withRollback } from '../db.js';
import { applyStatementTimeout, executeSql } from '../runner.js';
import type { RunResult } from '../types.js';

const router = new Hono();

/** 長すぎるクエリで学習が止まらないように打ち切る */
const STATEMENT_TIMEOUT = '5s';

const CONTENT_DIR = process.env.CONTENT_DIR ?? path.resolve(process.cwd(), '../content');

/** 演習 ID の形。"03_join/q01"。パスに組み立てるので余計な文字を弾く */
const QUESTION_ID_PATTERN = /^[A-Za-z0-9_-]+\/[A-Za-z0-9_-]+$/;

router.post('/', async (c) => {
  const body = await c.req.json().catch(() => null);
  if (body === null || typeof body !== 'object') {
    return c.json(errorResult('リクエストの本文が JSON ではありません。'), 400);
  }
  const { sql, questionId } = body as { sql?: unknown; questionId?: unknown };

  if (typeof sql !== 'string' || sql.trim() === '') {
    return c.json(errorResult('sql が空です。実行する SQL を書いてください。'), 400);
  }
  if (questionId !== undefined && questionId !== null) {
    if (typeof questionId !== 'string' || !QUESTION_ID_PATTERN.test(questionId)) {
      return c.json(errorResult(`questionId の形が不正です: ${String(questionId)}`), 400);
    }
  }

  // ---- 演習モード: トランザクション内で実行して必ず巻き戻す
  if (typeof questionId === 'string') {
    const setupSql = await readSetupSql(questionId);
    const result = await withRollback(async (client) => {
      await applyStatementTimeout(client, STATEMENT_TIMEOUT, 'local');

      if (setupSql !== null) {
        const setup = await executeSql(client, setupSql, { rolledBack: true });
        if (!setup.ok) return setupFailure(setup);
      }

      return executeSql(client, sql, { rolledBack: true });
    });
    return c.json(result);
  }

  // ---- Playground モード: autocommit
  const result = await withClient(async (client) => {
    try {
      await applyStatementTimeout(client, STATEMENT_TIMEOUT, 'session');
      return await executeSql(client, sql, { rolledBack: false });
    } finally {
      // 接続はプールに戻して他のリクエストでも使う。
      // 学習者が BEGIN だけ書いて COMMIT を書かなかった場合に
      // トランザクションを開いたまま返さないよう、ここで必ず閉じる。
      // （トランザクションが無ければ PostgreSQL が警告を出すだけで害はない）
      await client.query('ROLLBACK').catch(() => undefined);
      await client.query('RESET statement_timeout').catch(() => undefined);
    }
  });
  return c.json(result);
});

/**
 * setup.sql の失敗を、学習者の SQL の失敗と取り違えられない形にして返す。
 * setup.sql が壊れているのは教材側の問題なので、そうと分かる文言を先頭に足す。
 */
function setupFailure(setup: RunResult): RunResult {
  const error = {
    ...setup.error,
    message: `この演習の setup.sql の実行に失敗しました: ${setup.error?.message ?? ''}`,
  };
  // position と statementIndex は setup.sql の中の位置で、学習者が書いた SQL とは
  // 対応しない。そのまま返すとエディタの誤った場所に下線が引かれるので消す
  delete error.position;
  delete error.statementIndex;
  return { ok: false, statements: [], error, totalMs: setup.totalMs, rolledBack: true };
}

/**
 * 演習に setup.sql があれば null ではなくその中身を返す。無ければ null。
 *
 * 本来は content モジュール（別担当）が教材を読み込んで持っているべきもの。
 * それが入るまでの暫定として CONTENT_DIR 配下のパスを直接組み立てて読む。
 */
async function readSetupSql(questionId: string): Promise<string | null> {
  const [lessonId, name] = questionId.split('/');
  const file = path.join(CONTENT_DIR, 'lessons', String(lessonId), 'questions', `${name}.setup.sql`);
  try {
    return await readFile(file, 'utf8');
  } catch (err) {
    if (isNotFound(err)) return null;
    throw err;
  }
}

function isNotFound(err: unknown): boolean {
  return typeof err === 'object' && err !== null && 'code' in err && err.code === 'ENOENT';
}

/** 実行にたどり着けなかったときも RunResult の形で返す。web 側の分岐を減らすため */
function errorResult(message: string): RunResult {
  return { ok: false, statements: [], error: { message }, totalMs: 0, rolledBack: false };
}

export default router;
