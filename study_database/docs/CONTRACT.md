# 内部仕様（api と web が守る約束ごと）

この文書は api と web が食い違わないための取り決め。学習者向けの説明ではない。
学習者向けの説明は README.md にある。

## 全体像

```
ブラウザ ──/api/*──> api (Hono, :3000) ──node-postgres──> db (PostgreSQL 18, :5432)
   :5173                                                    ├── public : Pagila（練習の題材）
   vite dev server が                                        ├── lab    : 学習者が自由に作る
   /api を api にプロキシ                                     └── app    : 学習の進捗
```

- 学習者はひとりだけ。認証もユーザー ID も持たない。
- 教材は `content/` にあるファイルが唯一の正。api は起動時と変更検知時に読み直す。
- api は PostgreSQL のエラーを握りつぶさない。エラーメッセージは学習材料なのでそのまま返す。

## 共通の型

TypeScript の型として `api/src/types.ts` に定義し、web はそれを `web/src/types.ts` に
同じ内容でコピーして持つ（コンテナが別なので import はできない）。
変更したら両方直す。

```ts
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
```

### 値の文字列化ルール

api は行の値を必ず `string | null` にしてから返す。理由は 3 つある。
1. `bigint` や `numeric` を JSON の number にすると精度が落ちる
2. 日付を Date にするとブラウザのタイムゾーンでずれる
3. 模範解答との比較を文字列一致でやるので、比較前に正規化しておきたい

node-postgres の型パーサを次のように設定してこれを実現する。

```ts
// api/src/db.ts
import pg from 'pg';
// すべての型を文字列のまま受け取る
const builtins = pg.types.builtins;
for (const oid of Object.values(builtins)) {
  pg.types.setTypeParser(oid as number, (v) => v);
}
// 配列や JSON も文字列のまま（PostgreSQL のテキスト表現をそのまま見せる方が教材として正しい）
```

`rowMode: 'array'` を使って行を配列で受け取る。

## API

すべて `/api` 配下。リクエスト・レスポンスともに JSON。

### 教材を読む

| メソッド | パス | 返すもの |
|---|---|---|
| GET | `/api/health` | `{ok, pgVersion, lessonCount, contentLoadedAt}` |
| GET | `/api/course` | コース全体の目次 + 進捗サマリ |
| GET | `/api/lessons/:lessonId` | 章の解説（節に分割済み）とクイズ、章末演習の一覧 |
| GET | `/api/questions/:questionId` | 演習 1 問 |
| GET | `/api/schema` | エディタの補完とサイドバー用のテーブル一覧 |

```ts
// GET /api/course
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
    quizzesDue: number;      // 今日復習すべきクイズの数
  };
};

export type LessonSummary = {
  id: string;            // "03_join"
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

// GET /api/lessons/:lessonId
export type Lesson = {
  id: string;
  title: string;
  summary: string;
  partId: string;
  docs: { title: string; url: string }[];   // PostgreSQL 公式ドキュメントへのリンク
  /** 導入文。最初の ## より前の本文 */
  intro: string;
  sections: Section[];
  questions: QuestionSummary[];
  note: string;          // app.notes の内容
  prevLessonId: string | null;
  nextLessonId: string | null;
};

export type Section = {
  no: number;            // 1 始まり
  heading: string;
  markdown: string;      // quiz ブロックを取り除いた本文
  quizzes: QuizForClient[];
  read: boolean;
};

/** クイズは答えを隠した形でクライアントに渡す */
export type QuizForClient = {
  id: string;            // "03_join#q2" 章 ID と章内 ID を # でつないだもの
  type: 'choice' | 'multi' | 'predict' | 'sql';
  question: string;      // markdown
  choices?: string[];    // choice / multi / predict(選択式のとき)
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
  id: string;            // "03_join/q01"
  title: string;
  type: 'query' | 'mutation';
  difficulty: 1 | 2 | 3;
  status: 'todo' | 'in_progress' | 'done' | 'skipped';
};

// GET /api/questions/:questionId
export type Question = QuestionSummary & {
  lessonId: string;
  lessonTitle: string;
  markdown: string;      // 問題文
  hints: string[];       // 順に開いていく段階的ヒント
  starter: string;       // エディタの初期値
  ordered: boolean;      // 行の順序まで一致させる必要があるか
  lastSql: string | null;// 前回の提出（あれば復元する）
  attemptCount: number;
  prevQuestionId: string | null;
  nextQuestionId: string | null;
};

// GET /api/schema  エディタ補完とサイドバー用
export type SchemaInfo = {
  schemas: {
    name: string;        // public / lab / app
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
```

### SQL を実行する・採点する

| メソッド | パス | 本文 | 返すもの |
|---|---|---|---|
| POST | `/api/run` | `{sql, questionId?}` | `RunResult` |
| POST | `/api/grade` | `{questionId, sql}` | `GradeResult` |
| POST | `/api/explain` | `{sql, analyze?}` | `ExplainResult` |

`/api/run` の動き。
- `questionId` があるとき（演習ページの「実行」）は **トランザクション内で実行して必ず ROLLBACK する**。
  演習で `UPDATE` を書いても題材データが壊れないようにするため。`rolledBack: true` を返す。
  `setup.sql` があれば学習者の SQL の前に同じトランザクションで流す。
- `questionId` がないとき（Playground）は autocommit。学習者が本当に変更を残せる場所にする。
- どちらも `SET LOCAL statement_timeout = '5s'` を効かせる。Playground は `SET statement_timeout` を使う。

```ts
export type GradeResult = {
  passed: boolean;
  type: 'query' | 'mutation';
  run: RunResult;                 // 学習者の SQL の実行結果（失敗していてもここに入る）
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
```

採点の手順（`api/src/grader.ts`）。全体を 1 つのトランザクションで行い、最後に必ず ROLLBACK する。

```
BEGIN
  SET LOCAL statement_timeout = '5s'
  setup.sql があれば実行
  SAVEPOINT s
  -- query 型
    模範解答を実行して expected を得る
    ROLLBACK TO s                       -- 模範解答の副作用を消す
    学習者の SQL を実行して actual を得る
    最後の SELECT 文どうしを比較する
  -- mutation 型
    学習者の SQL を実行
    check.sql を実行して (name, pass, detail) の行を得る
ROLLBACK
```

比較のしかた。
- 比較対象は **最後に結果集合を返した文**。`command === 'SELECT'` または RETURNING 付きの文。
- 列名は比較しない（別名の付け方は自由にする）。列数と値だけを見る。
- `ordered: false`（既定）なら両側の行を文字列化してソートしてから比較する。
- `ordered: true` なら並びも含めて比較し、集合として一致するときだけ `orderOnly: true` を立てる。
- 数値は `numeric` の表記ゆれを吸収する。`12.00` と `12` は同じとみなす
  （両方とも `Number()` にかけて有限なら数値として比較する）。
- 前後の空白は落とす。大文字小文字は区別する。

`/api/explain` は `EXPLAIN (ANALYZE, BUFFERS, VERBOSE, FORMAT JSON)` を実行する。
`analyze: false` のときは `ANALYZE` と `BUFFERS` を外す。ANALYZE 付きは実際に実行されるので
トランザクション内で実行して ROLLBACK する。

```ts
export type ExplainResult = {
  ok: boolean;
  plan?: unknown;      // EXPLAIN FORMAT JSON の中身そのまま
  text?: string;       // 同じものを FORMAT TEXT で取ったもの（コピペ用）
  error?: PgError;
};
```

### 進捗とクイズ

| メソッド | パス | 本文 | 動き |
|---|---|---|---|
| GET | `/api/progress` | | 全体の進捗 |
| POST | `/api/progress/question` | `{questionId, status}` | 手動で done / skipped を付ける |
| POST | `/api/progress/section` | `{lessonId, sectionNo}` | 節を既読にする |
| POST | `/api/quiz/answer` | `{quizId, answer}` | 採点して答えと解説を返す |
| GET | `/api/review` | | 今日復習すべきクイズ |
| PUT | `/api/notes/:lessonId` | `{body}` | 章のメモを保存 |

```ts
// POST /api/quiz/answer
// answer は type によって形が違う
//   choice  : number         選んだ選択肢の添字
//   multi   : number[]       選んだ選択肢の添字の配列
//   predict : number | string 選択肢の添字、または自由入力
//   sql     : string         書いた SQL
export type QuizAnswerResult = {
  correct: boolean;
  /** 正解の内容。答えた後で初めて返す */
  answer: number | number[] | string;
  explain: string;             // markdown
  /** predict 型のとき、実際に DB で実行した結果を見せる */
  actual?: RunResult;
  /** sql 型のとき */
  grade?: GradeResult;
  box: number;
  dueOn: string;               // "2026-09-25"
};
```

復習間隔（Leitner）。正解したら箱を 1 つ上げ、間違えたら箱 0 に戻す。
箱ごとの次回までの日数は `[1, 1, 3, 7, 14, 30]`。

### 2 つの接続を並べて使う（第 10 章）

| メソッド | パス | 動き |
|---|---|---|
| GET | `/api/sessions` | 今開いているセッションの一覧 |
| POST | `/api/sessions` | `{label, isolationLevel?}` で専用接続を 1 本確保する |
| POST | `/api/sessions/:id/exec` | `{sql}` をその接続で実行する（autocommit しない） |
| GET | `/api/sessions/:id/state` | トランザクション状態、保持しているロック、待ちの有無 |
| DELETE | `/api/sessions/:id` | 接続を解放する（未コミットは巻き戻る） |

- 接続は Pool から取り出したまま保持する。`pg` の `Client` を直接作る。
- 10 分アイドルで自動解放する。
- `SET lock_timeout = '10s'` を既定で入れる。ロック待ちで固まったままにならないようにする。
- `/state` は `pg_stat_activity` と `pg_locks` を **別の接続から** 見る。

```ts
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
```

## 教材ファイルの形式

`content/` 以下は api が読む。教材を足すときはここを増やすだけでよい。

### content/course.yaml

```yaml
title: PostgreSQL 実践コース
parts:
  - id: part1
    title: リレーショナルモデルと問い合わせ
    description: データベースに何がどう入っていて、どう取り出すか
    lessons:
      - 00_intro
      - 01_relational_model
```

### content/lessons/<lessonId>/lesson.md

frontmatter と本文。`##` の見出しごとに節に分かれる。最初の `##` より前は導入文。

```markdown
---
title: 表を結合する
summary: 複数の表にまたがる質問に答える
docs:
  - title: 7.2. Table Expressions
    url: https://www.postgresql.org/docs/18/queries-table-expressions.html
---

ここは導入文。

## 内部結合

本文...

```quiz
id: inner-join-rowcount
type: choice
question: |
  `a` が 3 行、`b` が 5 行あり、結合条件に一致する組が 2 組のとき
  `a JOIN b ON ...` は何行返すか。
choices: ["2 行", "3 行", "8 行", "15 行"]
answer: 0
explain: |
  内部結合は条件に一致した組だけを返す。
```

## 外部結合

本文...
```

`quiz` ブロックの中身は YAML。共通のキー。

| キー | 必須 | 意味 |
|---|---|---|
| `id` | ○ | 章の中で一意。`lessonId#id` が全体の ID になる |
| `type` | ○ | `choice` / `multi` / `predict` / `sql` |
| `question` | ○ | 設問（markdown） |
| `explain` | ○ | 答えを見せた後に出す解説（markdown） |

type ごとの追加キー。

```yaml
# choice: 択一
type: choice
choices: ["...", "..."]
answer: 0              # 正解の添字

# multi: 複数選択
type: multi
choices: ["...", "..."]
answer: [0, 2]         # 正解の添字の集合

# predict: SQL の結果を予想してから実際に実行して確かめる
type: predict
sql: SELECT count(*) FROM film WHERE rating = 'PG-13';
choices: ["223", "195", "0"]   # 省略すると自由入力になる
answer: 0                      # choices があれば添字、なければ期待文字列
# 答えた後、api が sql を実行して実際の結果を見せる

# sql: 短い SQL を書かせる
type: sql
starter: "SELECT\nFROM film;"
solution: SELECT count(*) FROM film;
ordered: false
```

### content/lessons/<lessonId>/questions/qNN.md

```markdown
---
title: 店舗ごとの売上
type: query          # query | mutation
difficulty: 2        # 1..3
section: 4           # この演習が振り返る節の番号（lesson.md の ## の何番目か。1 始まり）
ordered: true        # 行の順序も採点対象にするか（既定 false）
hints:
  - payment と staff をつなぐと店舗が分かる。
  - 合計は sum(amount)。
starter: |
  SELECT
  FROM payment;
---

各店舗の売上合計を、多い順に出してください。
```

同じディレクトリに置く付随ファイル。

| ファイル | いつ必要か | 中身 |
|---|---|---|
| `qNN.solution.sql` | `type: query` のとき必須 | 模範解答。最後の SELECT の結果が期待値になる |
| `qNN.setup.sql` | 任意 | 採点前に同じトランザクションで流す。演習用の小さな表を作るときなど |
| `qNN.check.sql` | `type: mutation` のとき必須 | `(name text, pass boolean, detail text)` を返す SELECT |

`check.sql` の例。

```sql
SELECT 'テーブルが存在する' AS name,
       to_regclass('lab.orders') IS NOT NULL AS pass,
       NULL::text AS detail
UNION ALL
SELECT '主キーがある',
       EXISTS (SELECT 1 FROM pg_constraint
               WHERE conrelid = 'lab.orders'::regclass AND contype = 'p'),
       NULL;
```

### 演習と節の結び付け

演習には `section` を必ず書く。その演習が「どの節で学んだことを使うか」を指す番号で、
`lesson.md` の `##` の並び順に対応する（1 始まり）。

学習アプリはこの番号を見て、**その節を読み終えた直後にその演習への入口を出す**。
章末にもまとめて並ぶ。`section` を書かないと章末にしか出ないので、原則として必ず書く。

**節は 1 つ残らず、最低 1 問の演習を持つこと。** 読んだ直後に手を動かせない節があると、
そこだけ知識が定着しない。

### ID の付け方

| もの | 形 | 例 |
|---|---|---|
| 章 | ディレクトリ名 | `03_join` |
| 節 | 章の中の通し番号（1 始まり） | `3` |
| クイズ | `章ID#クイズのid` | `03_join#inner-join-rowcount` |
| 演習 | `章ID/ファイル名（拡張子なし）` | `03_join/q01` |

## 検証コマンド

`npm run verify`（`make verify`）は次を確認する。教材を書いたら必ず通す。

1. `course.yaml` に並んだ章のディレクトリが全部あり、逆に余分なディレクトリが無い
2. 各 `lesson.md` の frontmatter が揃っていて、`##` が 1 つ以上ある
3. クイズの `id` が章の中で重複していない
4. `choice` / `multi` の `answer` が `choices` の範囲に収まっている
5. `predict` の `sql` が実際に流れ、`answer` が実際の結果と一致する
6. `sql` 型クイズの `solution` が流れる
7. 各演習の `solution.sql` を採点器にかけると `passed: true` になる
8. `type: query` の模範解答が 0 行を返していないか（0 行は問題の設計ミスであることが多い）ので警告する
9. `type: mutation` の `check.sql` が、学習者が何もしない状態では `pass: false` を返すこと
   （何もしなくても通る採点は壊れている）

失敗したら 0 以外で終了し、どの章のどの問題かを出す。
