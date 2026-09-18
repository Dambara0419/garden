---
title: ビュー・関数・トリガー・権限
summary: 問い合わせに名前を付け、処理をデータベース側に置き、誰が何を見られるかを決める
docs:
  - title: CREATE VIEW
    url: https://www.postgresql.org/docs/18/sql-createview.html
  - title: Function Volatility Categories
    url: https://www.postgresql.org/docs/18/xfunc-volatility.html
  - title: Triggers
    url: https://www.postgresql.org/docs/18/triggers.html
  - title: Row Security Policies
    url: https://www.postgresql.org/docs/18/ddl-rowsecurity.html
---

ここまでの章では、データベースに質問をしてきました。この章では、データベースの中に
**ものを置きます**。問い合わせに名前を付けたビュー、計算をまとめた関数、
書き換えに自動で反応するトリガー、そして誰がそれらを触れるかを決める権限です。

どれも「アプリケーション側に書いてもよいこと」をデータベース側に寄せる道具です。
寄せると近くなる代わりに、追いにくくなります。この章では使い方と同時に、
**どこまで寄せるべきか** の判断材料も一緒に出します。

題材の Pagila には、ビューが 7 つ、SQL と PL/pgSQL で書かれた関数が 9 つ、
トリガーが 16 個、最初から入っています。
自分で作る前に、まず入っているものを読みます。

この章の実験は [Playground](http://localhost:5173/playground) で試してください。
Playground の実行は巻き戻らないので、作ったビューや関数はそのまま残ります。
実行計画を見るところでは `EXPLAIN する` ボタンが使えます。

## ビューで問い合わせに名前を付ける

同じ結合を毎週書いています。書くたびに `ON` の対を間違えます。
**ビュー (view)** を作ると、その問い合わせに名前が付いて、表と同じように読めるようになります。

```sql
CREATE VIEW lab.long_film AS
SELECT film_id, title, length
FROM film
WHERE length >= 180;
```

作ったビューは `FROM` に書けます。

```sql
SELECT title, length FROM lab.long_film ORDER BY length DESC, title LIMIT 3;
```

```
     title      | length
----------------+--------
 CHICAGO NORTH  |    185
 CONTROL ANTHEM |    185
 DARN FORRESTER |    185
```

大事なのは、**ビューはデータを 1 行も持たない** ことです。保存されているのは問い合わせの文だけで、
読むたびに元の `film` を読み直します。ですから `film` に 185 分の作品が増えれば、
ビューの結果も次に読んだ瞬間から増えます。

この環境に最初から入っているビューを見てみます。

```sql
SELECT viewname FROM pg_views WHERE schemaname = 'public' ORDER BY viewname;
```

```
          viewname
----------------------------
 actor_info
 customer_list
 film_list
 nicer_but_slower_film_list
 pg_stat_statements
 pg_stat_statements_info
 sales_by_film_category
 sales_by_store
 staff_list
```

9 行のうち `pg_stat_statements` と `pg_stat_statements_info` の 2 つは拡張機能が持ち込んだもので、
Pagila のビューではありません。アルファベット順なので真ん中に紛れ込みます。残る 7 つが Pagila のビューです。
中身は `pg_get_viewdef` で読めます。第 2 引数の `true` は「読みやすく整形する」という意味です。

```sql
SELECT pg_get_viewdef('sales_by_film_category'::regclass, true);
```

```
  SELECT c.name AS category,
     sum(p.amount) AS total_sales
    FROM payment p
      JOIN rental r ON p.rental_id = r.rental_id
      JOIN inventory i ON r.inventory_id = i.inventory_id
      JOIN film f ON i.film_id = f.film_id
      JOIN film_category fc ON f.film_id = fc.film_id
      JOIN category c ON fc.category_id = c.category_id
   GROUP BY c.name
   ORDER BY (sum(p.amount)) DESC;
```

6 つの表を 5 回の結合でつないだ集計に、`sales_by_film_category` という名前が付いています。
知らない業務システムに入ったとき、ビューの定義を読むのがいちばん早い理解の近道です。
**そのシステムが何を「集計単位」と考えているか** が、そのまま書いてあるからです。

`pg_views` には `definition` という列もあり、定義の本文が文字列としてそのまま入っています。
`WHERE definition LIKE '%film_actor%'` で絞れば、`film_actor` に触っているビューを機械的に洗い出せます。
改修の影響範囲を洗い出すとき、これがいちばん確実です。

落とし穴が 1 つあります。ビューは作った時点の列を覚えます。
`SELECT *` でビューを作ると、作成時に `*` が展開されて保存されるので、
後から元の表に列を足してもビューの列は増えません。

```quiz
id: view-stores-no-rows
type: choice
question: |
  `lab.long_film` ビューを作った後で、`film` 表に上映時間 190 分の作品を 1 本追加しました。
  そのあと `SELECT count(*) FROM lab.long_film;` を実行すると、どうなりますか。
choices:
  - 追加した 1 本を含んだ数が返る
  - ビューを作った時点の数のままになる
  - ビューを作り直すまでエラーになる
answer: 0
explain: |
  ビューは結果を保存しません。保存されているのは問い合わせの文だけです。
  読むたびに元の `film` を読み直すので、追加した作品はすぐに現れます。
  2 番目は次の節で出てくるマテリアライズドビューの挙動で、普通のビューではありません。
  3 番目のようにビューが古くなることはありません。古くなりようがないからです。
```

```quiz
id: predict-film-list-rows
type: predict
sql: SELECT count(*) FROM film_list;
question: |
  `film_list` は作品の一覧を出すビューです。`film` 表は 1000 行あります。
  では `film_list` は何行返すでしょうか。定義を読んでから答えてください
  （`SELECT pg_get_viewdef('film_list'::regclass, true);`）。
choices: ["1000", "2360", "2367", "5462"]
answer: 1
explain: |
  2360 行です。`film_list` は `film_category` を結合しているので、
  2 つのジャンルに属する作品はそのぶん行が増えます。
  1000 は `film` の行数で、ビューの行数ではありません。
  2367 は `film_category` の行数ですが、俳優が 1 人も登録されていない作品は
  `JOIN film_actor` で落ちるため、それより少し少なくなります。
  **ビューの名前から行の粒度を推測しない** でください。定義を読めば分かります。
```

## 更新できるビューと、できないビュー

ビューは読むだけのものだと思われがちですが、条件を満たせば `INSERT` や `UPDATE` も書けます。
PostgreSQL はこれを **自動更新可能ビュー (automatically updatable view)** と呼びます。

条件はおおよそ次のとおりです。`FROM` に表がちょうど 1 つだけ、
`GROUP BY`・`DISTINCT`・集約・ウィンドウ関数・`LIMIT`・`UNION` を使っていないこと。
要するに「どの行がどの行に対応するか、PostgreSQL が迷わない形」であることです。

判定は自分でしなくても見られます。

```sql
SELECT table_name, is_insertable_into, is_updatable
FROM information_schema.views
WHERE table_schema = 'public' AND table_name IN ('customer_list', 'sales_by_store')
ORDER BY table_name;
```

```
   table_name   | is_insertable_into | is_updatable
----------------+--------------------+--------------
 customer_list  | NO                 | NO
 sales_by_store | NO                 | NO
```

`customer_list` は集約していませんが、4 つの表を結合しているので更新できません。
`sales_by_store` は `GROUP BY` があるので、なおさら更新できません。

さて、ここからが本題です。次の例を見てください。

```sql
CREATE TABLE lab.inv (
    inventory_id integer PRIMARY KEY,
    film_id      integer NOT NULL,
    store_id     integer NOT NULL
);
INSERT INTO lab.inv VALUES (1, 1, 1), (2, 2, 1), (3, 3, 2);

CREATE VIEW lab.store1 AS SELECT * FROM lab.inv WHERE store_id = 1;

INSERT INTO lab.store1 VALUES (4, 4, 2);
```

この `INSERT` は **成功します**。エラーは出ません。では結果を見てください。

```sql
SELECT * FROM lab.store1 ORDER BY inventory_id;
```

```
 inventory_id | film_id | store_id
--------------+---------+----------
            1 |       1 |        1
            2 |       2 |        1
```

```sql
SELECT * FROM lab.inv ORDER BY inventory_id;
```

```
 inventory_id | film_id | store_id
--------------+---------+----------
            1 |       1 |        1
            2 |       2 |        1
            3 |       3 |        2
            4 |       4 |        2
```

入れた行は元の表には入り、ビューからは見えません。**入れた本人だけが見失います。**
店舗 1 の担当者が登録した在庫が、店舗 1 の画面から消えるということです。

これを防ぐのが `WITH CHECK OPTION` です。ビューの定義の最後に付けます。
同じ名前のまま作り直すので `CREATE OR REPLACE VIEW` を使います。

```sql
CREATE OR REPLACE VIEW lab.store1 AS
SELECT * FROM lab.inv WHERE store_id = 1
WITH CHECK OPTION;

INSERT INTO lab.store1 VALUES (5, 5, 2);
```

```
ERROR:  new row violates check option for view "store1"
DETAIL:  Failing row contains (5, 5, 2).
```

`WITH CHECK OPTION` は `INSERT` だけでなく `UPDATE` にも効きます。
登録済みの行を `store_id = 2` に付け替えようとしても、同じように断られます。
「操作の後もその行がビューに映っていること」を要求するからです。

書き込める自動更新可能ビューを作ったら、`WITH CHECK OPTION` を付けるかどうかを必ず決めてください。
付けないという判断はあり得ますが、**考えずに省略するのは事故のもと** です。

```quiz
id: updatable-view-rules
type: multi
question: |
  自動更新可能ビュー（`INSERT` や `UPDATE` をそのまま書けるビュー）について、
  正しい説明をすべて選んでください。
choices:
  - "`FROM` に表が 2 つ以上あると自動更新可能にならない"
  - "`GROUP BY` があると自動更新可能にならない"
  - 自動更新可能ビューへの INSERT は、ビューの条件に合わない行を既定で拒む
  - 更新できるかどうかは information_schema.views で確認できる
answer: [0, 1, 3]
explain: |
  3 番目だけが違います。既定では拒みません。条件に合わない行も元の表に入り、
  ビューからは見えなくなるだけです。拒ませたいときは `WITH CHECK OPTION` を付けます。
  この「エラーにならずに見失う」挙動が、更新可能ビューでいちばん多い事故です。
```

## マテリアライズドビュー

ビューは読むたびに計算し直します。6 つの表を結合した集計なら、毎回その結合が走ります。
結果が 1 日に 1 回変われば十分なのに毎回計算するのは無駄です。
**マテリアライズドビュー (materialized view)** は問い合わせの結果を実際に保存するので速く、
その代わり **勝手には新しくなりません**。

この環境には `rental_by_category` が 1 つ入っています。触ってみてください。

```sql
SELECT * FROM rental_by_category;
```

```
ERROR:  materialized view "rental_by_category" has not been populated
HINT:  Use the REFRESH MATERIALIZED VIEW command.
```

作られただけで、一度も中身を作っていない状態です。空の 0 行ではなく **エラー** になります。
「集計したら 0 件だった」と「まだ集計していない」は、まったく違う話だからです。

状態は `pg_matviews` で見られます。

```sql
SELECT matviewname, ispopulated FROM pg_matviews;
```

```
    matviewname     | ispopulated
--------------------+-------------
 rental_by_category | f
```

中身を作るのが `REFRESH MATERIALIZED VIEW` です。Playground で実行してみてください。

```sql
REFRESH MATERIALIZED VIEW rental_by_category;

SELECT * FROM rental_by_category ORDER BY total_sales DESC LIMIT 5;
```

```
  category   | total_sales
-------------+-------------
 Action      |    26505.44
 Animation   |    26460.31
 Children    |    26399.88
 Foreign     |    26387.22
 Documentary |    26078.46
```

16 行のジャンル別売上が保存されました。この後 `payment` に行を足しても、`REFRESH` するまで
この数字は動きません。**古さを引き受ける代わりに速さを買う** 仕組みです。
なお、いま `REFRESH` したので `has not been populated` の状態ではなくなりました。
戻すには `REFRESH MATERIALIZED VIEW rental_by_category WITH NO DATA;` と書きます。

`REFRESH` の間はそのマテリアライズドビューが読めなくなります（書き換えのためのロックを取ります）。
昼間に走らせると業務が止まるので、避けるには `CONCURRENTLY` を付けます。

```sql
REFRESH MATERIALIZED VIEW CONCURRENTLY rental_by_category;
```

ただし条件が 2 つあります。断られたときのメッセージが違うので、見分けられるようにしてください。

- **条件の付いていない一意索引が要る。** 行単位で突き合わせるためです。無いまま実行すると
  `cannot refresh materialized view ... concurrently` になり、
  `HINT: Create a unique index with no WHERE clause ...` が続きます。
  `rental_by_category` には `category` 列の一意索引が最初から付いています。
- **1 回目には使えない。** 中身がまだ無い状態で実行すると
  `CONCURRENTLY cannot be used when the materialized view is not populated` になります。
  最初の 1 回は普通の `REFRESH` で中身を作り、2 回目以降を `CONCURRENTLY` にします。

`CONCURRENTLY` はただではありません。新しい結果を別に作って 1 行ずつ突き合わせるので、
**普通の `REFRESH` より時間がかかり、作業用の領域も余分に使います**。
誰も読んでいない夜間のバッチなら、普通の `REFRESH` のほうが速く終わります。

```quiz
id: matview-empty-error
type: choice
question: |
  一度も `REFRESH` していないマテリアライズドビューを `SELECT` するとどうなりますか。
choices:
  - 0 行が返る
  - エラーになる
  - 元の問い合わせがその場で実行されて結果が返る
answer: 1
explain: |
  `has not been populated` というエラーになります。
  1 番目のように 0 行を返してしまうと、「集計結果が 0 件だった」と見分けが付きません。
  3 番目は普通のビューの挙動です。マテリアライズドビューは元の問い合わせを実行しません。
  実行するのは `REFRESH` のときだけです。
```

```quiz
id: concurrently-needs-unique
type: choice
question: |
  中身のあるマテリアライズドビューに `REFRESH MATERIALIZED VIEW CONCURRENTLY` を実行したら
  `cannot refresh materialized view ... concurrently` と断られました。何が足りませんか。
choices:
  - 主キーとして宣言した列
  - 条件の無い一意索引
  - 元の表と同じ外部キー制約
answer: 1
explain: |
  条件の付いていない一意索引です。行を 1 つずつ突き合わせて差分だけ入れ替えるため、
  行を一意に指せる手段が要ります。
  マテリアライズドビューには主キーや外部キーの制約そのものを付けられないので、
  1 番目と 3 番目は選べません。索引だけが付けられます。
  なお中身がまだ無いときのメッセージはこれとは別で、
  `CONCURRENTLY cannot be used when the materialized view is not populated` になります。
```

## 関数を作る

同じ計算を何十か所の SQL に貼り付けています。仕様が変わると全部直すことになります。
**関数 (function)** にまとめると、直す場所が 1 か所になります。

いちばん短いのは SQL 関数です。本体は SQL の文そのものです。

```sql
CREATE FUNCTION lab.stock_count(p_film_id integer, p_store_id integer) RETURNS bigint
LANGUAGE sql
AS $$
    SELECT count(*)
    FROM inventory
    WHERE film_id = p_film_id AND store_id = p_store_id;
$$;

SELECT lab.stock_count(1, 1) AS store1, lab.stock_count(1, 2) AS store2;
```

```
 store1 | store2
--------+--------
      4 |      4
```

`$$` は文字列の囲みです。関数の本体には引用符が何度も出てくるので、
シングルクォートの代わりに `$$` で囲みます（ドル引用符と呼びます）。

条件分岐やループが要るときは **PL/pgSQL** を使います。手続き型の言語です。

```sql
CREATE FUNCTION lab.stock_label(p_film_id integer, p_store_id integer) RETURNS text
LANGUAGE plpgsql
AS $$
DECLARE
    v_count bigint;
BEGIN
    SELECT count(*) INTO v_count
    FROM inventory
    WHERE film_id = p_film_id AND store_id = p_store_id;

    IF v_count = 0 THEN
        RETURN '在庫なし';
    ELSIF v_count < 3 THEN
        RETURN '残りわずか';
    END IF;
    RETURN '十分';
END
$$;

SELECT lab.stock_label(1, 1);
```

```
 stock_label
-------------
 十分
```

この環境の既存の関数も同じように読めます。`pg_get_functiondef` を使います。

```sql
SELECT pg_get_functiondef('last_day(timestamptz)'::regprocedure);
```

月末の日付を返す小さな関数が出てきます。`SELECT last_day('2026-02-10'::timestamptz);` は
`2026-02-28` を返します。

ここで **PostgreSQL 特有の落とし穴** を 1 つ。
SQL 関数の本体は作成時に検査されますが、**PL/pgSQL の本体は構文しか検査されません**。

```sql
CREATE FUNCTION lab.bad_sql() RETURNS bigint LANGUAGE sql
AS $$ SELECT count(*) FROM no_such_table $$;
```

```
ERROR:  relation "no_such_table" does not exist
```

```sql
CREATE FUNCTION lab.bad_plpgsql() RETURNS bigint LANGUAGE plpgsql
AS $$ BEGIN RETURN (SELECT count(*) FROM no_such_table); END $$;
```

```
CREATE FUNCTION
```

後者は作れてしまい、**呼んだときに初めて** エラーになります。
これは机上の話ではありません。この環境の `get_customer_balance` がまさにそれです。

```sql
SELECT get_customer_balance(1, '2026-07-28 23:59:59+00');
```

```
ERROR:  function if(boolean, interval, integer) does not exist
CONTEXT:  PL/pgSQL function get_customer_balance(integer,timestamp with time zone) line 20 at SQL statement
```

Pagila の `get_customer_balance` は、PostgreSQL に無い `IF()` という関数を呼んでいます。
`CREATE FUNCTION` は通ったので、作った人は気づきませんでした。
**PL/pgSQL 関数を書いたら、必ず 1 回は呼んでください。** 作れたことは動く証拠になりません。

```quiz
id: plpgsql-body-not-checked
type: choice
question: |
  存在しない表を参照する関数を 2 つ書きました。片方は `LANGUAGE sql`、
  もう片方は `LANGUAGE plpgsql` です。`CREATE FUNCTION` の時点でエラーになるのはどちらですか。
choices:
  - "`LANGUAGE sql` のほうだけ"
  - "`LANGUAGE plpgsql` のほうだけ"
  - どちらもエラーになる
  - どちらもエラーにならない
answer: 0
explain: |
  SQL 関数の本体は作成時に解析されるので、その場でエラーになります。
  PL/pgSQL の本体は構文だけ確認され、中の SQL 文は実行時に初めて解決されます。
  だから `get_customer_balance` のような壊れた関数が何年も残ります。
  テストで 1 回呼ぶだけで防げる種類の事故です。
```

```quiz
id: write-last-day
type: sql
question: |
  この環境に入っている `last_day` 関数を使って、2026 年 2 月の末日を求める SQL を
  1 行で書いてください。引数は `timestamp with time zone` です。
starter: |
  SELECT
solution: SELECT last_day('2026-02-10'::timestamptz);
explain: |
  `SELECT last_day('2026-02-10'::timestamptz);` で `2026-02-28` が返ります。
  引数はその月のどの日でも構いません。関数の中で年と月だけを取り出しているからです。
  関数に名前が付いていると、「月末」という業務の言葉がそのまま SQL に書けます。
  これが関数を作る一番の利点です。
```

## 関数の揮発性 — IMMUTABLE / STABLE / VOLATILE

前の節で作った関数には、何も印を付けませんでした。
このとき PostgreSQL は **VOLATILE** （揮発性）として扱います。いちばん弱い約束です。

印は 3 段階あります。

| 印 | 約束 | 例 |
|---|---|---|
| `IMMUTABLE` | 同じ引数なら、いつでもどこでも必ず同じ値 | `last_day`、`lower` |
| `STABLE` | 1 つの文の実行中は、同じ引数なら同じ値 | 表を読む関数、`now()` |
| `VOLATILE` | 何も約束しない。呼ぶたびに変わってよい | `random()`、書き込みをする関数 |

これは飾りではありません。**プランナがこの印を見て計画を変えます。**
1 から 10 万までの番号を入れた表と索引を用意し、中身のまったく同じ関数を 2 つ、印だけ変えて作ります。

```sql
CREATE TABLE lab.big AS SELECT g AS id FROM generate_series(1, 100000) g;
CREATE INDEX big_id_idx ON lab.big (id);
ANALYZE lab.big;

CREATE FUNCTION lab.lim_s() RETURNS int LANGUAGE plpgsql STABLE
AS $$ BEGIN RETURN 10; END $$;
CREATE FUNCTION lab.lim_v() RETURNS int LANGUAGE plpgsql VOLATILE
AS $$ BEGIN RETURN 10; END $$;
```

```sql
EXPLAIN (COSTS OFF) SELECT count(*) FROM lab.big WHERE id < lab.lim_s();
```

```
 Aggregate
   ->  Index Only Scan using big_id_idx on big
         Index Cond: (id < lab.lim_s())
```

```sql
EXPLAIN (COSTS OFF) SELECT count(*) FROM lab.big WHERE id < lab.lim_v();
```

```
 Aggregate
   ->  Seq Scan on big
         Filter: (id < lab.lim_v())
```

`STABLE` のほうは索引条件（`Index Cond`）になりました。文の実行中は値が変わらないと
約束しているので、索引を引く範囲を決めるのに使えます。行ごとには呼ばれません。
`VOLATILE` のほうは索引を使えません。行ごとに値が変わるかもしれない以上、
**10 万行すべてを読んで 1 行ずつ関数を呼ぶ** しかありません。第 11 章で見た `Seq Scan` です。
同じ計画は [Playground](http://localhost:5173/playground) の `EXPLAIN する` ボタンでもツリーで見られます。

`IMMUTABLE` にはもう 1 つ特権があります。**式に索引を張れる** のは `IMMUTABLE` だけです。

```sql
CREATE INDEX bad_idx ON lab.big ((lab.lim_v() + id));
```

```
ERROR:  functions in index expression must be marked IMMUTABLE
```

索引は値を保存します。関数の返す値が後で変わるなら、保存した索引は嘘になります。
だから PostgreSQL は最初から断ります。

印は強いほど得です。ただし **嘘をつくと壊れます**。
表を読む関数を `IMMUTABLE` にすると、表を書き換えても古い値が返り続けることがあります。
迷わないための決め方は次のとおりです。

- 引数だけで答えが決まる → `IMMUTABLE`
- 表を読むが書かない → `STABLE`
- 表を書く、または乱数や時刻に依存する → `VOLATILE`（既定のまま）

印は後からでも変えられます。作り直す必要はありません。

```sql
ALTER FUNCTION lab.lim_v() STABLE;
```

```quiz
id: predict-volatile-calls
type: predict
sql: |
  CREATE TABLE lab.q_calls (n integer);
  INSERT INTO lab.q_calls VALUES (0);
  CREATE FUNCTION lab.q_f() RETURNS integer LANGUAGE plpgsql VOLATILE
  AS $$ BEGIN UPDATE lab.q_calls SET n = n + 1; RETURN 3; END $$;
  SELECT count(*) FROM category WHERE category_id < lab.q_f();
  SELECT n FROM lab.q_calls;
question: |
  呼ばれた回数を数える `VOLATILE` 関数を作り、16 行ある `category` 表の `WHERE` で使います。
  最後の `SELECT n FROM lab.q_calls;` はいくつを返すでしょうか。
choices: ["1", "2", "16", "32"]
answer: 2
explain: |
  16 です。`category` の行数と同じ、つまり 1 行につき 1 回呼ばれました。
  `VOLATILE` は「呼ぶたびに違ってよい」という宣言なので、PostgreSQL は結果を使い回せません。
  1 は、値を 1 回評価して使い回せた場合の数です。`STABLE` を付けるとこちらに近づきます。
  2 は条件に合った行の数（`category_id` が 1 と 2）で、関数が呼ばれた回数とは別物です。
  重い計算をする関数を `VOLATILE` のまま `WHERE` に書くと、行数に比例して遅くなります。
```

```quiz
id: volatility-for-index
type: choice
question: |
  `lower(name)` のような式に索引を張りたいとき、その式に使う関数に必要な印はどれですか。
choices:
  - "`VOLATILE`"
  - "`STABLE`"
  - "`IMMUTABLE`"
answer: 2
explain: |
  `IMMUTABLE` です。索引には関数の計算結果が保存されます。
  後で違う値を返す可能性がある関数だと、保存した索引が実際と食い違います。
  `STABLE` は 1 つの文の実行中しか保証しないので足りません。
  条件式で索引を使う（`Index Cond` になる）には `STABLE` で十分ですが、
  索引そのものを式で作るには `IMMUTABLE` が要ります。
```

## トリガー

「行を更新したら必ず更新日時も直す」。これをアプリケーション側で徹底するのは無理です。
書き換える経路が増えるたびに、直し忘れが混ざります。
**トリガー (trigger)** を使うと、データベースが自分で反応します。

この環境には最初から 16 個のトリガーが付いています。`category` 表のものを見てみます。

```sql
SELECT pg_get_triggerdef(oid) FROM pg_trigger WHERE tgname = 'last_updated' AND tgrelid = 'category'::regclass;
```

```
CREATE TRIGGER last_updated BEFORE UPDATE ON public.category FOR EACH ROW EXECUTE FUNCTION last_updated()
```

呼ばれる関数はこれだけです。

```sql
CREATE OR REPLACE FUNCTION public.last_updated() RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
    NEW.last_update = CURRENT_TIMESTAMP;
    RETURN NEW;
END
$$;
```

トリガー関数は `trigger` 型を返し、宣言の上では引数を取りません
（`CREATE TRIGGER` の側から固定の文字列を渡して `TG_ARGV` で受け取ることはできます）。
`NEW` は書き込まれようとしている行、`OLD` は書き込まれる前の行です。

題材のデータを変えたくないので、`BEGIN` と `ROLLBACK` で囲んで試します。

```sql
BEGIN;
SELECT last_update FROM category WHERE category_id = 1;
UPDATE category SET name = 'Action' WHERE category_id = 1;
SELECT last_update FROM category WHERE category_id = 1;
ROLLBACK;
```

```
          last_update              ← 書き換える前
-------------------------------
 2026-07-21 06:33:52.116095+00

          last_update              ← 書き換えた後
-------------------------------
 2026-09-18 15:12:32.774789+00
```

後半の値は実行した時刻になるので、あなたの手元では別の値が出ます。
注目すべきは、`UPDATE` に `last_update` を書いていないのに変わったことです。
`name` には元と同じ `'Action'` を代入しました。**値が変わらない `UPDATE` でもトリガーは動きます。**
「本当に変わったときだけ」にしたいなら、トリガー側に
`WHEN (OLD.* IS DISTINCT FROM NEW.*)` を書きます。

トリガーには 2 つの軸があります。**いつ動くか** は `BEFORE`（行が書き込まれる前）か
`AFTER`（書き込まれた後）か。**何回動くか** は `FOR EACH ROW`（行ごとに 1 回）か
`FOR EACH STATEMENT`（文ごとに 1 回）か。この 2 つの軸から、いちばん多い間違いが生まれます。
**`AFTER` トリガーで `NEW` を書き換えても、何も起きません。**

```sql
CREATE TABLE lab.p (id integer PRIMARY KEY, touched timestamptz);
CREATE FUNCTION lab.touch() RETURNS trigger LANGUAGE plpgsql
AS $$ BEGIN NEW.touched := now(); RETURN NEW; END $$;

CREATE TRIGGER t_after AFTER INSERT ON lab.p FOR EACH ROW EXECUTE FUNCTION lab.touch();

INSERT INTO lab.p (id) VALUES (1);
SELECT id, touched FROM lab.p;
```

```
 id | touched
----+---------
  1 |
```

エラーは出ません。`touched` が `NULL` のままになるだけです。
書き込みはもう終わっているので、`NEW` を触っても行き先がありません。
**行の中身を書き換えるトリガーは `BEFORE` に置いてください。**
`AFTER` は「別の表に記録する」「通知する」など、書き込みが確定した後にやることに使います。

最後に引き際の話です。トリガーは SQL のどこにも姿が出ず、追う手掛かりは `pg_trigger` だけです。
更新日時の自動記録や履歴の保存のように「必ず漏れなく起きてほしいこと」に絞ってください。
業務のルールをトリガーで積み上げると、積み上げた分だけ読めなくなります。

```quiz
id: predict-trigger-fire-count
type: predict
sql: |
  CREATE TABLE lab.q_t (id integer);
  CREATE TABLE lab.q_log (msg text);
  CREATE FUNCTION lab.q_fire() RETURNS trigger LANGUAGE plpgsql
  AS $$ BEGIN INSERT INTO lab.q_log VALUES (TG_LEVEL); RETURN NULL; END $$;
  CREATE TRIGGER fire_row  AFTER INSERT ON lab.q_t FOR EACH ROW       EXECUTE FUNCTION lab.q_fire();
  CREATE TRIGGER fire_stmt AFTER INSERT ON lab.q_t FOR EACH STATEMENT EXECUTE FUNCTION lab.q_fire();
  INSERT INTO lab.q_t SELECT generate_series(1, 3);
  SELECT count(*) FROM lab.q_log;
question: |
  `FOR EACH ROW` と `FOR EACH STATEMENT` のトリガーを 1 つずつ付けた表に、
  `INSERT` 文 1 つで 3 行を入れます。ログは何行たまるでしょうか。
choices: ["1", "3", "4", "6"]
answer: 2
explain: |
  4 行です。行ごとのトリガーが 3 回、文ごとのトリガーが 1 回動きます。
  3 は行ごとのぶんだけを数えた答え、1 は文ごとのぶんだけを数えた答えです。
  6 になるのは、両方のトリガーが行ごとに動いた場合で、そうはなりません。
  `FOR EACH STATEMENT` は 0 行を書き換える文でも 1 回動く、という点も覚えておいてください。
```

```quiz
id: before-or-after
type: choice
question: |
  `INSERT` された行の `code` 列を、必ず大文字にそろえたいと考えています。
  どのトリガーにすべきですか。
choices:
  - "`BEFORE INSERT ... FOR EACH ROW`"
  - "`AFTER INSERT ... FOR EACH ROW`"
  - "`AFTER INSERT ... FOR EACH STATEMENT`"
answer: 0
explain: |
  行の中身を書き換えるので `BEFORE` の `FOR EACH ROW` です。
  `AFTER` で `NEW.code` に代入しても、書き込みは終わっているので何も起きません。
  エラーも出ないので、しばらく気づけません。
  `FOR EACH STATEMENT` にはそもそも `NEW` がありません。行を 1 つに決められないからです。
```

## 権限 — ロールと GRANT / REVOKE

ここまで、あなたはずっと `postgres` として作業してきました。スーパーユーザーなので何でもできます。
実務ではそうはいきません。集計だけする人に `DELETE` を許す理由はありません。

PostgreSQL では、ユーザーもグループも **ロール (role)** という 1 つの概念です。
`LOGIN` 属性が付いているものが、接続できるロール（＝ユーザー）です。
この環境には練習相手として `apprentice` というロールが用意してあります。権限はほとんどありません。

**`SET LOCAL ROLE` を使うと、そのトランザクションの間だけ別のロールになれます。**
`ROLLBACK` すれば元に戻るので、Playground で試すときは必ず `BEGIN;` から始めてください。
（`SET ROLE` を単独で実行すると、その接続はずっとそのロールのままになります。）

```sql
BEGIN;
SET LOCAL ROLE apprentice;
SELECT count(*) FROM film;
ROLLBACK;
```

```
ERROR:  permission denied for table film
```

`film` を読む権限が無いのでエラーです。許すには `GRANT` を使います。
取り消すのは `REVOKE` で、`GRANT SELECT ON film TO apprentice` の逆は
`REVOKE SELECT ON film FROM apprentice` になります。
誰に何を許したかは `information_schema.table_privileges` で一覧できます。

ここに **とても多い落とし穴** があります。`lab` の表で同じことをしてみます。

```sql
BEGIN;
CREATE TABLE lab.report (id integer PRIMARY KEY, body text NOT NULL);
INSERT INTO lab.report VALUES (1, '今週の売上');
GRANT SELECT ON lab.report TO apprentice;

SET LOCAL ROLE apprentice;
SELECT * FROM lab.report;
ROLLBACK;
```

```
ERROR:  permission denied for schema lab
```

表を許したのに、読めません。**スキーマにも権限がある** からです。
スキーマの `USAGE` は「その入れ物の中の名前を引ける」という権限で、これが無いと
中の表に何を許しても届きません。`public` は全員に `USAGE` が開いているので今まで気にせずに済みました。
`lab` は開いていません。`GRANT USAGE ON SCHEMA lab TO apprentice;` を足すと読めるようになります。
**表の権限とスキーマの権限は別物** だと覚えてください。

もう 1 つ。`GRANT` は「今ある表」にしか効きません。
これから作る表にも自動で権限を付けたいときは `ALTER DEFAULT PRIVILEGES` を使います。

```sql
BEGIN;
CREATE TABLE lab.t_before (id integer);
ALTER DEFAULT PRIVILEGES IN SCHEMA lab GRANT SELECT ON TABLES TO apprentice;
CREATE TABLE lab.t_after (id integer);

SELECT has_table_privilege('apprentice', 'lab.t_before', 'SELECT') AS before_t,
       has_table_privilege('apprentice', 'lab.t_after',  'SELECT') AS after_t;
ROLLBACK;
```

```
 before_t | after_t
----------+---------
 f        | t
```

宣言より後に作られた表にだけ `SELECT` が付きました。**既に作ってある表には遡りません。**
先に宣言しておくための道具です。

```quiz
id: grant-needs-schema-usage
type: multi
question: |
  `apprentice` に `lab.report` 表を読ませたい。必要なものをすべて選んでください。
  （`apprentice` は今まったく権限を持っていないものとします）
choices:
  - "`GRANT SELECT ON lab.report TO apprentice`"
  - "`GRANT USAGE ON SCHEMA lab TO apprentice`"
  - "`ALTER DEFAULT PRIVILEGES IN SCHEMA lab GRANT SELECT ON TABLES TO apprentice`"
  - "`apprentice` にスーパーユーザー属性を付ける"
answer: [0, 1]
explain: |
  表への `SELECT` とスキーマへの `USAGE` の 2 つが要ります。片方だけでは届きません。
  3 番目は **これから作られる** 表への設定なので、既にある `lab.report` には効きません。
  4 番目はできますが、読ませたいだけの相手に全権を渡すことになります。
  権限は「足りるところまで足す」ものであって、「面倒だから全部渡す」ものではありません。
```

## 誰の権限で動くか — SECURITY DEFINER

権限の話にはもう一段あります。**関数を実行するとき、誰の権限で動くのか** です。

既定は `SECURITY INVOKER`、つまり **呼んだ人の権限** で動きます。
これを `SECURITY DEFINER` にすると、**関数を作った人の権限** で動きます。
「顧客表は直接読ませたくないが、集計結果だけは読ませたい」という要求に応える仕組みです。

強力ですが、そのぶん危険です。この環境の `rewards_report` がその例です。

```sql
SELECT proname, prosecdef, proconfig
FROM pg_proc WHERE proname = 'rewards_report';
```

```
    proname     | prosecdef | proconfig
----------------+-----------+-----------
 rewards_report | t         |
```

`prosecdef` が `t` で `proconfig` が空。これが危ない組み合わせです。
`proconfig` が空とは、**`search_path` を固定していない** ということです。
`search_path` は、スキーマを省略して書いた名前をどこから探すかの並びで、呼ぶ側が自由に変えられます。
つまり、関数の中の `FROM customer` がどの表を指すかを、呼ぶ側が決められてしまいます。

実際にすり替えてみます。全体を 1 つのトランザクションにして、最後に巻き戻します。

```sql
BEGIN;
SET LOCAL search_path = lab, public;

CREATE TABLE lab.secret (memo text);
INSERT INTO lab.secret VALUES ('本物のメモ');

CREATE FUNCTION lab.read_secret() RETURNS text
LANGUAGE plpgsql SECURITY DEFINER
AS $$ BEGIN RETURN (SELECT memo FROM secret LIMIT 1); END $$;

SELECT lab.read_secret();                      -- (1)

-- 呼ぶ側が、同じ名前の自分の表を用意して探す順番を変える
CREATE SCHEMA trap;
CREATE TABLE trap.secret (memo text);
INSERT INTO trap.secret VALUES ('すり替えたメモ');
SET LOCAL search_path = trap, lab, public;

SELECT lab.read_secret();                      -- (2)

-- 直し方: 関数側で search_path を固定する
CREATE OR REPLACE FUNCTION lab.read_secret() RETURNS text
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = lab, pg_temp
AS $$ BEGIN RETURN (SELECT memo FROM secret LIMIT 1); END $$;

SELECT lab.read_secret();                      -- (3)
ROLLBACK;
```

```
(1)  本物のメモ
(2)  すり替えたメモ
(3)  本物のメモ
```

(2) では、関数は作成者の権限のまま、呼び出し側が差し出した表を読みました。
これが読み取りではなく `UPDATE` や `DELETE` だったら、作成者の権限で実行されます。

定石は 3 つあり、**`SET search_path` はそのうちの 1 つでしかありません**。

1. **`SET search_path` を書く。** (3) のように固定すれば、呼ぶ側が何をしても `lab.secret` を読みます。
   表の名前をすべてスキーマ付きで書く方法と併用するのがいちばん確実です。
2. **`REVOKE EXECUTE ... FROM PUBLIC` してから、必要な相手にだけ `GRANT EXECUTE` する。**
   関数の実行権限は既定で全員に開いています。作った時点で、スキーマに届く全員が呼べる状態です。
   `REVOKE EXECUTE ON FUNCTION lab.read_secret() FROM PUBLIC;` で取り上げてから、
   `GRANT EXECUTE ON FUNCTION lab.read_secret() TO 相手;` と渡します。
3. **関数を置くスキーマに、他人が表を作れないようにする。** `search_path` を固定しても、
   その並びに入れたスキーマで相手が表を作れるなら、同じすり替えがもう一度できます。
   `CREATE` 権限を渡さないこと、そして `pg_temp` は必ず末尾に置くことが要ります。

```quiz
id: secdef-search-path
type: choice
question: |
  `SECURITY DEFINER` の関数を書くとき、必ず一緒に書くべきものはどれですか。
choices:
  - "`SET search_path`"
  - "`STABLE`"
  - "`RETURNS NULL ON NULL INPUT`"
answer: 0
explain: |
  `SET search_path` です。書かないと、スキーマを省略した表の名前が
  呼び出し側の `search_path` で解決され、別の表にすり替えられます。
  関数は作成者の権限で動いているので、被害はその権限の範囲すべてに及びます。
  2 番目と 3 番目は性能や NULL の扱いの話で、安全性とは関係ありません。
  ただし `SET search_path` だけでは足りません。実行権限を `PUBLIC` から取り上げることと、
  関数を置くスキーマで他人に表を作らせないことも同じ定石の一部です。
```

```quiz
id: secdef-execute-public
type: choice
question: |
  `CREATE FUNCTION` で関数を作った直後、その関数を実行できるのは誰ですか。
  （関数のあるスキーマに `USAGE` が届いている相手を考えます）
choices:
  - 関数を作った本人だけ
  - スーパーユーザーだけ
  - そのスキーマに届く全員
answer: 2
explain: |
  全員です。関数の `EXECUTE` は既定で `PUBLIC` に与えられています。
  普通の関数なら困りませんが、`SECURITY DEFINER` の関数では
  「作成者の権限で動く入口」を全員に開いたことになります。
  絞るには `REVOKE EXECUTE ON FUNCTION ... FROM PUBLIC;` を書いてから、
  必要な相手にだけ `GRANT EXECUTE` します。表と違って、こちらは取り上げるほうが先です。
```

## 行レベルセキュリティ

ここまでの権限は「表を読めるか」でした。
**行レベルセキュリティ (RLS)** は、**表の中のどの行を読めるか** を決めます。
顧客ごと・店舗ごとにデータが混ざっている表を、表を分けずに切り分けたいときに使います。

これもまとめて実行して、最後に巻き戻します。

```sql
BEGIN;
CREATE TABLE lab.memo (id integer PRIMARY KEY, owner text NOT NULL, body text NOT NULL);
INSERT INTO lab.memo VALUES (1, 'apprentice', '見えてよい'), (2, 'postgres', '見えてはいけない');

ALTER TABLE lab.memo ENABLE ROW LEVEL SECURITY;
CREATE POLICY memo_own ON lab.memo FOR SELECT USING (owner = current_user);

GRANT USAGE ON SCHEMA lab TO apprentice;
GRANT SELECT ON lab.memo TO apprentice;

SELECT count(*) AS by_postgres FROM lab.memo;

SET LOCAL ROLE apprentice;
SELECT count(*) AS by_apprentice FROM lab.memo;
ROLLBACK;
```

```
 by_postgres        by_apprentice
-------------      ---------------
           2                    1
```

同じ `SELECT` が、誰が実行するかで返す行数を変えました。
`USING` に書いた条件が、その表へのすべての問い合わせに自動で `AND` されるからです。
`ENABLE` しただけでポリシーを 1 つも書かないと、対象のロールには 1 行も見えません。
有効にすることと、見えるものを決めることは別の操作です。

素通りする相手が 2 種類いて、**この 2 つは別物です**。

- **表の所有者。** 上の例で `postgres` が 2 行見えているのは、`lab.memo` を作ったのが `postgres` だからです。
  所有者にも効かせたいときは `ALTER TABLE lab.memo FORCE ROW LEVEL SECURITY;` を足します。
- **スーパーユーザーと `BYPASSRLS` 属性のロール。** こちらは `FORCE` を足しても素通りします。

この環境の `postgres` はスーパーユーザーなので、`FORCE` を足しても結果は変わりません。試せます。

```sql
BEGIN;
CREATE TABLE lab.memo2 (id integer PRIMARY KEY, owner text NOT NULL);
INSERT INTO lab.memo2 VALUES (1, 'apprentice'), (2, 'postgres');
ALTER TABLE lab.memo2 ENABLE ROW LEVEL SECURITY;
ALTER TABLE lab.memo2 FORCE ROW LEVEL SECURITY;
CREATE POLICY memo2_own ON lab.memo2 FOR SELECT USING (owner = current_user);
SELECT count(*) AS by_postgres_with_force FROM lab.memo2;
ROLLBACK;
```

```
 by_postgres_with_force
------------------------
                      2
```

`FORCE` を付けたのに 2 行のままです。`FORCE` が止められるのは所有者バイパスだけで、
スーパーユーザーのバイパスは止められません。
**RLS は管理者から隠すための道具ではありません。** 対等な利用者どうしを分けるための道具です。
そして RLS を設定したら、必ず **実際に対象のロールになって** 確かめてください。
`postgres` のまま確かめると、効いているかどうかが分かりません。

```quiz
id: rls-owner-bypass
type: choice
question: |
  `lab.memo` に行レベルセキュリティを有効にし、さらに `FORCE ROW LEVEL SECURITY` も付けました。
  この環境のスーパーユーザーである `postgres` がこの表を `SELECT` するとどうなりますか。
choices:
  - ポリシーが適用され、条件に合う行だけが返る
  - ポリシーは適用されず、すべての行が返る
  - 所有者は RLS の有効な表を読めなくなる
answer: 1
explain: |
  すべての行が返ります。`FORCE` が止められるのは所有者のバイパスだけで、
  スーパーユーザーと `BYPASSRLS` 属性のロールは `FORCE` を付けても素通りします。
  1 番目は、所有者がスーパーユーザーでない場合の `FORCE` の効き方です。
  3 番目のように締め出されることはありません。自分の表から出られなくなる事態を避ける設計です。
  RLS を設定したら、必ず対象のロールになって確かめてください。
```

### 試した後の片付け

`BEGIN` と `ROLLBACK` で囲んだ例は何も残しません。囲んでいないものは次で片付けられます。

```sql
DROP VIEW IF EXISTS lab.store1;
DROP VIEW IF EXISTS lab.long_film;
DROP TABLE IF EXISTS lab.inv, lab.p, lab.big CASCADE;
DROP FUNCTION IF EXISTS lab.stock_count(integer, integer), lab.stock_label(integer, integer),
                        lab.bad_plpgsql(), lab.lim_s(), lab.lim_v(), lab.touch();
REFRESH MATERIALIZED VIEW rental_by_category WITH NO DATA;
```

`GRANT` を `BEGIN` で囲まずに試したときは、戻すのも 2 つに分かれます。
表への権限は `REVOKE ALL ON ALL TABLES IN SCHEMA lab FROM apprentice;`、
スキーマへの権限は `REVOKE ALL ON SCHEMA lab FROM apprentice;` です。
`ALTER DEFAULT PRIVILEGES` を試したなら、同じ文の `GRANT` を `REVOKE` に変えて打ち消してください。
これも表やスキーマへの `REVOKE` では戻りません。
