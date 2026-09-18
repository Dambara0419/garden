// ============================================================================
// POST /api/explain … 実行計画を見る
//
// EXPLAIN (ANALYZE, BUFFERS, VERBOSE, FORMAT JSON) を実行する。
// analyze: false のときは ANALYZE と BUFFERS を外す（計画を立てるだけで実行しない）。
// ANALYZE 付きはクエリが本当に走るので、必ずトランザクション内で実行して巻き戻す。
// ============================================================================

import { Hono } from 'hono';
import { withRollback } from '../db.js';
import { applyStatementTimeout, splitStatements, toPgError } from '../runner.js';
import type { CellValue, ExplainResult } from '../types.js';

const router = new Hono();

const STATEMENT_TIMEOUT = '10s';

router.post('/', async (c) => {
  const body = await c.req.json().catch(() => null);
  if (body === null || typeof body !== 'object') {
    return c.json(errorResult('リクエストの本文が JSON ではありません。'), 400);
  }
  const { sql, analyze } = body as { sql?: unknown; analyze?: unknown };

  if (typeof sql !== 'string' || sql.trim() === '') {
    return c.json(errorResult('sql が空です。計画を見たい SQL を書いてください。'), 400);
  }
  if (analyze !== undefined && typeof analyze !== 'boolean') {
    return c.json(errorResult('analyze は true か false で指定してください。'), 400);
  }

  // EXPLAIN は 1 文にしかかけられない
  const statements = splitStatements(sql);
  if (statements.length === 0) {
    return c.json(errorResult('SQL が空です。'), 400);
  }
  if (statements.length > 1) {
    return c.json(errorResult('EXPLAIN は 1 文にだけかけられます。文を 1 つにしてください。'), 400);
  }
  const target = statements[0]!;
  const withAnalyze = analyze ?? true;

  // VERBOSE は出力する列まで見せてくれるので常に付ける
  const options = withAnalyze ? 'ANALYZE, BUFFERS, VERBOSE' : 'VERBOSE';
  const jsonPrefix = `EXPLAIN (${options}, FORMAT JSON)\n`;
  const textPrefix = `EXPLAIN (${options}, FORMAT TEXT)\n`;

  // ANALYZE 無しでも道を分けると読みにくいので、常にトランザクション内で実行して巻き戻す
  const result = await withRollback(async (client): Promise<ExplainResult> => {
    try {
      await applyStatementTimeout(client, STATEMENT_TIMEOUT, 'local');

      // FORMAT JSON。型パーサを切ってあるので中身は文字列で返る
      const jsonResult = await client.query<CellValue[]>({
        text: jsonPrefix + target,
        rowMode: 'array',
      });
      const planText = jsonResult.rows[0]?.[0] ?? '[]';

      // 同じものを FORMAT TEXT でも取る。こちらは人が読む・貼り付ける用
      const textResult = await client.query<CellValue[]>({
        text: textPrefix + target,
        rowMode: 'array',
      });
      const text = textResult.rows.map((row) => row[0] ?? '').join('\n');

      return { ok: true, plan: JSON.parse(planText) as unknown, text };
    } catch (err) {
      const error = toPgError(err, 0, 1);
      // position は EXPLAIN (...) を足した文の中の位置なので、
      // 学習者が書いた SQL の中の位置に直してから返す
      if (error.position !== undefined) {
        const shifted = error.position - jsonPrefix.length;
        if (shifted >= 1) error.position = shifted;
        else delete error.position;
      }
      return { ok: false, error };
    }
  });

  return c.json(result);
});

function errorResult(message: string): ExplainResult {
  return { ok: false, error: { message } };
}

export default router;
