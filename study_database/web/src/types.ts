// api と web が共有する型。docs/CONTRACT.md が唯一の正で、この内容は
// api/src/types.ts と同じものを持つ（コンテナが別なので import できない）。
// CONTRACT.md を変えたら api/src/types.ts とこのファイルの両方を直すこと。

// ---------------------------------------------------------------- SQL の実行結果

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

// ---------------------------------------------------------------- 教材

/** GET /api/course */
export type Course = {
  title: string;
  parts: CoursePart[];
  summary: CourseSummary;
};

export type CoursePart = {
  id: string;
  title: string;
  description: string;
  lessons: LessonSummary[];
};

export type CourseSummary = {
  lessonCount: number;
  questionCount: number;
  questionsDone: number;
  quizCount: number;
  quizzesAnswered: number;
  /** 今日復習すべきクイズの数 */
  quizzesDue: number;
};

export type LessonSummary = {
  /** "03_join" */
  id: string;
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
  /** PostgreSQL 公式ドキュメントへのリンク */
  docs: { title: string; url: string }[];
  /** 導入文。最初の ## より前の本文 */
  intro: string;
  sections: Section[];
  questions: QuestionSummary[];
  /** app.notes の内容 */
  note: string;
  prevLessonId: string | null;
  nextLessonId: string | null;
};

export type Section = {
  /** 1 始まり */
  no: number;
  heading: string;
  /** quiz ブロックを取り除いた本文 */
  markdown: string;
  quizzes: QuizForClient[];
  read: boolean;
};

/** クイズは答えを隠した形でクライアントに渡す */
export type QuizForClient = {
  /** "03_join#q2" 章 ID と章内 ID を # でつないだもの */
  id: string;
  type: QuizType;
  /** markdown */
  question: string;
  /** choice / multi / predict（選択式のとき） */
  choices?: string[];
  /** predict と sql で学習者に見せる SQL。predict では「この結果を予想せよ」の対象 */
  sql?: string;
  /** sql 型でエディタの初期値にする文字列 */
  starter?: string;
  /** 既に答えたことがあるか。答えていれば解説を最初から開いて良い */
  answered: boolean;
  lastCorrect: boolean | null;
  box: number;
};

export type QuizType = 'choice' | 'multi' | 'predict' | 'sql';

export type QuestionSummary = {
  /** "03_join/q01" */
  id: string;
  title: string;
  type: QuestionType;
  difficulty: 1 | 2 | 3;
  status: QuestionStatus;
  /** この演習が振り返る節の番号（1 始まり）。null なら章末にだけ並ぶ */
  section: number | null;
};

export type QuestionType = 'query' | 'mutation';

export type QuestionStatus = 'todo' | 'in_progress' | 'done' | 'skipped';

/** GET /api/questions/:questionId */
export type Question = QuestionSummary & {
  lessonId: string;
  lessonTitle: string;
  /** 問題文 */
  markdown: string;
  /** 順に開いていく段階的ヒント */
  hints: string[];
  /** エディタの初期値 */
  starter: string;
  /** 行の順序まで一致させる必要があるか */
  ordered: boolean;
  /** 前回の提出（あれば復元する） */
  lastSql: string | null;
  attemptCount: number;
  prevQuestionId: string | null;
  nextQuestionId: string | null;
};

// ---------------------------------------------------------------- スキーマ

/** GET /api/schema  エディタ補完とサイドバー用 */
export type SchemaInfo = {
  schemas: SchemaEntry[];
};

export type SchemaEntry = {
  /** public / lab / app */
  name: string;
  tables: TableInfo[];
};

export type TableInfo = {
  name: string;
  kind: 'table' | 'view' | 'matview' | 'partitioned';
  comment: string | null;
  rowEstimate: number;
  columns: ColumnInfo[];
  foreignKeys: ForeignKeyInfo[];
};

export type ColumnInfo = {
  name: string;
  dataType: string;
  notNull: boolean;
  isPrimaryKey: boolean;
};

export type ForeignKeyInfo = {
  columns: string[];
  refTable: string;
  refColumns: string[];
};

// ---------------------------------------------------------------- 採点と実行計画

export type GradeResult = {
  passed: boolean;
  type: QuestionType;
  /** 学習者の SQL の実行結果（失敗していてもここに入る） */
  run: RunResult;
  /** type === 'query' のとき */
  expected?: {
    fields: FieldInfo[];
    rows: CellValue[][];
    rowCount: number;
    truncated: boolean;
  };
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

export type ExplainResult = {
  ok: boolean;
  /** EXPLAIN FORMAT JSON の中身そのまま */
  plan?: unknown;
  /** 同じものを FORMAT TEXT で取ったもの（コピペ用） */
  text?: string;
  error?: PgError;
};

// ---------------------------------------------------------------- クイズの解答

/**
 * POST /api/quiz/answer の answer は type によって形が違う。
 *   choice  : number          選んだ選択肢の添字
 *   multi   : number[]        選んだ選択肢の添字の配列
 *   predict : number | string 選択肢の添字、または自由入力
 *   sql     : string          書いた SQL
 */
export type QuizAnswer = number | number[] | string;

export type QuizAnswerResult = {
  correct: boolean;
  /** 正解の内容。答えた後で初めて返す */
  answer: QuizAnswer;
  /** markdown */
  explain: string;
  /** predict 型のとき、実際に DB で実行した結果を見せる */
  actual?: RunResult;
  /** sql 型のとき */
  grade?: GradeResult;
  box: number;
  /** "2026-09-25" */
  dueOn: string;
};

// ---------------------------------------------------------------- 2 つの接続（第 10 章）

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

// ---------------------------------------------------------------- 以下は CONTRACT.md に
// 型の明記が無いエンドポイントの返り値。api 側と形が食い違うと画面が壊れるので、
// CONTRACT.md に型が追記されたらそちらに合わせること。

/** GET /api/health */
export type Health = {
  ok: boolean;
  pgVersion: string;
  lessonCount: number;
  /** 教材を読み込んだ時刻（ISO 8601） */
  contentLoadedAt: string;
};

/** GET /api/progress */
export type Progress = {
  summary: CourseSummary;
  lessons: LessonSummary[];
};

/** GET /api/review  今日復習すべきクイズ */
export type ReviewQueue = {
  items: ReviewItem[];
};

export type ReviewItem = {
  quiz: QuizForClient;
  lessonId: string;
  lessonTitle: string;
  /** その章の何節にあるクイズか。分からないときは null */
  sectionNo: number | null;
  /** "2026-09-25" */
  dueOn: string;
};

/** 保存系エンドポイント（進捗の更新、メモの保存、接続の解放）の返り値 */
export type OkResult = {
  ok: boolean;
};
