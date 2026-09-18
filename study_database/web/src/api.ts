/// <reference types="vite/client" />

// api への呼び出しをまとめた場所。
// 画面側が try/catch を書かなくて済むよう、失敗しても例外を投げずに
// 必ず ApiResult（成功なら {ok:true, data}、失敗なら {ok:false, error}）を返す。

import type {
  Course,
  ExplainResult,
  GradeResult,
  Health,
  Lesson,
  OkResult,
  PgError,
  Progress,
  Question,
  QuestionStatus,
  QuizAnswer,
  QuizAnswerResult,
  ReviewQueue,
  RunResult,
  SchemaInfo,
  SessionState,
} from './types';

// ---------------------------------------------------------------- 返り値の形

/** 呼び出し側は ok を見るだけで分岐できる */
export type ApiResult<T> = { ok: true; data: T } | { ok: false; error: ApiError };

export type ApiError = {
  /** 画面にそのまま出してよい日本語のメッセージ */
  message: string;
  /** HTTP のステータス。ネットワークに届かなかったときは null */
  status: number | null;
  /** api が PostgreSQL のエラーを返してきた場合はその中身 */
  pgError?: PgError;
};

/** API の基準 URL。VITE_API_BASE があればそれ、無ければ /api */
const envBase: unknown = import.meta.env.VITE_API_BASE;
export const API_BASE: string =
  typeof envBase === 'string' && envBase.length > 0 ? envBase : '/api';

// ---------------------------------------------------------------- 内部の共通処理

/** エラー応答の本文から、学習者に見せる文言と PgError を取り出す */
function readErrorBody(body: unknown, status: number): ApiError {
  if (typeof body === 'object' && body !== null) {
    const record = body as Record<string, unknown>;
    // {error: PgError} の形
    const error = record['error'];
    if (typeof error === 'object' && error !== null) {
      const pgError = error as PgError;
      if (typeof pgError.message === 'string') {
        return { message: pgError.message, status, pgError };
      }
    }
    // {error: "..."} や {message: "..."} の形
    if (typeof error === 'string' && error.length > 0) {
      return { message: error, status };
    }
    const message = record['message'];
    if (typeof message === 'string' && message.length > 0) {
      return { message, status };
    }
  }
  return { message: `API がエラーを返しました（HTTP ${status}）`, status };
}

/** fetch を 1 回行い、結果を ApiResult に詰め替える。ここでしか例外を握らない */
async function request<T>(
  path: string,
  init?: { method?: string; body?: unknown },
): Promise<ApiResult<T>> {
  const method = init?.method ?? 'GET';
  let response: Response;
  try {
    response = await fetch(`${API_BASE}${path}`, {
      method,
      headers: init?.body === undefined ? undefined : { 'Content-Type': 'application/json' },
      body: init?.body === undefined ? undefined : JSON.stringify(init.body),
    });
  } catch {
    // api が起動していない、ネットワークが切れている、など
    return {
      ok: false,
      error: { message: 'API に接続できませんでした。api が起動しているか確認してください。', status: null },
    };
  }

  // 本文が空（204 など）の場合も落ちないようにテキストで受けてから JSON にする
  const text = await response.text();
  let body: unknown = null;
  if (text.length > 0) {
    try {
      body = JSON.parse(text);
    } catch {
      if (!response.ok) {
        return {
          ok: false,
          error: { message: `API がエラーを返しました（HTTP ${response.status}）`, status: response.status },
        };
      }
      return {
        ok: false,
        error: { message: 'API の応答が JSON ではありませんでした。', status: response.status },
      };
    }
  }

  if (!response.ok) {
    return { ok: false, error: readErrorBody(body, response.status) };
  }
  return { ok: true, data: body as T };
}

// ---------------------------------------------------------------- 教材を読む

/** GET /api/health  api と db が生きているかの確認 */
export function getHealth(): Promise<ApiResult<Health>> {
  return request<Health>('/health');
}

/** GET /api/course  コース全体の目次と進捗サマリ */
export function getCourse(): Promise<ApiResult<Course>> {
  return request<Course>('/course');
}

/** GET /api/lessons/:lessonId  章の解説・クイズ・章末演習 */
export function getLesson(lessonId: string): Promise<ApiResult<Lesson>> {
  return request<Lesson>(`/lessons/${encodeURIComponent(lessonId)}`);
}

/** GET /api/questions/:questionId  演習 1 問。ID は "03_join/q01" の形 */
export function getQuestion(questionId: string): Promise<ApiResult<Question>> {
  return request<Question>(`/questions/${encodeQuestionId(questionId)}`);
}

/** GET /api/schema  エディタの補完とサイドバー用のテーブル一覧 */
export function getSchema(): Promise<ApiResult<SchemaInfo>> {
  return request<SchemaInfo>('/schema');
}

// ---------------------------------------------------------------- SQL を実行する・採点する

/**
 * POST /api/run  SQL を実行する。
 * questionId を渡すと演習用の実行になり、api 側で必ず ROLLBACK される。
 * 渡さないと Playground の実行になり、変更がそのまま残る。
 */
export function runSql(sql: string, questionId?: string): Promise<ApiResult<RunResult>> {
  return request<RunResult>('/run', {
    method: 'POST',
    body: questionId === undefined ? { sql } : { sql, questionId },
  });
}

/** POST /api/grade  演習を採点する */
export function gradeQuestion(questionId: string, sql: string): Promise<ApiResult<GradeResult>> {
  return request<GradeResult>('/grade', { method: 'POST', body: { questionId, sql } });
}

/** POST /api/explain  実行計画を取る。analyze を付けると実際に実行される（api 側で巻き戻る） */
export function explainSql(sql: string, analyze = false): Promise<ApiResult<ExplainResult>> {
  return request<ExplainResult>('/explain', { method: 'POST', body: { sql, analyze } });
}

// ---------------------------------------------------------------- 進捗とクイズ

/** GET /api/progress  全体の進捗 */
export function getProgress(): Promise<ApiResult<Progress>> {
  return request<Progress>('/progress');
}

/** POST /api/progress/question  演習に done / skipped を手で付ける */
export function setQuestionStatus(
  questionId: string,
  status: QuestionStatus,
): Promise<ApiResult<OkResult>> {
  return request<OkResult>('/progress/question', {
    method: 'POST',
    body: { questionId, status },
  });
}

/** POST /api/progress/section  節を既読にする */
export function markSectionRead(lessonId: string, sectionNo: number): Promise<ApiResult<OkResult>> {
  return request<OkResult>('/progress/section', {
    method: 'POST',
    body: { lessonId, sectionNo },
  });
}

/** POST /api/quiz/answer  クイズに答える。採点結果と解説が返る */
export function answerQuiz(quizId: string, answer: QuizAnswer): Promise<ApiResult<QuizAnswerResult>> {
  return request<QuizAnswerResult>('/quiz/answer', {
    method: 'POST',
    body: { quizId, answer },
  });
}

/** GET /api/review  今日復習すべきクイズ */
export function getReview(): Promise<ApiResult<ReviewQueue>> {
  return request<ReviewQueue>('/review');
}

/** PUT /api/notes/:lessonId  章のメモを保存する */
export function saveNote(lessonId: string, body: string): Promise<ApiResult<OkResult>> {
  return request<OkResult>(`/notes/${encodeURIComponent(lessonId)}`, {
    method: 'PUT',
    body: { body },
  });
}

// ---------------------------------------------------------------- 2 つの接続（第 10 章）

/** GET /api/sessions  今開いている接続の一覧 */
export function listSessions(): Promise<ApiResult<SessionState[]>> {
  return request<SessionState[]>('/sessions');
}

/** POST /api/sessions  専用の接続を 1 本確保する */
export function createSession(
  label: string,
  isolationLevel?: string,
): Promise<ApiResult<SessionState>> {
  return request<SessionState>('/sessions', {
    method: 'POST',
    body: isolationLevel === undefined ? { label } : { label, isolationLevel },
  });
}

/** POST /api/sessions/:id/exec  その接続で SQL を実行する（autocommit しない） */
export function execInSession(sessionId: string, sql: string): Promise<ApiResult<RunResult>> {
  return request<RunResult>(`/sessions/${encodeURIComponent(sessionId)}/exec`, {
    method: 'POST',
    body: { sql },
  });
}

/** GET /api/sessions/:id/state  トランザクション状態・ロック・待ちの有無 */
export function getSessionState(sessionId: string): Promise<ApiResult<SessionState>> {
  return request<SessionState>(`/sessions/${encodeURIComponent(sessionId)}/state`);
}

/** DELETE /api/sessions/:id  接続を解放する（未コミットは巻き戻る） */
export function deleteSession(sessionId: string): Promise<ApiResult<OkResult>> {
  return request<OkResult>(`/sessions/${encodeURIComponent(sessionId)}`, { method: 'DELETE' });
}

// ---------------------------------------------------------------- 小道具

/**
 * 演習 ID は "03_join/q01" のようにスラッシュを含む。
 * そのまま encodeURIComponent すると %2F になって api 側のルートに合わなくなるので、
 * スラッシュは区切りとして残し、それ以外だけをエスケープする。
 */
function encodeQuestionId(questionId: string): string {
  return questionId.split('/').map(encodeURIComponent).join('/');
}
