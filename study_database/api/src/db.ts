// ============================================================================
// PostgreSQL への接続をここ 1 か所にまとめる。
//
// この api の方針は「PostgreSQL が返したものを加工せずそのまま見せる」こと。
// そのため node-postgres の型変換をすべて止めて、値は文字列のまま受け取る。
// docs/CONTRACT.md「値の文字列化ルール」を参照。
// ============================================================================

import pg from 'pg';
import type { PoolClient, QueryResultRow } from 'pg';

const { Pool } = pg;

// ---------------------------------------------------------------- 型パーサ

/** 受け取った文字列をそのまま返す。これを全部の型に割り当てて変換を止める */
const asString = (value: string): string => value;

/**
 * node-postgres の型変換をすべて無効にする。
 *
 * pg は int4 を number に、timestamptz を Date に、jsonb を object に変換する。
 * それをやめて PostgreSQL のテキスト表現をそのまま返させる。理由は 3 つ。
 *   1. bigint や numeric を JSON の number にすると精度が落ちる
 *   2. 日付を Date にするとブラウザのタイムゾーンでずれる
 *   3. 模範解答との比較を文字列一致でやるので、比較前に正規化しておきたい
 *
 * pg が変換を登録しているのは組み込み型（配列型・json 型を含む）だけで、
 * その OID はすべて 10000 未満に収まっている。漏れが出ないよう 0..9999 を
 * まとめて素通しに設定する。mpaa_rating や vector のようなユーザー定義型は
 * もともと変換対象ではないので、この設定をしなくても文字列で返る。
 */
function disableAllTypeParsers(): void {
  for (let oid = 0; oid < 10000; oid++) {
    pg.types.setTypeParser(oid, asString);
  }
}

disableAllTypeParsers();

// ---------------------------------------------------------------- 接続プール

const connectionString =
  process.env.DATABASE_URL ?? 'postgres://postgres:postgres@localhost:5433/study';

/** アプリ全体で使い回す接続プール。第 13 章で「接続は使い回すもの」として読む場所 */
export const pool = new Pool({
  connectionString,
  max: 10,
  // 学習アプリなので接続待ちで永遠に固まらないようにしておく
  connectionTimeoutMillis: 10_000,
  idleTimeoutMillis: 30_000,
});

// アイドル中の接続が切れたときに落ちないようにする（DB 再起動時など）
pool.on('error', (err) => {
  console.error('[db] プールの待機中の接続でエラー:', err.message);
});

// ---------------------------------------------------------------- 補助関数

/** 単発のクエリを投げる。接続の取得と返却はこの関数が面倒を見る */
export async function query<R extends QueryResultRow = QueryResultRow>(
  text: string,
  params: unknown[] = [],
): Promise<R[]> {
  const result = await pool.query<R>(text, params);
  return result.rows;
}

/** プールから接続を 1 本借りて fn に渡す。終わったら必ず返す */
export async function withClient<T>(fn: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  try {
    return await fn(client);
  } finally {
    client.release();
  }
}

/**
 * トランザクションの中で fn を実行し、成功しても失敗しても必ず ROLLBACK する。
 *
 * 演習の「実行」や採点はこれを通す。学習者が UPDATE や DELETE を書いても
 * 題材データ（Pagila）が壊れないのはこの関数のおかげ。
 */
export async function withRollback<T>(fn: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    return await fn(client);
  } finally {
    try {
      await client.query('ROLLBACK');
      client.release();
    } catch {
      // ROLLBACK すら通らないのは接続が壊れているとき。プールから捨てる
      client.release(true);
    }
  }
}

/** 終了時にプールを閉じる */
export async function closePool(): Promise<void> {
  await pool.end();
}
