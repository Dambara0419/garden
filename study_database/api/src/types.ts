// ============================================================================
// api と web が共有する型。
//
// docs/CONTRACT.md の「共通の型」がここの唯一の正。
// web は import できない（コンテナが別）ので web/src/types.ts に同じ内容をコピーする。
// 片方だけ直すと必ず食い違うので、変更したら両方直すこと。
//
// Node 固有の型（Buffer など）はブラウザ側で使えないので、ここには書かない。
// ============================================================================

// ---------------------------------------------------------------- SQL の実行

/** SQL を 1 回実行した結果。複数文をセミコロンで区切って投げた場合は statements が複数になる */
export type RunResult = {
  ok: boolean;
  statements: StatementResult[];
  error?: PgError;
  totalMs: number;
  /** 採点や解説クイズの実行など、トランザクションを巻き戻した場合 true */
  rolledBack: boolean;
};

export type StatementResult = {
  sql: string;
  /** SELECT / INSERT / UPDATE / CREATE TABLE など、PostgreSQL が返すコマンドタグ */
  command: string;
  /** 影響行数。SELECT なら返った行数 */
  rowCount: number | null;
  fields: FieldInfo[];
  /** 行は配列の配列。列名が重複してもつぶれないようにするため */
  rows: CellValue[][];
  /** 表示上限（既定 500 行）を超えて切り詰めたか */
  truncated: boolean;
  durationMs: number;
  /** RAISE NOTICE などの通知 */
  notices: string[];
};

export type FieldInfo = {
  name: string;
  /** PostgreSQL の型名。例: "integer", "text", "timestamp with time zone" */
  dataType: string;
};

/** null と文字列だけ。数値も日付も JSON に載せる前に文字列化する（精度と時差の事故を防ぐため） */
export type CellValue = string | null;

export type PgError = {
  message: string;
  code?: string;
  detail?: string;
  hint?: string;
  /** 1 始まりの文字位置。エディタで下線を引くのに使う */
  position?: number;
  /** どの文で起きたか（複数文のとき） */
  statementIndex?: number;
};

// ---------------------------------------------------------------- 教材を読む

/** GET /api/course */
export type Course = {
  title: string;
  parts: {
    id: string;
    title: string;
    description: string;
    lessons: LessonSummary[];
  }[];
  summary: {
    lessonCount: number;
    questionCount: number;
    questionsDone: number;
    quizCount: number;
    quizzesAnswered: number;
    quizzesDue: number; // 今日復習すべきクイズの数
  };
};

export type LessonSummary = {
  id: string; // "03_join"
  title: string;
  summary: string;
  order: number;
  sectionCount: number;
  sectionsRead: number;
  quizCount: number;
  quizzesCorrect: number;
  questionCount: number;
  questionsDone: number;
};

/** GET /api/lessons/:lessonId */
export type Lesson = {
  id: string;
  title: string;
  summary: string;
  partId: string;
  docs: { title: string; url: string }[]; // PostgreSQL 公式ドキュメントへのリンク
  /** 導入文。最初の ## より前の本文 */
  intro: string;
  sections: Section[];
  questions: QuestionSummary[];
  note: string; // app.notes の内容
  prevLessonId: string | null;
  nextLessonId: string | null;
};

export type Section = {
  no: number; // 1 始まり
  heading: string;
  markdown: string; // quiz ブロックを取り除いた本文
  quizzes: QuizForClient[];
  read: boolean;
};

/** クイズは答えを隠した形でクライアントに渡す */
export type QuizForClient = {
  id: string; // "03_join#q2" 章 ID と章内 ID を # でつないだもの
  type: 'choice' | 'multi' | 'predict' | 'sql';
  question: string; // markdown
  choices?: string[]; // choice / multi / predict(選択式のとき)
  /** predict と sql で学習者に見せる SQL。predict では「この結果を予想せよ」の対象 */
  sql?: string;
  /** sql 型でエディタの初期値にする文字列 */
  starter?: string;
  /** 既に答えたことがあるか。答えていれば解説を最初から開いて良い */
  answered: boolean;
  lastCorrect: boolean | null;
  box: number;
};

export type QuestionSummary = {
  id: string; // "03_join/q01"
  title: string;
  type: 'query' | 'mutation';
  difficulty: 1 | 2 | 3;
  status: 'todo' | 'in_progress' | 'done' | 'skipped';
  /** この演習が振り返る節の番号（1 始まり）。null なら章末にだけ並ぶ */
  section: number | null;
};

/** GET /api/questions/:questionId */
export type Question = QuestionSummary & {
  lessonId: string;
  lessonTitle: string;
  markdown: string; // 問題文
  hints: string[]; // 順に開いていく段階的ヒント
  starter: string; // エディタの初期値
  ordered: boolean; // 行の順序まで一致させる必要があるか
  lastSql: string | null; // 前回の提出（あれば復元する）
  attemptCount: number;
  prevQuestionId: string | null;
  nextQuestionId: string | null;
};

/** GET /api/schema  エディタ補完とサイドバー用 */
export type SchemaInfo = {
  schemas: {
    name: string; // public / lab / app
    tables: {
      name: string;
      kind: 'table' | 'view' | 'matview' | 'partitioned';
      comment: string | null;
      rowEstimate: number;
      columns: { name: string; dataType: string; notNull: boolean; isPrimaryKey: boolean }[];
      foreignKeys: { columns: string[]; refTable: string; refColumns: string[] }[];
    }[];
  }[];
};

/** GET /api/health */
export type Health = {
  ok: boolean;
  pgVersion: string;
  lessonCount: number;
  /** 教材を読み込んだ時刻（ISO 8601）。まだ読んでいなければ null */
  contentLoadedAt: string | null;
};

// ---------------------------------------------------------------- 採点

export type GradeResult = {
  passed: boolean;
  type: 'query' | 'mutation';
  run: RunResult; // 学習者の SQL の実行結果（失敗していてもここに入る）
  /** type === 'query' のとき */
  expected?: { fields: FieldInfo[]; rows: CellValue[][]; rowCount: number; truncated: boolean };
  diff?: ResultDiff;
  /** type === 'mutation' のとき */
  checks?: { name: string; pass: boolean; detail: string | null }[];
  /** 日本語の指摘。「列の数が違います（期待 3 / 実際 2）」など。最大 5 件 */
  feedback: string[];
};

export type ResultDiff = {
  columnCountMismatch: boolean;
  /** 期待にあって実際に無い行（最大 20 行） */
  missing: CellValue[][];
  /** 実際にあって期待に無い行（最大 20 行） */
  unexpected: CellValue[][];
  /** 集合としては一致するが並び順だけ違う。ordered: true の問題でのみ true になりうる */
  orderOnly: boolean;
};

/** POST /api/explain */
export type ExplainResult = {
  ok: boolean;
  plan?: unknown; // EXPLAIN FORMAT JSON の中身そのまま
  text?: string; // 同じものを FORMAT TEXT で取ったもの（コピペ用）
  error?: PgError;
};

// ---------------------------------------------------------------- 進捗とクイズ

/**
 * POST /api/quiz/answer
 * answer は type によって形が違う
 *   choice  : number          選んだ選択肢の添字
 *   multi   : number[]        選んだ選択肢の添字の配列
 *   predict : number | string 選択肢の添字、または自由入力
 *   sql     : string          書いた SQL
 */
export type QuizAnswerResult = {
  correct: boolean;
  /** 正解の内容。答えた後で初めて返す */
  answer: number | number[] | string;
  explain: string; // markdown
  /** predict 型のとき、実際に DB で実行した結果を見せる */
  actual?: RunResult;
  /** sql 型のとき */
  grade?: GradeResult;
  box: number;
  dueOn: string; // "2026-09-25"
};

// ---------------------------------------------------------------- 2 つの接続を並べて使う

export type SessionState = {
  id: string;
  label: string;
  pid: number;
  isolationLevel: string;
  /** 'idle' | 'idle in transaction' | 'active' | 'idle in transaction (aborted)' */
  txState: string;
  waitingOn: { pid: number; label: string | null } | null;
  heldLocks: { relation: string; mode: string; granted: boolean }[];
};
