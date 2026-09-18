// ============================================================================
// 学習アプリ API の入口。
//
//   ブラウザ ──/api/*──> ここ（Hono, :3000）──node-postgres──> PostgreSQL 18
//
// やることは 4 つだけ。
//   1. ルーターを /api の下にマウントする
//   2. リクエストを 1 行ずつログに出す
//   3. 例外を捕まえて 500 と JSON にする
//   4. 指定のポートで待ち受ける
// ============================================================================

import { serve } from '@hono/node-server';
import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { closePool, query } from './db.js';
import { getContent, contentLoadedAt } from './content.js';
import { closeAllSessions } from './sessions.js';
import type { Health } from './types.js';

// 実装済みのルーター
import runRouter from './routes/run.js';
import explainRouter from './routes/explain.js';
import schemaRouter from './routes/schema.js';
// これから中身が入るルーター（今は空）
import courseRouter from './routes/course.js';
import lessonsRouter from './routes/lessons.js';
import questionsRouter from './routes/questions.js';
import gradeRouter from './routes/grade.js';
import progressRouter from './routes/progress.js';
import quizRouter from './routes/quiz.js';
import reviewRouter from './routes/review.js';
import notesRouter from './routes/notes.js';
import sessionsRouter from './routes/sessions.js';

const app = new Hono();

// ---------------------------------------------------------------- ログ

/** 「POST /api/run 200 12ms」の形で 1 行ずつ出す */
app.use('*', async (c, next) => {
  const startedAt = performance.now();
  await next();
  const ms = Math.round(performance.now() - startedAt);
  console.log(`${c.req.method} ${c.req.path} ${c.res.status} ${ms}ms`);
});

// ---------------------------------------------------------------- CORS

/**
 * 通常は vite の proxy（:5173 → :3000）を通るので CORS は要らない。
 * 開発中にブラウザや他のツールから :3000 を直接叩けるよう、localhost だけ許しておく。
 */
app.use(
  '/api/*',
  cors({
    origin: (origin) =>
      /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin) ? origin : undefined,
    allowMethods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
    allowHeaders: ['Content-Type'],
  }),
);

// ---------------------------------------------------------------- 生存確認

app.get('/api/health', async (c) => {
  try {
    const rows = await query<{ version: string }>(`SELECT version() AS version`);
    // version() は "PostgreSQL 18.6 (Debian ...) on aarch64-... compiled by ..." と長い。
    // 学習者に見せたいのは前半だけなので " on " より後ろを落とす
    const version = (rows[0]?.version ?? '').split(' on ')[0] ?? '';
    const health: Health = {
      ok: true,
      pgVersion: version,
      lessonCount: (await getContent()).lessons.size,
      contentLoadedAt: contentLoadedAt()?.toISOString() ?? null,
    };
    return c.json(health);
  } catch (err) {
    console.error('[api] DB に繋げません:', err);
    const health: Health = {
      ok: false,
      pgVersion: '',
      lessonCount: 0,
      contentLoadedAt: null,
    };
    return c.json(health, 503);
  }
});

// ---------------------------------------------------------------- ルーター

app.route('/api/run', runRouter);
app.route('/api/explain', explainRouter);
app.route('/api/schema', schemaRouter);
app.route('/api/course', courseRouter);
app.route('/api/lessons', lessonsRouter);
app.route('/api/questions', questionsRouter);
app.route('/api/grade', gradeRouter);
app.route('/api/progress', progressRouter);
app.route('/api/quiz', quizRouter);
app.route('/api/review', reviewRouter);
app.route('/api/notes', notesRouter);
app.route('/api/sessions', sessionsRouter);

// ---------------------------------------------------------------- 後始末

app.notFound((c) => c.json({ ok: false, error: { message: 'そのパスはありません。' } }, 404));

/** どこかで投げられた例外はここに来る。落とさずに 500 と JSON で返す */
app.onError((err, c) => {
  console.error('[api] 処理中に例外:', err);
  return c.json({ ok: false, error: { message: describeError(err) } }, 500);
});

/**
 * 例外を 1 行の説明にする。
 * DB に繋がらないときの AggregateError のように message が空のものがあるので、
 * その場合は種類と code を出して何が起きたか分かるようにする。
 */
function describeError(err: Error): string {
  if (err.message !== '') return err.message;
  const code = 'code' in err ? String((err as { code?: unknown }).code) : '';
  return code === '' ? err.name : `${err.name} (${code})`;
}

// ---------------------------------------------------------------- 起動

const port = Number(process.env.PORT ?? 3000);

const server = serve({ fetch: app.fetch, port }, (info) => {
  console.log(`[api] http://localhost:${info.port}/api/health で待ち受けています`);
});

/** Ctrl-C や docker stop で終わるときは接続を片付けてから終わる */
for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => {
    console.log(`[api] ${signal} を受け取りました。終了します`);
    server.close(() => {
      // 第 10 章で開いた接続を先に閉じてから、プールを閉じる
      void closeAllSessions()
        .catch((err) => console.error('[api] セッションの後始末に失敗しました:', err))
        .finally(() => closePool().finally(() => process.exit(0)));
    });
  });
}
