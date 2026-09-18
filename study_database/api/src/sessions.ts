// ============================================================================
// 第 10 章「2 つの接続」で使う、名前の付いた専用接続。
//
// 学習者は接続を 2 本（「セッション A」「セッション B」）開き、
// 片方で BEGIN したまま、もう片方から同じ行を触って何が起きるかを見る。
// そのためには「同じ接続で続けて SQL を流せる」ことが要る。
//
// プール（db.ts の pool）から借りた接続は、1 回のリクエストが終わると
// プールに返してしまうので、この用途には使えない。
// ここでは pg.Client を直接作って、閉じるまで持ち続ける。
//
// 安全のために必ず入れている設定が 2 つある。
//   lock_timeout      = 10s … ロック待ちで永久に固まらない。
//                             ただし待っている様子を観察できるよう長めにしてある
//   statement_timeout = 30s … 重いクエリで固まらない
// ============================================================================

import pg from 'pg';
import type { Client as PgClient, PoolClient } from 'pg';
import { query } from './db.js';
import { executeSql } from './runner.js';
import type { RunResult, SessionState } from './types.js';

const { Client } = pg;

// ---------------------------------------------------------------- 設定

const CONNECTION_STRING =
  process.env.DATABASE_URL ?? 'postgres://postgres:postgres@localhost:5433/study';

/** ロック待ちの上限。学習者が「待っている」様子を見られるよう長めにする */
const LOCK_TIMEOUT = '10s';

/** 1 文あたりの上限 */
const STATEMENT_TIMEOUT = '30s';

/** これだけ使われなかった接続は自動で閉じる */
const IDLE_LIMIT_MS = 10 * 60 * 1000;

/** 使われていない接続を探す間隔 */
const SWEEP_INTERVAL_MS = 60 * 1000;

/**
 * 指定できる分離レベル。
 * SET SESSION CHARACTERISTICS は値をパラメータで渡せないので文字列を組み立てる。
 * 学習者の入力をそのまま埋め込まないよう、この一覧と突き合わせてから使う。
 */
const ISOLATION_LEVELS = [
  'READ UNCOMMITTED',
  'READ COMMITTED',
  'REPEATABLE READ',
  'SERIALIZABLE',
];

// ---------------------------------------------------------------- 状態

/** 開いている接続 1 本分 */
type Session = {
  id: string;
  label: string;
  client: PgClient;
  /** PostgreSQL 側のプロセス番号。pg_stat_activity や pg_locks を引くときの鍵になる */
  pid: number;
  isolationLevel: string;
  lastUsedAt: number;
  /**
   * この接続で動いている処理。
   * 1 本の接続に同時に 2 つの問い合わせは流せないので、
   * 次のリクエストはこれが終わるのを待ってから始める（接続ごとの直列化）。
   */
  running: Promise<unknown>;
};

const sessions = new Map<string, Session>();

/** 連番。閉じた ID を再利用しないよう増やし続ける */
let nextNumber = 1;

// ---------------------------------------------------------------- 作る

/** 分離レベルの指定を検証する。一覧に無ければ null */
function normalizeIsolationLevel(value: string): string | null {
  const normalized = value.trim().toUpperCase().replace(/\s+/g, ' ');
  return ISOLATION_LEVELS.includes(normalized) ? normalized : null;
}

/** 指定できる分離レベルの一覧。画面の選択肢やエラーメッセージに使う */
export function isolationLevelChoices(): string[] {
  return [...ISOLATION_LEVELS];
}

/**
 * 専用の接続を 1 本作る。
 * 分離レベルの指定があれば、この接続の既定としてそれを設定する
 * （以後この接続で BEGIN したトランザクションはすべてそのレベルになる）。
 */
export async function createSession(
  label: string,
  isolationLevel?: string,
): Promise<SessionState> {
  let level: string | null = null;
  if (isolationLevel !== undefined && isolationLevel.trim() !== '') {
    level = normalizeIsolationLevel(isolationLevel);
    if (level === null) {
      throw new Error(
        `分離レベルの指定が不正です: ${isolationLevel}（使えるのは ${ISOLATION_LEVELS.join(' / ')}）`,
      );
    }
  }

  const client = new Client({ connectionString: CONNECTION_STRING });
  await client.connect();

  try {
    if (level !== null) {
      await client.query(`SET SESSION CHARACTERISTICS AS TRANSACTION ISOLATION LEVEL ${level}`);
    }
    // ロック待ちと長いクエリで固まらないようにする
    await client.query(`SET lock_timeout = '${LOCK_TIMEOUT}'`);
    await client.query(`SET statement_timeout = '${STATEMENT_TIMEOUT}'`);

    const info = await client.query<{ pid: string; isolation: string }>(
      `SELECT pg_backend_pid()::text AS pid,
              current_setting('default_transaction_isolation') AS isolation`,
    );
    const row = info.rows[0];
    if (row === undefined) throw new Error('接続したプロセス番号を取得できませんでした。');

    const session: Session = {
      id: `s${nextNumber++}`,
      label,
      client,
      pid: Number(row.pid),
      isolationLevel: row.isolation,
      lastUsedAt: Date.now(),
      running: Promise.resolve(),
    };

    // 接続が向こう側から切れたときに、拾い手のいない例外でプロセスを落とさない
    client.on('error', (err: Error) => {
      console.error(`[sessions] ${session.id}（${session.label}）の接続でエラー:`, err.message);
      sessions.delete(session.id);
    });

    sessions.set(session.id, session);
    return await readSessionState(session);
  } catch (err) {
    // 途中で失敗したら接続を残さない
    await client.end().catch(() => undefined);
    throw err;
  }
}

// ---------------------------------------------------------------- 実行する

/**
 * runner.ts の executeSql はプールから借りた接続（PoolClient）を受け取る形になっている。
 * 実際に使っているのは query と notice の購読だけで、プールに返す release は呼ばれない。
 * ここでは Client を使うので、呼ばれない release を足して同じ形にする。
 */
function asPoolClient(client: PgClient): PoolClient {
  return Object.assign(client, { release: (): void => undefined });
}

/**
 * 同じ接続に来た処理を順番に実行する。
 * 1 本の接続に同時に 2 つの問い合わせは流せないので、前の処理を待ってから始める。
 */
function runInOrder<T>(session: Session, task: () => Promise<T>): Promise<T> {
  // 前の処理が失敗していても次は動かす（どちらの結果でも task を呼ぶ）
  const result = session.running.then(task, task);
  session.running = result.catch(() => undefined);
  return result;
}

/**
 * その接続で SQL を実行する。autocommit にはしない。
 * BEGIN も COMMIT も学習者が自分で打つ。打たなければトランザクションは開いたまま残る
 * ——それを observe するのがこの章の目的なので、勝手に閉じない。
 */
export async function execInSession(id: string, sql: string): Promise<RunResult | null> {
  const session = sessions.get(id);
  if (session === undefined) return null;

  session.lastUsedAt = Date.now();
  return runInOrder(session, async () => {
    try {
      // statement_timeout は接続を作るときに設定済みなので、ここでは指定しない
      return await executeSql(asPoolClient(session.client), sql, { rolledBack: false });
    } finally {
      // ロック待ちで長くかかった分も「使っていた」ことにする
      session.lastUsedAt = Date.now();
    }
  });
}

// ---------------------------------------------------------------- 様子を見る

/**
 * 接続の今の様子を調べる。
 *
 * 大事なのは「別の接続から見る」こと。
 * ロック待ちで止まっている接続に問い合わせても返事は返ってこないので、
 * pg_stat_activity と pg_locks はプール（db.ts の pool）から引く。
 */
export async function readSessionState(session: Session): Promise<SessionState> {
  const activity = await query<{ state: string | null; blocking: string | null }>(
    `SELECT state,
            -- 自分を待たせている相手のプロセス番号。無ければ空
            array_to_string(pg_blocking_pids(pid), ',') AS blocking
       FROM pg_stat_activity
      WHERE pid = $1`,
    [session.pid],
  );

  const locks = await query<{ relation: string; mode: string; granted: string }>(
    `SELECT CASE l.locktype
              -- テーブルへのロックは名前で見せる
              WHEN 'relation' THEN coalesce(n.nspname || '.' || c.relname, l.relation::text)
              -- 特定の 1 行に対するロック
              WHEN 'tuple' THEN coalesce(n.nspname || '.' || c.relname, l.relation::text) || ' の 1 行'
              -- 行の更新待ちは「相手のトランザクションの終わり」を待つ形になる
              ELSE l.locktype
            END AS relation,
            l.mode,
            l.granted::text AS granted
       FROM pg_locks l
       LEFT JOIN pg_class c ON c.oid = l.relation
       LEFT JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE l.pid = $1
      -- まだ取れていないロック（待っているもの）を先に見せる
      ORDER BY l.granted, 1`,
    [session.pid],
  );

  const row = activity[0];
  const blockingPid = firstPid(row?.blocking ?? null);

  return {
    id: session.id,
    label: session.label,
    pid: session.pid,
    isolationLevel: session.isolationLevel,
    // 接続が消えていれば pg_stat_activity に行が無い
    txState: row?.state ?? 'closed',
    waitingOn:
      blockingPid === null
        ? null
        : { pid: blockingPid, label: labelOfPid(blockingPid) },
    heldLocks: locks.map((lock) => ({
      relation: lock.relation,
      mode: lock.mode,
      granted: lock.granted === 'true',
    })),
  };
}

/** "123,456" の形から最初のプロセス番号を取り出す。空なら null */
function firstPid(text: string | null): number | null {
  if (text === null || text === '') return null;
  const [first] = text.split(',');
  const pid = Number(first);
  return Number.isFinite(pid) ? pid : null;
}

/** そのプロセス番号がここで管理しているセッションなら、そのラベルを返す */
function labelOfPid(pid: number): string | null {
  for (const session of sessions.values()) {
    if (session.pid === pid) return session.label;
  }
  return null;
}

/** ID を指定して様子を見る。無ければ null */
export async function getSessionState(id: string): Promise<SessionState | null> {
  const session = sessions.get(id);
  if (session === undefined) return null;
  session.lastUsedAt = Date.now();
  return readSessionState(session);
}

/** 開いている接続すべての様子。作った順に並ぶ */
export async function listSessionStates(): Promise<SessionState[]> {
  const states: SessionState[] = [];
  for (const session of sessions.values()) {
    states.push(await readSessionState(session));
  }
  return states;
}

// ---------------------------------------------------------------- 閉じる

/**
 * 接続を閉じる。閉じた時点で未コミットのトランザクションは巻き戻る
 * （PostgreSQL は接続が切れたトランザクションを ROLLBACK する）。
 * ロック待ちで止まっている最中でも閉じられるよう、実行中の処理は待たない。
 */
export async function closeSession(id: string): Promise<boolean> {
  const session = sessions.get(id);
  if (session === undefined) return false;
  sessions.delete(id);
  await session.client.end().catch((err: unknown) => {
    console.error(`[sessions] ${id} を閉じるときにエラー:`, err);
  });
  return true;
}

/** 10 分使われていない接続を閉じる。閉じた数を返す */
export async function closeIdleSessions(now: number = Date.now()): Promise<number> {
  const expired = [...sessions.values()].filter(
    (session) => now - session.lastUsedAt > IDLE_LIMIT_MS,
  );
  for (const session of expired) {
    console.log(`[sessions] ${session.id}（${session.label}）を 10 分未使用のため閉じます`);
    await closeSession(session.id);
  }
  return expired.length;
}

/** すべて閉じる。サーバを終えるときに呼ぶ */
export async function closeAllSessions(): Promise<void> {
  const ids = [...sessions.keys()];
  for (const id of ids) await closeSession(id);
}

// ---------------------------------------------------------------- 後片付け

// 使われなくなった接続を定期的に閉じる。
// unref を付けてあるので、このタイマーがあるせいでプロセスが終わらない、ということはない。
const sweeper = setInterval(() => {
  void closeIdleSessions();
}, SWEEP_INTERVAL_MS);
sweeper.unref();

// サーバを終えるときに開いている接続を全部閉じる。
// index.ts は接続プールだけを閉じるので、こちらはこのファイルで面倒を見る。
for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => {
    void closeAllSessions();
  });
}
