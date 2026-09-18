# 続きからやること

## いまどこまでできているか

学習環境は完成して動いている。教材は 15 章のうち **7 章（第 0 章〜第 6 章）が完成**。

| | 状態 |
|---|---|
| Docker 環境（db / api / web） | 完成。`make up` で起動する |
| 学習アプリの全画面 | 完成。ホーム・解説・演習・復習・Playground・2 つの接続 |
| 質問モード（`make tutor`） | 完成。許可リスト方式で保護し、起動時に自己診断する |
| Part 1（第 0〜6 章） | 完成。演習は節ごとに結び付け済み。`make verify` で全問通る |
| Part 2（第 7〜10 章） | **未着手** |
| Part 3（第 11〜14 章） | **未着手** |

第 7 章以降は `content/course.yaml` に名前だけ並んでいる。ホーム画面には
「この部にはまだ章がありません」と出る。`make verify` は未作成の 8 章を失敗として数えるので、
いまは終了コードが 1 になる。第 0〜6 章だけ見たいときは
`make verify-lesson L=03_join` のように章を指定する。

## 残りの 8 章を書く

書き方の基準は `docs/AUTHORING.md`、ファイル形式は `docs/CONTRACT.md`、
題材データの実態は `docs/DATA.md` にある。手本は `content/lessons/00_intro/`。

**演習は章末の課題ではなく、節ごとの振り返りとして作る。**
frontmatter に `section:` でその演習が振り返る節の番号（`##` の何番目か）を書くと、
学習アプリはその節を読み終えた直後に演習への入口を出す。
節は 1 つ残らず最低 1 問の演習を持つこと。詳しくは `docs/AUTHORING.md` の「演習の設計」。

各章に必要なもの。

```
content/lessons/<章ID>/
├── lesson.md                  # 節 5〜8 個、節ごとにクイズ 1〜2 問
└── questions/
    ├── qNN.md                 # 問題文（frontmatter に type / difficulty / section / hints / starter）
    ├── qNN.solution.sql       # 模範解答（type: query のとき必須）
    ├── qNN.setup.sql          # 任意。採点前に同じトランザクションで流す
    └── qNN.check.sql          # type: mutation のとき必須
```

書いたら必ず `make verify-lesson L=<章ID>` を通す。

### 各章に入れる内容

書き出す前に、前の章の `lesson.md` を読んで「どこまで説明済みか」を確認すること。

- **07_dml_transaction** データを変える・トランザクション
  INSERT / UPDATE / DELETE、RETURNING、UPDATE ... FROM、ON CONFLICT（UPSERT）、MERGE、
  BEGIN / COMMIT / ROLLBACK / SAVEPOINT、エラー後のトランザクションが拒否されること、
  DDL もトランザクションに入ること、ACID。
  演習画面の SQL が巻き戻る仕組みそのものを説明する章なので、そこは丁寧に。

- **08_schema_design** スキーマ設計と正規化
  更新時・挿入時・削除時の異常、関数従属性、1NF〜3NF と BCNF、非正規化の判断、
  制約の設計、ON DELETE の選び方、自然キーと代理キー、IDENTITY と SERIAL、
  mermaid の erDiagram（このアプリは mermaid を描画できる）。
  payment に外部キーが無いことを題材にできる。

- **09_datatypes** データ型と PostgreSQL 固有機能
  numeric と浮動小数点、text / varchar / character(n)、timestamptz と timestamp、
  ENUM（mpaa_rating）、配列（film.special_features）、JSONB、uuidv7()（customer.uuid）、
  範囲型、全文検索（film.fulltext）、pg_trgm。

- **10_concurrency** 同時実行制御と MVCC
  MVCC（xmin / xmax を実際に見せる）、分離レベル 3 つ、4 つの異常、
  FOR UPDATE / SKIP LOCKED / NOWAIT、デッドロック（40P01）、pg_blocking_pids。
  **http://localhost:5173/sessions** の 2 ペイン画面で実験させるのが主役。
  実験は「A で何を打ち、B で何を打つと何が見えるか」の手順で書く。

- **11_index_explain** インデックスと実行計画
  EXPLAIN の読み方、見積りと実測のずれ、走査と結合の種類、
  B-tree / GIN / GiST / BRIN、複合索引・部分索引・式索引、索引が効かない書き方、
  ANALYZE と統計、pg_stat_statements、索引の代償。
  **Playground の EXPLAIN ボタン**を案内する。索引を作る実験は Playground で
  （演習画面は巻き戻るので索引が残らない）。
  PostgreSQL 18 には B-tree の skip scan があるので、複合索引の話は実際に確かめてから書く。

- **12_view_function_trigger** ビュー・関数・トリガー・権限
  ビューと更新可能ビュー、マテリアライズドビュー（`rental_by_category` は中身が空なので
  REFRESH の題材にちょうどよい）、SQL 関数と PL/pgSQL、IMMUTABLE / STABLE / VOLATILE、
  トリガー（Pagila の `last_updated` と `film_fulltext_trigger` が実例）、
  SECURITY DEFINER の危険、GRANT / REVOKE（練習用ロール `apprentice` が用意してある）、RLS の概要。

- **13_app_typescript** TypeScript から使う
  **この学習アプリ自身のコードを教材にする章**。`api/src/` を実際に読んでから書く。
  接続プール（`db.ts`）、パラメータ化クエリと SQL インジェクション、
  識別子はパラメータにできないこと、値を全部文字列で受け取っている理由（`db.ts` のコメント）、
  `withRollback`、採点が壊れない仕組み（`grader.ts` の SAVEPOINT）、N+1、
  statement_timeout（`runner.ts`）、SQLSTATE での分岐、マイグレーションの考え方。

- **14_operations** 運用の基礎
  pg_dump / pg_restore（`make backup`）、WAL とチェックポイント、
  VACUUM と dead tuple、トランザクション ID の周回、監視に使うビュー一覧、
  ログ（この環境は 0.5 秒超を記録する。`make logs`）、接続数、
  パーティショニング（payment が 171 個に分かれている。枝刈りを EXPLAIN で確かめる）、
  shared_buffers などの設定、`\dx` で拡張を確認。

## 書いたあとにやること

1. `make verify` が全章通ること（終了コード 0）。
2. ブラウザで一通り読み進めて、節送りとクイズが動くこと。
3. `make reset-data` を実行し、題材データが元に戻り学習記録が残ることを確認。

## 分かっている小さな宿題

- `make verify` は未作成の章を失敗として数える。全章そろえば自然に解消する。
- デッドロック（SQLSTATE 40P01）は自動操作で再現できていない。第 10 章を書くときに
  2 つの接続画面で手動で確かめること。
- ダークモード（OS の配色が暗いとき）の見え方は実機で未確認。
