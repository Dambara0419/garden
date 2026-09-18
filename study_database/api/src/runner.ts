// ============================================================================
// 学習者が書いた SQL を実行して RunResult に組み立てる、この api の中核。
//
// やることは 3 つ。
//   1. セミコロンで文に分ける（splitStatements）
//   2. 1 文ずつ実行して時間を測る（executeSql）
//   3. エラーは握りつぶさずそのまま PgError にして返す
// ============================================================================

import pg from 'pg';
import type { PoolClient } from 'pg';
import { query } from './db.js';
import type { CellValue, FieldInfo, PgError, RunResult, StatementResult } from './types.js';

/**
 * RAISE NOTICE などで届く通知。
 * pg が渡してくる NoticeMessage のうち、ここで使う分だけを書いた型
 * （pg は NoticeMessage 型を公開していないため）。
 */
type PgNotice = { severity?: string; message?: string; detail?: string };

/** 1 文あたりに返す既定の最大行数 */
export const DEFAULT_MAX_ROWS = 500;

// ============================================================================
// 1. SQL を文に分ける
// ============================================================================

/** 識別子に使える文字か。ドル引用符や E'' の判定で「直前が識別子の途中か」を見るのに使う */
function isIdentifierChar(ch: string | undefined): boolean {
  return ch !== undefined && /[A-Za-z0-9_$]/.test(ch);
}

/**
 * 位置 i から始まるドル引用符の開始タグを読む。
 * "$$" や "$body$" ならその文字列を、ドル引用符でなければ null を返す。
 * `$1` のようなパラメータ記号はタグの先頭が数字なので null になる。
 */
function readDollarTag(sql: string, i: number): string | null {
  let j = i + 1;
  while (j < sql.length) {
    const ch = sql[j]!;
    const isFirst = j === i + 1;
    if (/[A-Za-z_]/.test(ch) || (!isFirst && /[0-9]/.test(ch))) {
      j++;
      continue;
    }
    break;
  }
  if (sql[j] !== '$') return null;
  return sql.slice(i, j + 1);
}

/**
 * 引用符で囲まれた範囲を読み飛ばし、閉じた次の位置を返す。
 * 開始の引用符の次（i）から呼ぶこと。'' や "" は引用符自身を表すエスケープなので飛ばす。
 * backslash が真のときは E'...' として \ によるエスケープも見る。
 */
function skipQuoted(sql: string, i: number, quote: string, backslash: boolean): number {
  while (i < sql.length) {
    const ch = sql[i]!;
    if (backslash && ch === '\\') {
      i += 2;
      continue;
    }
    if (ch === quote) {
      if (sql[i + 1] === quote) {
        i += 2; // '' や "" は文字そのもの。まだ閉じていない
        continue;
      }
      return i + 1;
    }
    i++;
  }
  return sql.length; // 閉じていないときは末尾まで
}

/**
 * SQL をセミコロンで文に分ける。
 *
 * 単純に split(';') ではいけない。次のどれもセミコロンを含みうるため。
 *   'a;b'          シングルクォート文字列（'' で ' 自身を表す）
 *   E'a\'b;c'      E 形式の文字列（\ によるエスケープが効く）
 *   "col;name"     ダブルクォートの識別子（"" で " 自身を表す）
 *   $$ ... ; ... $$ / $tag$ ... $tag$   ドル引用符（PL/pgSQL の関数本体で必須）
 *   -- ; まで      行コメント
 *   /* ; *\/       ブロックコメント（PostgreSQL のものは入れ子にできる）
 *
 * 返すのはセミコロンを取り除き前後の空白を落とした文の配列。
 * 空白だけの文やコメントだけの文は含めない。
 * 文の前に書かれたコメントはその文の一部として残す（実際に送る文字列と
 * エラーの position を対応させたいため）。
 */
export function splitStatements(sql: string): string[] {
  const statements: string[] = [];
  let start = 0; // 今読んでいる文の開始位置
  let hasCode = false; // 今の文に空白とコメント以外が現れたか
  let i = 0;

  // 今の文を切り出して積む
  const flush = (end: number): void => {
    if (hasCode) {
      const text = sql.slice(start, end).trim();
      if (text.length > 0) statements.push(text);
    }
    hasCode = false;
  };

  while (i < sql.length) {
    const ch = sql[i]!;
    const next = sql[i + 1];

    // 行コメント。改行まで読み飛ばす
    if (ch === '-' && next === '-') {
      i += 2;
      while (i < sql.length && sql[i] !== '\n') i++;
      continue;
    }

    // ブロックコメント。入れ子を数える
    if (ch === '/' && next === '*') {
      let depth = 1;
      i += 2;
      while (i < sql.length && depth > 0) {
        if (sql[i] === '/' && sql[i + 1] === '*') {
          depth++;
          i += 2;
        } else if (sql[i] === '*' && sql[i + 1] === '/') {
          depth--;
          i += 2;
        } else {
          i++;
        }
      }
      continue;
    }

    // E'...' 形式。直前が識別子の途中（cafe' のような場合）でないときだけ
    if ((ch === 'e' || ch === 'E') && next === "'" && !isIdentifierChar(sql[i - 1])) {
      hasCode = true;
      i = skipQuoted(sql, i + 2, "'", true);
      continue;
    }

    // 通常の文字列
    if (ch === "'") {
      hasCode = true;
      i = skipQuoted(sql, i + 1, "'", false);
      continue;
    }

    // ダブルクォートの識別子
    if (ch === '"') {
      hasCode = true;
      i = skipQuoted(sql, i + 1, '"', false);
      continue;
    }

    // ドル引用符
    if (ch === '$' && !isIdentifierChar(sql[i - 1])) {
      const tag = readDollarTag(sql, i);
      if (tag !== null) {
        hasCode = true;
        const closeAt = sql.indexOf(tag, i + tag.length);
        i = closeAt === -1 ? sql.length : closeAt + tag.length;
        continue;
      }
    }

    // 文の区切り
    if (ch === ';') {
      flush(i);
      i++;
      start = i;
      continue;
    }

    if (!/\s/.test(ch)) hasCode = true;
    i++;
  }

  flush(sql.length); // 末尾にセミコロンが無い文
  return statements;
}

// ============================================================================
// 2. OID から型名への対応表
// ============================================================================

let typeNamesPromise: Promise<Map<number, string>> | null = null;

/**
 * pg_type を 1 回だけ読んで「OID → 型名」の対応表を作る。
 * 結果の列の型名（integer, timestamp with time zone など）を出すのに使う。
 * 問い合わせのたびに引くと遅いのでプロセス内にキャッシュする。
 */
export function loadTypeNames(): Promise<Map<number, string>> {
  if (typeNamesPromise === null) {
    typeNamesPromise = fetchTypeNames().catch((err: unknown) => {
      typeNamesPromise = null; // 失敗したら次回やり直せるようにする
      throw err;
    });
  }
  return typeNamesPromise;
}

async function fetchTypeNames(): Promise<Map<number, string>> {
  const rows = await query<{ oid: string; name: string }>(
    `SELECT oid::text AS oid, format_type(oid, NULL) AS name FROM pg_type`,
  );
  const map = new Map<number, string>();
  for (const row of rows) map.set(Number(row.oid), row.name);
  return map;
}

// ============================================================================
// 3. SQL を実行する
// ============================================================================

export type ExecuteOptions = {
  /** statement_timeout に渡す値。'5s' など。省略すると設定しない */
  statementTimeout?: string;
  /** トランザクション内なら 'local'（SET LOCAL）、autocommit なら 'session'（SET） */
  timeoutScope?: 'local' | 'session';
  /** 1 文あたりに返す最大行数。既定 500 */
  maxRows?: number;
  /** 呼び出し側が巻き戻すなら true。RunResult.rolledBack にそのまま入る */
  rolledBack?: boolean;
};

/** statement_timeout に渡してよい値か。SET は値を埋め込むしかないので形を確かめる */
const TIMEOUT_PATTERN = /^\d+(ms|s|min)?$/;

/** statement_timeout を設定する。トランザクション内なら SET LOCAL を使う */
export async function applyStatementTimeout(
  client: PoolClient,
  value: string,
  scope: 'local' | 'session',
): Promise<void> {
  if (!TIMEOUT_PATTERN.test(value)) {
    throw new Error(`statement_timeout の値が不正です: ${value}`);
  }
  const local = scope === 'local' ? 'LOCAL ' : '';
  await client.query(`SET ${local}statement_timeout = '${value}'`);
}

/**
 * SQL を文ごとに実行して RunResult を組み立てる。
 * エラーが起きた文で止め、そこまでの結果と PgError を返す（例外は投げない）。
 */
export async function executeSql(
  client: PoolClient,
  sql: string,
  options: ExecuteOptions = {},
): Promise<RunResult> {
  const maxRows = options.maxRows ?? DEFAULT_MAX_ROWS;
  const rolledBack = options.rolledBack ?? false;
  const statements = splitStatements(sql);
  const results: StatementResult[] = [];
  const startedAt = performance.now();

  // RAISE NOTICE などの通知を拾う。文ごとに集め直す
  const noticeBuffer: string[] = [];
  const onNotice = (msg: PgNotice): void => {
    noticeBuffer.push(formatNotice(msg));
  };
  client.on('notice', onNotice);

  try {
    if (options.statementTimeout !== undefined) {
      await applyStatementTimeout(client, options.statementTimeout, options.timeoutScope ?? 'local');
    }
    const typeNames = await loadTypeNames();

    for (let index = 0; index < statements.length; index++) {
      const statement = statements[index]!;
      noticeBuffer.length = 0;
      const statementStartedAt = performance.now();
      try {
        // 行は配列で受け取る。列名が重複してもつぶれないようにするため
        const result = await client.query<CellValue[]>({ text: statement, rowMode: 'array' });
        const truncated = result.rows.length > maxRows;
        const fields: FieldInfo[] = result.fields.map((field) => ({
          name: field.name,
          dataType: typeNames.get(field.dataTypeID) ?? `oid ${field.dataTypeID}`,
        }));
        results.push({
          sql: statement,
          command: result.command,
          rowCount: result.rowCount,
          fields,
          rows: truncated ? result.rows.slice(0, maxRows) : result.rows,
          truncated,
          durationMs: Math.round(performance.now() - statementStartedAt),
          notices: [...noticeBuffer],
        });
      } catch (err) {
        // エラーが出たらそこで止める。以降の文は実行しない
        return {
          ok: false,
          statements: results,
          error: toPgError(err, index, statements.length),
          totalMs: Math.round(performance.now() - startedAt),
          rolledBack,
        };
      }
    }

    return {
      ok: true,
      statements: results,
      totalMs: Math.round(performance.now() - startedAt),
      rolledBack,
    };
  } finally {
    client.off('notice', onNotice);
  }
}

/** 通知を 1 行の文字列にする。psql の表示に合わせて「NOTICE: 本文」の形にする */
function formatNotice(msg: PgNotice): string {
  const severity = msg.severity ?? 'NOTICE';
  const detail = msg.detail !== undefined && msg.detail !== null ? `\nDETAIL: ${msg.detail}` : '';
  return `${severity}: ${msg.message ?? ''}${detail}`;
}

/**
 * 例外を PgError に直す。PostgreSQL のメッセージは学習材料なので加工しない。
 * position は「その文の中の」位置なので、複数文のときはどの文かを statementIndex で示す。
 */
export function toPgError(err: unknown, statementIndex: number, statementCount: number): PgError {
  if (err instanceof pg.DatabaseError) {
    const error: PgError = { message: err.message };
    if (err.code !== undefined) error.code = err.code;
    if (err.detail !== undefined) error.detail = err.detail;
    if (err.hint !== undefined) error.hint = err.hint;
    const position = Number(err.position);
    if (err.position !== undefined && Number.isFinite(position)) error.position = position;
    // 1 文しか無いなら「どの文か」は自明なので付けない
    if (statementCount > 1) error.statementIndex = statementIndex;
    return error;
  }
  const message = err instanceof Error ? err.message : String(err);
  const error: PgError = { message };
  if (statementCount > 1) error.statementIndex = statementIndex;
  return error;
}
