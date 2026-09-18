---
title: 索引と実行計画
summary: 実行計画を読んで遅い理由を突き止め、索引で問い合わせを速くする
docs:
  - title: 11.1. Introduction (Indexes)
    url: https://www.postgresql.org/docs/18/indexes-intro.html
  - title: 11.2. Index Types
    url: https://www.postgresql.org/docs/18/indexes-types.html
  - title: 14.1. Using EXPLAIN
    url: https://www.postgresql.org/docs/18/using-explain.html
  - title: 14.2. Statistics Used by the Planner
    url: https://www.postgresql.org/docs/18/planner-stats.html
---

ここまでの章では「ほしい結果をどう書くか」を扱ってきました。この章では「書いた問い合わせがなぜ遅いのか」を扱います。

SQL は手順ではなく条件を書く言葉です。同じ結果を出す道筋は何通りもあり、どれを使うかは
PostgreSQL の中の **プランナ (planner)** が決めます。遅い問い合わせを直すというのは、
プランナが選んだ道筋を読み、なぜその道筋になったのかを突き止め、より良い道筋を選べるようにしてやることです。

この章の実験は Playground（<http://localhost:5173/playground>）で行ってください。
演習画面は実行のたびに巻き戻るので、そこで作った索引は残りません。
Playground には `EXPLAIN する` ボタンがあり、実行計画をツリーで見せてくれます。

読み進めるときの約束を 3 つ書いておきます。

- この章で作る索引には `tmp_` を付けます。**その節の終わりで必ず `DROP INDEX` してください。**
  消し忘れると、後の節の実験結果が本文と変わります。
- 載せた実行計画は、話の本筋に関係しない行を省いてあります
  （`Planning Time`、`I/O Timings`、枝ごとの `Buffers` など）。
  手元で実行すると、ここに書いていない行がいくつか増えます。
- 時間は機械の状態で変わります。**絶対値ではなく「何倍になったか」と「計画の形がどう変わったか」** を見てください。
  読んだページ数はほぼ変わらないので、そちらの方が当てになります。

## 全件走査という代償

`rental` 表から 1 行だけ取り出す問い合わせを 2 つ見ます。どちらも 51805 行の中から探します。

```sql
EXPLAIN (ANALYZE, BUFFERS) SELECT * FROM rental WHERE rental_id = 1000;
```

```
 Index Scan using rental_pkey on rental  (cost=0.29..8.31 rows=1 width=56) (actual time=0.017..0.017 rows=1.00 loops=1)
   Index Cond: (rental_id = 1000)
   Index Searches: 1
   Buffers: shared hit=3
 Execution Time: 0.028 ms
```

```sql
EXPLAIN (ANALYZE, BUFFERS) SELECT * FROM rental WHERE customer_id = 148;
```

```
 Seq Scan on rental  (cost=0.00..1271.56 rows=83 width=56) (actual time=0.024..1.543 rows=76.00 loops=1)
   Filter: (customer_id = 148)
   Rows Removed by Filter: 51729
   Buffers: shared hit=624
 Execution Time: 1.550 ms
```

違いは 1 か所だけです。`rental_id` には主キーの索引がありますが、`customer_id` には索引がありません。

索引が無い列で絞ると、PostgreSQL は表を頭から最後まで全部読み、1 行ずつ条件に当てはめて捨てていきます。
これが **Seq Scan（全件走査）** です。76 行を得るために 51729 行を読んで捨てています。
`Buffers: shared hit` は読んだページ数で、624 は `rental` 表の全ページ数と一致します。

上の 1 つ目、主キーで 1 行を引いた方は 3 ページで済んでいました。同じ表から 1 行を取り出すのに **208 分の 1** です。

### 表が小さければ全件走査で十分です

同じ全件走査でも、1000 行の `film` なら 64 ページ、0.08 ミリ秒で終わります。
51805 行の `rental` は 624 ページ、1.55 ミリ秒です。ページ数は約 10 倍で、時間も同じ桁で増えています。

この密度のまま 1000 万行になれば約 12 万ページです。全部メモリに載っていても
1.55 ミリ秒 × (1000 万 ÷ 51805) で 0.3 秒ほどかかる計算になります。ディスクから読むならさらに桁が変わります。
**全件走査の代償は表の大きさに比例して増えます**。

だから「索引が要るかどうか」は表の大きさで決まります。16 行の `category` に索引を足しても何も変わりません。

### 索引を作ってみる

Playground で次を実行してください。

```sql
CREATE INDEX tmp_rental_customer_id ON rental (customer_id);
EXPLAIN (ANALYZE, BUFFERS) SELECT * FROM rental WHERE customer_id = 148;
```

```
 Bitmap Heap Scan on rental  (cost=4.93..235.24 rows=83 width=56) (actual time=0.011..0.029 rows=76.00 loops=1)
   Recheck Cond: (customer_id = 148)
   Heap Blocks: exact=69
   Buffers: shared hit=71
   ->  Bitmap Index Scan on tmp_rental_customer_id  (cost=0.00..4.91 rows=83 width=0) (actual time=0.004..0.004 rows=76.00 loops=1)
         Index Cond: (customer_id = 148)
         Index Searches: 1
         Buffers: shared hit=2
 Execution Time: 0.036 ms
```

読んだページは 624 から 71 に減りました。約 9 分の 1 です。
時間は 1.550 ミリ秒から 0.036 ミリ秒で、こちらは約 43 分の 1 になりました。
ページ数より時間の減り方が大きいのは、全件走査では 51729 行を 1 行ずつ条件に当てはめる手間もかかっていたからです。
`Bitmap Heap Scan` という新しい名前が出ていますが、走査の種類は第 4 節でまとめて扱います。

### 落とし穴 — `CREATE INDEX` は書き込みを止めます

`CREATE INDEX` は対象の表に `SHARE` ロックを取ります。その間、その表への `INSERT`・`UPDATE`・`DELETE` は
索引ができあがるまで待たされます（読み取りは止まりません）。`rental` くらいの表なら一瞬ですが、
数千万行の表では数分から数十分かかります。動いているシステムの表に索引を足すときは
`CREATE INDEX CONCURRENTLY` を使ってください。書き込みを止めずに作れる代わりに、
表を 2 回走査するので時間はかかり、途中で失敗すると使えない索引が残ります
（`pg_index.indisvalid` が false になるので、見つけて `DROP INDEX` します）。
`DROP INDEX` も同じく書き込みを止めるので、`DROP INDEX CONCURRENTLY` があります。
どちらの `CONCURRENTLY` も、トランザクションの中では実行できません。

実験が終わったら消してください。

```sql
DROP INDEX tmp_rental_customer_id;
```

索引は魔法ではありません。索引とは「列の値を並べ替えて別に持っておく表」です。
本の巻末の索引と同じで、作るのに時間がかかり、場所を取り、本文を書き換えるたびに直す必要があります。
その代償は第 8 節で数えます。

```quiz
id: seq-scan-rowcount
type: predict
sql: SELECT count(*) FROM rental WHERE customer_id = 148;
question: |
  さきほどの計画には `rows=83`（見積り）と `Rows Removed by Filter: 51729` が出ていました。
  この問い合わせは実際には何行返すでしょうか。
choices: ["76", "83", "624", "51805"]
answer: 0
explain: |
  76 行です。83 はプランナの **見積り** で、実測ではありません。
  624 は読んだページ数、51805 は表全体の行数です。
  見積りと実測が別物であることは、この章でいちばん大事な区別です。
  この 2 つを並べて見る方法を次の 2 つの節で扱います。
```

```quiz
id: seq-scan-meaning
type: choice
question: |
  `Seq Scan on rental ... Rows Removed by Filter: 51729` は何が起きたことを表していますか。
choices:
  - 表を全部読み、条件に合わない 51729 行を読んだ後で捨てた
  - 索引を使って 51729 行を飛ばした
  - 51729 行がディスクに無く、読み込みに失敗した
  - 51729 行が他のトランザクションに書き換えられていた
answer: 0
explain: |
  `Filter` は「読んでから捨てる条件」です。捨てるためにはまず読む必要があります。
  索引で飛ばした行はそもそも読まないので、この行数には出てきません。
  索引が効いているときに出るのは `Index Cond`（索引で絞る条件）の方です。
  この 2 つのどちらに条件が書かれているかで、索引が効いているかどうかが分かります。
```

## EXPLAIN — 計画はツリー

`EXPLAIN` を SQL の前に付けると、PostgreSQL が「どう実行するつもりか」を教えてくれます。実行はしません。

```sql
EXPLAIN
SELECT c.last_name, count(*)
FROM rental r
JOIN customer c ON c.customer_id = r.customer_id
WHERE r.return_date IS NULL
GROUP BY c.last_name;
```

```
 GroupAggregate  (cost=1206.74..1210.98 rows=242 width=15)
   Group Key: c.last_name
   ->  Sort  (cost=1206.74..1207.35 rows=242 width=7)
         Sort Key: c.last_name
         ->  Hash Join  (cost=54.48..1197.16 rows=242 width=7)
               Hash Cond: (r.customer_id = c.customer_id)
               ->  Seq Scan on rental r  (cost=0.00..1142.05 rows=242 width=4)
                     Filter: (return_date IS NULL)
               ->  Hash  (cost=41.99..41.99 rows=999 width=11)
                     ->  Seq Scan on customer c  (cost=0.00..41.99 rows=999 width=11)
```

読み方の決まりは 2 つだけです。

- **これはツリーです**。`->` の字下げが親子関係を表します。1 つのノードの子は、その 1 段深い `->` です。
- **内側から外側へ実行されます**。いちばん深いところにある `Seq Scan` が最初に動き、
  その行が親に渡り、最後にいちばん上の `GroupAggregate` が結果を返します。

上の例なら、`rental` を全件走査して未返却の行を拾い、`customer` から作ったハッシュ表と突き合わせ、
`last_name` で並べ替えて、グループごとに数えています。

Playground の `EXPLAIN する` ボタンを押すと、この入れ子が折りたためるツリーになって出ます。

### 括弧の中の 4 つの数

各ノードには `(cost=0.00..1142.05 rows=242 width=4)` のような数が付きます。

| 数 | 意味 |
|---|---|
| `cost=` の左の数 | **開始コスト**。最初の 1 行を返せるようになるまでの見積り |
| `cost=` の右の数 | **総コスト**。全部の行を返し終わるまでの見積り |
| `rows=` | このノードが返すと **見積もった** 行数 |
| `width=` | 1 行あたりの平均バイト数の見積り |

コストに単位はありません。「1 ページを順に読む手間」を 1.0 とした相対値です。
プランナは候補の計画をいくつも作り、この総コストがいちばん小さいものを選びます。

開始コストが効いてくるのは `LIMIT` があるときです。`Seq Scan` の開始コストは 0.00 で、
1 行目はすぐ出ます。一方 `Sort` は全部並べ替えるまで 1 行も返せないので、開始コストが総コストとほぼ同じになります。
`LIMIT 10` を付けたとき、プランナは開始コストの小さい計画を好みます。

### コストは実際に計算できます

コストは魔法の数ではありません。全件走査なら、次の 3 つを足しただけです。

- 表のページ数 × `seq_page_cost`（既定 1.0）
- 表の行数 × `cpu_tuple_cost`（既定 0.01）
- 表の行数 × `cpu_operator_cost`（既定 0.0025）× `WHERE` の条件式に出てくる演算子の数

ページ数と行数は `pg_class` から読めます。

```sql
SELECT relname, relpages, reltuples::bigint
FROM pg_class
WHERE relnamespace = 'public'::regnamespace AND relname IN ('rental', 'customer');
```

```
 relname  | relpages | reltuples
----------+----------+-----------
 customer |       32 |       999
 rental   |      624 |     51805
```

`rental` は 624 ページ、51805 行です。3 つの例で確かめます。

| 条件 | 計算 | 計画のコスト |
|---|---|---:|
| 条件なし | 624 + 518.05 | 1142.05 |
| `return_date IS NULL` | 624 + 518.05 | 1142.05 |
| `customer_id = 148` | 624 + 518.05 + 51805 × 0.0025 | 1271.56 |

2 行目と 3 行目の違いが 3 つ目の項です。`customer_id = 148` には `=` という演算子が 1 つあるので、
51805 行ぶんの評価費用 129.51 が足されます。`IS NULL` は演算子ではなく `NullTest` という別物なので、
何も足されません。第 1 節に出てきた `cost=0.00..1271.56` は、これで初めて説明が付きます。

`customer` なら 32 + 9.99 = 41.99 で、こちらも計画の数と一致します。
なお条件式が関数を呼ぶときは、その関数のコスト（`pg_proc.procost`）も同じように足されます。

つまり **プランナは表の実物ではなく、記録されたページ数と行数を見て計算しています**。
この記録が実物とずれると、計算も間違います。それが第 3 節の主題です。

```quiz
id: cost-two-numbers
type: choice
question: |
  `Sort  (cost=1206.74..1207.35 rows=242 width=7)` の `1206.74` は何を表していますか。
choices:
  - 最初の 1 行を返せるようになるまでの見積りコスト
  - 全部の行を返し終わるまでの見積りコスト
  - 実際にかかったミリ秒
  - 並べ替えに使ったメモリのキロバイト数
answer: 0
explain: |
  左が開始コスト、右が総コストです。`Sort` は全部の行を読んで並べ替えるまで
  1 行も返せないので、開始コストが総コストのすぐ手前まで来ています。
  これが `Seq Scan` との大きな違いで、`LIMIT` を付けたときの計画の選ばれ方に効いてきます。
  ミリ秒は `EXPLAIN` だけでは出ません。`ANALYZE` を付けたときに `actual time` として出ます。
```

```quiz
id: plan-tree-order
type: choice
question: |
  第 2 節の計画で、いちばん最初に動くノードはどれですか。
choices:
  - いちばん深いところにある `Seq Scan on customer c`
  - いちばん上にある `GroupAggregate`
  - 真ん中にある `Hash Join`
  - "`EXPLAIN` の出力は実行順に上から並んでいるので、順番は決まっていない"
answer: 0
explain: |
  計画はツリーで、実行は葉から根へ向かいます。字下げがいちばん深いノードが最初に動きます。
  いちばん上の `GroupAggregate` は、子から行を受け取り終わるまで何も返せません。
  出力の並びは実行順ではなく、親子関係を字下げで表したものです。
  ただし `Hash Join` は、先に `Hash`（右の子）を作ってから左の子を流します。
  左右のどちらが先かはノードの種類で決まるので、そこは第 5 節で扱います。
```

## 見積りと実測を突き合わせる

`EXPLAIN` だけでは見積りしか出ません。`ANALYZE` を付けると **実際に実行して**、実測値を並べて出してくれます。

```sql
EXPLAIN (ANALYZE, BUFFERS)
SELECT rental_id FROM rental
WHERE rental_date >= '2026-07-01' AND return_date >= '2026-07-01';
```

```
 Bitmap Heap Scan on rental  (cost=17.66..682.79 rows=11 width=4) (actual time=0.062..0.163 rows=645.00 loops=1)
   Recheck Cond: (rental_date >= '2026-07-01 00:00:00+00'::timestamp with time zone)
   Filter: (return_date >= '2026-07-01 00:00:00+00'::timestamp with time zone)
   Rows Removed by Filter: 58
   Heap Blocks: exact=10
   Buffers: shared hit=14
   ->  Bitmap Index Scan on idx_unq_rental_rental_date_inventory_id_customer_id  (cost=0.00..17.65 rows=715 width=0) (actual time=0.035..0.035 rows=703.00 loops=1)
         Index Cond: (rental_date >= '2026-07-01 00:00:00+00'::timestamp with time zone)
         Index Searches: 1
         Buffers: shared hit=4
 Execution Time: 0.217 ms
```

見るべき場所は 3 つです。

- `rows=11`（見積り）と `actual ... rows=645.00`（実測）。**約 59 倍ずれています**。
- `loops=1`。このノードが何回動いたか。`actual rows` は **1 回あたりの平均** なので、
  ループが 100 回なら実際の合計行数は 100 倍です。ここを読み違えると原因を見失います。
- `Buffers: shared hit=14`。読んだページ数です。

Playground でこの問い合わせを `ANALYZE を付ける` にチェックを入れて `EXPLAIN する` と、
ずれの大きいノードに **⚠ 見積りが 58.6 倍ずれ** という印が付きます。見積りと実測が 10 倍以上離れたノードに付く印です。

### ずれがなぜ困るのか

プランナは見積りだけを頼りに計画を選びます。`rows=11` と信じたなら、
「11 行なら相手の表を 11 回引き直せばいい」と考えて Nested Loop を選ぶかもしれません。
実際には 645 行なので、645 回引き直すことになります。
**ずれているノードそのものが遅いとは限りません。ずれが原因で、その上のノードの選び方が間違うのです。**

ですから、遅い問い合わせを調べるときはこの順で見ます。

1. ⚠ の付いたノード（見積りが外れている場所）を探す
2. そこから上のノードで、時間を食っているものを探す
3. ずれの原因を潰す

### BUFFERS — 何ページ読んだか

`BUFFERS` は読んだページ数を出します。1 ページは 8 キロバイトです。

| 表示 | 意味 |
|---|---|
| `shared hit` | 共有バッファ（メモリ上のキャッシュ）に載っていて、そこから読めたページ数 |
| `shared read` | メモリに無く、OS に読みに行ったページ数 |
| `shared dirtied` | この問い合わせが書き換えたページ数 |

時間は機械の忙しさで揺れますが、**ページ数はほぼ揺れません**。
「速くなったか」を判断するときは、時間より `Buffers` を見た方が確実です。

Playground のツリーには `ディスクから読んだブロック数` が出ます。
`shared hit` を含む行全体を見たいときは、ツリーの下の
`文字の実行計画` を開いてください。`EXPLAIN` の出力がそのまま入っています。

### ずれはどこから来るのか — 統計情報

さきほどのずれの原因は、はっきりしています。プランナは 2 つの条件を **独立だと仮定して掛け算した** のです。

- `rental_date >= '2026-07-01'` に当てはまるのは 703 行（全体の 1.36 %）
- `return_date >= '2026-07-01'` に当てはまるのは 779 行（全体の 1.50 %）
- 独立なら 51805 × 0.0136 × 0.0150 = 約 11 行

実際には 645 行です。借りた日が新しければ返した日も新しいという当たり前の相関を、
プランナは知りません。**列ごとの統計は持っていますが、列と列の関係は持っていない** からです。

プランナが持っている統計は `pg_stats` で見られます。

```sql
SELECT attname, n_distinct, most_common_vals, most_common_freqs
FROM pg_stats
WHERE schemaname = 'public' AND tablename = 'film' AND attname = 'rating';
```

```
 attname | n_distinct |   most_common_vals   |       most_common_freqs
---------+------------+----------------------+--------------------------------
 rating  |          5 | {PG-13,NC-17,R,PG,G} | {0.223,0.21,0.195,0.194,0.178}
```

`rating` の値は 5 種類で、`PG-13` は全体の 22.3 % を占める、という記録です。
`WHERE rating = 'PG-13'` の見積り行数は 1000 × 0.223 = 223 行になります。実際に数えても 223 行です。

この記録は `ANALYZE` コマンドで更新されます（`EXPLAIN ANALYZE` の `ANALYZE` とは別物です）。
普段は autovacuum が自動で走らせています。

### 落とし穴 — 入れたばかりの表には統計がありません

Playground で試せます。10 万行の表を作り、`ANALYZE` の前と後で見積りを比べます。

```sql
CREATE TABLE lab.stat_demo (id integer, kind text);
INSERT INTO lab.stat_demo
SELECT g, CASE WHEN g % 10 = 0 THEN 'rare' ELSE 'common' END
FROM generate_series(1, 100000) AS g;

EXPLAIN ANALYZE SELECT * FROM lab.stat_demo WHERE kind = 'common';
ANALYZE lab.stat_demo;
EXPLAIN ANALYZE SELECT * FROM lab.stat_demo WHERE kind = 'common';
```

`ANALYZE` の前は `rows=344`、実測は `rows=90000.00` でした。**262 倍のずれ** です。
`ANALYZE` を 1 回走らせると見積りは `rows=90083` になり、ほぼ当たります。
統計は標本調査なので、走らせるたびに数百行ぶんは変わります。

大量の更新をしたら `ANALYZE` を走らせる。これが計画を狂わせないための最低限の手当てです。

```sql
DROP TABLE lab.stat_demo;
```

```quiz
id: estimate-vs-actual
type: predict
sql: SELECT count(*) FROM rental WHERE rental_date >= '2026-07-01' AND return_date >= '2026-07-01';
question: |
  プランナは `rows=11` と見積もりました。実際は何行でしょうか。
choices: ["11", "58", "645", "703"]
answer: 2
explain: |
  645 行です。11 は独立を仮定した掛け算の結果で、実測とは 59 倍離れています。
  703 は `rental_date` の条件だけに当てはまる行数、58 は `Filter` で捨てられた行数でした。
  703 − 58 = 645 という関係が計画の中に出ています。
  計画の数字どうしがこうしてつながっていることに気づくと、計画が読めるようになります。
```

```quiz
id: buffers-facts
type: multi
question: |
  `EXPLAIN (ANALYZE, BUFFERS)` の読み方として正しいものをすべて選んでください。
choices:
  - shared hit はメモリ上のキャッシュから読めたページ数である
  - 時間よりページ数の方が、実行するたびの揺れが小さい
  - loops が 2 以上のとき、actual rows は 1 回あたりの平均である
  - ANALYZE を付けると実行計画を立てるだけで、問い合わせは実行されない
answer: [0, 1, 2]
explain: |
  最後だけ違います。`ANALYZE` は **実際に実行して** 実測値を取ります。
  `UPDATE` や `DELETE` に付ければ本当に書き換わるので、その点だけ注意してください
  （Playground の EXPLAIN は api 側で巻き戻すので、この環境では安全です）。
  loops の平均は読み違えやすい場所です。ループ 100 回で actual rows が 5 なら、
  そのノードは合計 500 行を返しています。
```

## どう読むかを選ぶ — 走査の 4 種類

表から行を取り出す方法は 4 つあります。どれが選ばれるかは **どれだけの割合の行を取るか（選択率）** で決まります。

| 走査 | 何をするか | いつ選ばれるか |
|---|---|---|
| `Seq Scan` | 表を頭から最後まで読む | 索引が無いとき。表が小さいとき。大半の行を取るとき |
| `Index Scan` | 索引をたどり、見つけた行を 1 つずつ表から読む | 取る行がごく少ないとき |
| `Index Only Scan` | 索引の中だけで答えが揃うので表を読まない | ほしい列が全部索引に入っているとき |
| `Bitmap Heap Scan` | 索引で「どのページに用があるか」を先にまとめ、ページ順に読む | 取る行が中くらいのとき |

同じ `rental` 表・同じ索引で、条件を変えるだけで 3 通りに変わります。Playground で試してください。

```sql
CREATE INDEX tmp_rental_customer_id ON rental (customer_id);
```

```sql
EXPLAIN (ANALYZE, BUFFERS) SELECT * FROM rental WHERE customer_id = 148;
```

**76 行（0.15 %）を取る** → `Bitmap Heap Scan`。索引で当たりを付け、71 ページ読みます。
計画は第 1 節に載せたものと同じです。

```sql
EXPLAIN (ANALYZE, BUFFERS) SELECT customer_id FROM rental WHERE customer_id BETWEEN 1 AND 5;
```

**364 行を取るが、ほしい列が `customer_id` だけ** → `Index Only Scan`。表を 1 ページも読まず 3 ページで終わります。

```
 Index Only Scan using tmp_rental_customer_id on rental  (cost=0.29..62.84 rows=291 width=4) (actual time=0.002..0.017 rows=364.00 loops=1)
   Index Cond: ((customer_id >= 1) AND (customer_id <= 5))
   Heap Fetches: 0
   Index Searches: 1
   Buffers: shared hit=3
 Execution Time: 0.036 ms
```

```sql
EXPLAIN (ANALYZE, BUFFERS) SELECT * FROM rental WHERE customer_id < 900;
```

**49646 行（95.8 %）を取る** → `Seq Scan`。索引があっても使いません。

```
 Seq Scan on rental  (cost=0.00..1271.56 rows=49545 width=56) (actual time=0.003..3.130 rows=49646.00 loops=1)
   Filter: (customer_id < 900)
   Rows Removed by Filter: 2159
   Buffers: shared hit=624
 Execution Time: 4.779 ms
```

```sql
DROP INDEX tmp_rental_customer_id;
```

最後が大事なところです。**大半の行を取るなら、索引は邪魔になります。**
索引経由で表を読むと、行が入っているページをあちこち飛びながら読むことになります。
ほぼ全部読むと分かっているなら、頭から順に読んだ方が速いのです。
プランナはこれを `random_page_cost`（既定 4.0）と `seq_page_cost`（既定 1.0）の差として計算しています。

### Index Only Scan の条件

`Index Only Scan` は表を読みません。ただし条件があります。

- `SELECT`・`WHERE`・`ORDER BY` に出てくる列が、**全部その索引に入っている** こと
- その行が「全員から見える」と分かっていること

1 つ目のために、索引は `CREATE INDEX 名前 ON 表 (列1, 列2)` のように 2 列以上まとめて作れます。
並び順の意味は第 7 節で扱いますが、**足りない列が 1 つでもあれば表を読みに行く** ことはここで押さえてください。

2 つ目は PostgreSQL 特有です。索引には行が有効かどうかの情報が入っていないので、
最近書き換えられたページについては結局表を見に行きます。その回数が `Heap Fetches` です。
上の例は `Heap Fetches: 0` なので、完全に索引だけで済んでいます。
ここが大きい数になっているときは `VACUUM` が追いついていません。

### Bitmap Heap Scan の Recheck Cond

`Bitmap Heap Scan` には `Recheck Cond` が出ます。
まとめた情報は行が多いとページ単位に粗くなることがあり、そのときは
「このページのどこかに用がある」としか分かりません。だから読んだ後にもう一度条件を確かめます。
条件が 2 回書いてあるのは間違いではありません。

```quiz
id: selectivity-count
type: predict
sql: SELECT count(*) FROM rental WHERE customer_id < 900;
question: |
  `rental` は 51805 行です。`customer_id < 900` に当てはまるのは何行でしょうか。
  この行数を見れば、プランナが索引を使わなかった理由が分かります。
choices: ["900", "2159", "49646", "51805"]
answer: 2
explain: |
  49646 行、全体の 95.8 % です。2159 は条件から外れた行数でした。
  ほぼ全部を取るのに索引をたどると、表のページを飛び飛びに読むことになり、かえって遅くなります。
  だからプランナは索引を無視して `Seq Scan` を選びました。これは正しい判断です。
  「索引を作ったのに使われない」と言うとき、まずこの選択率を疑ってください。
```

```quiz
id: index-only-condition
type: choice
question: |
  `rental (customer_id)` の索引を 1 本だけ作りました。
  次のうち、**この索引だけで** `Index Only Scan` になりうるのはどれですか。
choices:
  - "`SELECT count(*) FROM rental WHERE customer_id = 148`"
  - "`SELECT * FROM rental WHERE customer_id = 148`"
  - "`SELECT rental_date FROM rental WHERE customer_id = 148`"
  - "`SELECT customer_id FROM rental WHERE customer_id = 148 AND staff_id = 1`"
answer: 0
explain: |
  `Index Only Scan` は「出てくる列が全部その索引に入っている」ときだけ使えます。
  `count(*)` は列の中身を要らないので、索引だけで数えられます。
  2 番目は全列、3 番目は `rental_date`、4 番目は `WHERE` の `staff_id` が索引に入っていないので、
  どれも表を読む必要があります。実際に試すと 2・3・4 は `Bitmap Heap Scan` になります。
  なお `rental` には元から別の索引もあるので、他の問い合わせが別の索引で
  `Index Only Scan` になることはあります。ここで問うているのは、この索引 1 本で足りるかどうかです。
```

## どうつなぐかを選ぶ — 結合の 3 種類

表を 2 つつなぐ方法も 3 つあります。第 3 章で書いた `JOIN` が、実際にはこのどれかになっています。

| 結合 | 何をするか | いつ選ばれるか |
|---|---|---|
| `Nested Loop` | 外側の 1 行ごとに、内側を引き直す | 外側が少なく、内側を索引で引けるとき |
| `Hash Join` | 片方でハッシュ表を作り、もう片方を 1 回流して突き合わせる | 大きい表どうしを等値でつなぐとき |
| `Merge Join` | 両側を同じ順に並べてから、前から突き合わせる | 両側が既に並んでいるとき。範囲の比較にも使える |

### Nested Loop

```sql
EXPLAIN (ANALYZE, BUFFERS)
SELECT f.title, r.rental_date
FROM film f
JOIN inventory i ON i.film_id = f.film_id
JOIN rental r ON r.inventory_id = i.inventory_id
WHERE f.title = 'ACADEMY DINOSAUR';
```

```
 Nested Loop  (cost=13.46..41.19 rows=57 width=23) (actual time=0.116..0.270 rows=81.00 loops=1)
   Buffers: shared hit=110
   ->  Nested Loop  (cost=13.17..35.18 rows=5 width=19) (actual rows=8.00 loops=1)
         ->  Index Scan using idx_title on film f  (cost=0.28..8.29 rows=1 width=19) (actual rows=1.00 loops=1)
               Index Cond: (title = 'ACADEMY DINOSAUR'::text)
         ->  Bitmap Heap Scan on inventory i  (cost=12.89..26.83 rows=5 width=8) (actual rows=8.00 loops=1)
   ->  Index Scan using idx_fk_inventory_id on rental r  (cost=0.29..1.09 rows=11 width=12) (actual rows=10.12 loops=8)
         Index Cond: (inventory_id = i.inventory_id)
 Execution Time: 0.341 ms
```

いちばん下の `Index Scan` に `loops=8` が付いています。在庫 8 本それぞれについて `rental` を引き直しました。
1 回あたり平均 10.12 行なので、合計はおよそ 81 行です。
**外側が 8 行しかないから成り立つ計画** です。外側が 5 万行あればこれは 5 万回の引き直しになります。

### Hash Join

```sql
EXPLAIN (ANALYZE, BUFFERS)
SELECT f.title, fa.actor_id
FROM film f JOIN film_actor fa ON fa.film_id = f.film_id;
```

```
 Hash Join  (cost=86.50..185.51 rows=5462 width=19) (actual time=0.164..1.079 rows=5462.00 loops=1)
   Hash Cond: (fa.film_id = f.film_id)
   Buffers: shared hit=94
   ->  Seq Scan on film_actor fa  (cost=0.00..84.62 rows=5462 width=8) (actual rows=5462.00 loops=1)
   ->  Hash  (cost=74.00..74.00 rows=1000 width=19) (actual rows=1000.00 loops=1)
         Buckets: 1024  Batches: 1  Memory Usage: 60kB
         ->  Seq Scan on film f  (cost=0.00..74.00 rows=1000 width=19) (actual rows=1000.00 loops=1)
 Execution Time: 1.284 ms
```

小さい方（`film` 1000 行）でハッシュ表を作り、大きい方を 1 回流します。
`Batches: 1` はハッシュ表がメモリに収まったという意味です。
ここが 2 以上になったら `work_mem` に収まらず一時ファイルを使っています。遅くなる典型です。

### Merge Join

両側が索引で既に並んでいるなら、並べ替え無しで前から突き合わせられます。
ただし **プランナが自分から選ぶことはめったにありません**。上と同じ結合に `ORDER BY` を足すと出てきます。

```sql
EXPLAIN (ANALYZE, BUFFERS)
SELECT f.title, fa.actor_id
FROM film f JOIN film_actor fa ON fa.film_id = f.film_id
ORDER BY f.film_id;
```

```
 Merge Join  (cost=0.56..422.25 rows=5462 width=23) (actual time=0.018..1.987 rows=5462.00 loops=1)
   Merge Cond: (f.film_id = fa.film_id)
   Buffers: shared hit=5194
   ->  Index Scan using film_pkey on film f  (cost=0.28..105.30 rows=1000 width=19) (actual rows=1000.00 loops=1)
   ->  Index Scan using idx_fk_film_id on film_actor fa  (cost=0.28..246.17 rows=5462 width=8) (actual rows=5462.00 loops=1)
 Execution Time: 2.219 ms
```

ここで `Buffers` を見比べてください。`Hash Join` は 94 ページ、`Merge Join` は 5194 ページです。
**同じ結果を出すのに 55 倍のページを読んでいます。**
索引をたどると表のページを飛び飛びに読むことになるからで、第 4 節で見たのと同じ理屈です。
`Merge Join` が得になるのは、並べ替えを別に用意すると高くつくときや、
片側だけを少し読めば済むときです。「両側が索引で並んでいるなら Merge Join が速い」とは限りません。

### 見積りが外れると、この選択が壊れます

第 3 節の話がここでつながります。外側の行数を 11 行と見積もって `Nested Loop` を選んだのに、
実際は 645 行だったとします。内側を 645 回引き直すことになり、`Hash Join` の何十倍も時間がかかります。
**結合が遅いときは、結合ノードそのものではなく、その下のノードの見積りを疑ってください。**

```quiz
id: nested-loop-conditions
type: multi
question: |
  プランナが `Nested Loop` を選びやすいのはどういうときですか。当てはまるものをすべて選んでください。
choices:
  - 外側のノードが返す行数が少ないと見積もられている
  - 内側の表を索引で 1 行ずつ引ける
  - 両側とも数万行あり、等値でつなぐ
  - 内側に索引が無く、毎回全件走査になる
answer: [0, 1]
explain: |
  `Nested Loop` は「外側の行数 × 内側 1 回分の費用」で効きます。
  だから外側が少なく、内側が索引で安く引けるときに強くなります。
  3 番目は `Hash Join` の出番です。ハッシュ表を 1 回作れば、あとは 1 回流すだけで済みます。
  4 番目は最悪の組み合わせで、プランナはこれを避けようとします。
  それでも選ばれてしまうときは、外側の見積りが小さすぎることを疑ってください。
```

## 索引の種類を選ぶ

`CREATE INDEX` は既定で **B-tree** を作ります。ほとんどの場合これで正解です。
ただし B-tree が使えない問い合わせがあり、そのために別の種類があります。

| 種類 | 使える演算 | 向いているもの |
|---|---|---|
| B-tree | `=` `<` `<=` `>` `>=` `BETWEEN` `IN`、前方一致 `LIKE`、`ORDER BY` | 既定。数値・日付・文字列のふつうの検索 |
| GIN | `@>` `?` `@@` など、1 つの値が複数の要素を含む型の検索 | 配列、`jsonb`、全文検索、`pg_trgm` による部分一致 |
| GiST | 重なり・近さ・範囲の比較 | 範囲型、地理データ、全文検索 |
| BRIN | `<` `>` などの範囲。ただし並びと物理配置に相関がある列だけ | 追記しかしない巨大な表の日時列 |
| Hash | `=` だけ | 実質的に出番はない。下の「Hash」を読んでください |

### GIN — 1 つの値の中を探す

`film.special_features` は `text[]`、`film.fulltext` は `tsvector` です。
どちらも「1 つの値の中に複数の要素が入っている」型で、B-tree では中身を探せません。GIN は中身を索引にします。

分かりやすいのは部分一致の検索です。`title LIKE '%DINOSAUR'` は B-tree では手も足も出ませんが、
`pg_trgm` 拡張が入っていれば、題名を 3 文字ずつに刻んだ GIN 索引で引けます。

```sql
CREATE INDEX tmp_film_title_trgm ON film USING gin (title gin_trgm_ops);
EXPLAIN (ANALYZE, BUFFERS) SELECT title FROM film WHERE title LIKE '%DINOSAUR';
```

```
 Bitmap Heap Scan on film  (cost=64.94..68.95 rows=1 width=15) (actual time=0.013..0.014 rows=2.00 loops=1)
   Recheck Cond: (title ~~ '%DINOSAUR'::text)
   Rows Removed by Index Recheck: 1
   Heap Blocks: exact=3
   Buffers: shared hit=18
   ->  Bitmap Index Scan on tmp_film_title_trgm  (cost=0.00..64.94 rows=1 width=0) (actual time=0.009..0.009 rows=3.00 loops=1)
         Index Cond: (title ~~ '%DINOSAUR'::text)
         Index Searches: 1
         Buffers: shared hit=15
 Execution Time: 0.019 ms
```

索引が使われました。`Rows Removed by Index Recheck: 1` は、3 文字の断片だけでは判断しきれず
拾ってきた 1 行を、読んでから捨てたという意味です。GIN は当たりを付ける道具で、最後は必ず本文で確かめます。

```sql
DROP INDEX tmp_film_title_trgm;
```

### GiST — 重なりと近さ

GiST は「ぴったり一致」ではなく「重なっているか」「近いか」を扱います。
`daterange` のような範囲型で「この期間と重なる予約」を探したり、地理データで「この点に近い店」を探したりする索引です。
この環境では `film.fulltext` に GiST 索引が付いています（`film_fulltext_idx`）。

全文検索は GIN と GiST のどちらでも作れます。
**GIN は検索が速く作るのが遅い、GiST は作るのが速く検索が遅い** 、と覚えてください。
読む方が圧倒的に多いなら GIN です。

### BRIN — 並びと相関のある巨大な表

BRIN は値そのものではなく、**ページのまとまりごとの最小値と最大値** だけを持ちます。
`rental.rental_date` のように「新しい行ほど後ろのページにある」列なら、
「このページ範囲は 2024 年 3 月から 4 月」という記録だけで大半を飛ばせます。

代償は精度、利点は大きさです。同じ列に 2 種類作って比べます。

```sql
CREATE INDEX tmp_rd_btree ON rental (rental_date);
CREATE INDEX tmp_rd_brin ON rental USING brin (rental_date);
SELECT pg_size_pretty(pg_relation_size('tmp_rd_btree')) AS btree,
       pg_size_pretty(pg_relation_size('tmp_rd_brin'))  AS brin;
DROP INDEX tmp_rd_btree, tmp_rd_brin;
```

```
  btree  | brin
---------+-------
 1152 kB | 24 kB
```

**48 分の 1** です。数億行のログ表のように、B-tree だと索引が数十ギガバイトになってしまう場面で使います。
逆に、値がページにばらばらに散っている列では効きません。
相関は `pg_stats.correlation` で確かめられます。1.0 か −1.0 に近いほど BRIN 向きです。

```sql
SELECT attname, correlation FROM pg_stats
WHERE tablename = 'rental' AND attname IN ('rental_date', 'inventory_id');
```

`rental_date` は 0.998、`inventory_id` は −0.010 でした。前者は BRIN 向き、後者は向きません。

### Hash — ほとんど出番はありません

Hash 索引は `=` しか扱えず、`ORDER BY` にも使えません。B-tree も `=` は得意です。
`rental.customer_id` に両方作って大きさを比べます。

```sql
CREATE INDEX tmp_c_hash ON rental USING hash (customer_id);
CREATE INDEX tmp_c_btree ON rental (customer_id);
SELECT pg_size_pretty(pg_relation_size('tmp_c_hash'))  AS hash,
       pg_size_pretty(pg_relation_size('tmp_c_btree')) AS btree;
DROP INDEX tmp_c_hash, tmp_c_btree;
```

```
  hash   | btree
---------+--------
 2144 kB | 376 kB
```

この列では Hash の方が 5.7 倍大きく、できることは少ないという結果でした。
**Hash 索引を選ぶ理由はほぼありません。** 上の表に載せたのは、計画の中で見かけたときに
「`=` 専用の索引だ」と分かるようにするためです。

```quiz
id: index-type-choice
type: choice
question: |
  `film.special_features` は `text[]` です。
  「`Trailers` を含む作品」を探す `WHERE special_features @> ARRAY['Trailers']` を
  索引で絞り込めるようにするなら、どの種類を選びますか。
choices:
  - GIN
  - B-tree
  - BRIN
  - Hash
answer: 0
explain: |
  GIN です。配列の「中に含むか」を索引にできるのは GIN だけです。
  B-tree は配列全体を 1 つの値として並べるので、`= ARRAY['Trailers','Deleted Scenes']` のような
  完全一致にしか使えません。
  BRIN はページごとの最小・最大しか持たないので、含むかどうかは判断できません。
  Hash は `=` 専用です。
  なおこのデータでは、`Trailers` を含む作品が 1000 本中 535 本もあります。
  GIN 索引を作っても、選択率が悪いのでプランナは `Seq Scan` を選びます。
  「その種類で絞れるか」と「絞った方が速いか」は別の話です。
```

## 索引を効かせる — 列の順番・部分索引・式索引

索引は作れば効くというものではありません。効かせ方が 3 つあります。

### 複合索引は列の順番が大事です

2 列以上の索引を作ると、**1 列目で並べ、値が同じものの中を 2 列目で並べます**。
だから 1 列目が条件にあるときがいちばん速く、2 列目だけが条件にあるときは事情が変わります。

同じ問い合わせを、先頭列の違う 3 つの索引で試します。どれも `customer_id` は入っています。
Playground で 1 本ずつ作って試し、その都度消してください。

```sql
CREATE INDEX tmp_i1 ON rental (customer_id, rental_date);
EXPLAIN (ANALYZE, BUFFERS) SELECT count(*) FROM rental WHERE customer_id = 148;
DROP INDEX tmp_i1;

CREATE INDEX tmp_i2 ON rental (staff_id, customer_id);
EXPLAIN (ANALYZE, BUFFERS) SELECT count(*) FROM rental WHERE customer_id = 148;
DROP INDEX tmp_i2;

CREATE INDEX tmp_i3 ON rental (inventory_id, customer_id);
EXPLAIN (ANALYZE, BUFFERS) SELECT count(*) FROM rental WHERE customer_id = 148;
DROP INDEX tmp_i3;
```

| 作った索引 | 先頭列の値の種類 | `Index Searches` | 読んだページ | コスト |
|---|---:|---:|---:|---:|
| `(customer_id, rental_date)` | 997 種類（先頭が条件の列） | 1 | 3 | 25.18 |
| `(staff_id, customer_id)` | 2 種類 | 4 | 9 | 32.09 |
| `(inventory_id, customer_id)` | 4581 種類 | 1 | 144 | 985.66 |

値の種類は `SELECT count(DISTINCT staff_id) FROM rental;` のように数えた実測です。
プランナが見ているのは `pg_stats.n_distinct` に記録された **見積り** の方で、
`customer_id` はそこでは 993 と記録されています。実測 997 との差がこの節の判断を変えることはありません。

3 つとも計画は `Index Only Scan` になりましたが、中身がまるで違います。

真ん中が PostgreSQL 18 で入った **skip scan** です。
先頭列 `staff_id` の値が 2 種類しか無いと分かっているので、
「`staff_id = 1` の中で `customer_id = 148` を探す」「`staff_id = 2` の中で探す」と繰り返して答えを出しました。

`Index Searches: 4` は、この繰り返しに前後の 2 回を足した数です。
先頭列の値 1 つにつき 1 回探し、その前に「最初の値はどれか」を見つける探索、
最後に「次の値はもう無い」と確かめる探索が 1 回ずつ入ります。だから **先頭列の種類 + 2** になります。
Playground で確かめられます。

```sql
CREATE TABLE lab.skip_demo (lead_col integer, target integer);
INSERT INTO lab.skip_demo SELECT g % 3, g FROM generate_series(1, 50000) AS g;
CREATE INDEX ON lab.skip_demo (lead_col, target);
ANALYZE lab.skip_demo;
EXPLAIN (ANALYZE, BUFFERS) SELECT count(*) FROM lab.skip_demo WHERE target = 12345;
DROP TABLE lab.skip_demo;
```

先頭列が 3 種類なら `Index Searches: 5` になります。`g % 5` に変えると 7 です。

いちばん下の `(inventory_id, customer_id)` は同じ形なのに飛ばせていません。
先頭列が 4581 種類もあるので、飛ばしながら探す方が高くつくと判断し、索引を頭から全部読みました
（`Index Searches: 1`）。ページ数は 1 行目の 48 倍、コストは 39 倍です。

つまり **「先頭列を使わない条件では索引が効かない」は PostgreSQL 18 では正確ではありません。**
正しくはこうです。

- 先頭列が条件にあるのがいちばん速い
- 先頭列が無くても、その列の値の種類が少なければ skip scan で使える
- 先頭列の値の種類が多ければ、事実上使えない

**よく使う条件の列を先に置く**、という設計の指針は変わりません。

### 部分索引 — 一部の行だけを索引にする

`rental` の 51805 行のうち、未返却は 241 行しかありません。
「未返却を古い順に出す」画面のために 51805 行分の索引を作るのは無駄です。
`WHERE` を付けると、条件に合う行だけの索引になります。

```sql
EXPLAIN (ANALYZE, BUFFERS) SELECT count(*) FROM rental WHERE return_date IS NULL;
CREATE INDEX tmp_rental_unreturned ON rental (rental_date) WHERE return_date IS NULL;
EXPLAIN (ANALYZE, BUFFERS) SELECT count(*) FROM rental WHERE return_date IS NULL;
```

作る前は `Seq Scan` で 624 ページ、`Execution Time: 1.699 ms`。作った後はこうなりました。

```
 Aggregate  (cost=16.51..16.52 rows=1 width=8) (actual time=0.028..0.028 rows=1.00 loops=1)
   Buffers: shared hit=2
   ->  Index Only Scan using tmp_rental_unreturned on rental  (cost=0.14..15.91 rows=242 width=0) (actual time=0.003..0.015 rows=241.00 loops=1)
         Heap Fetches: 0
         Index Searches: 1
         Buffers: shared hit=2
 Execution Time: 0.033 ms
```

624 ページが 2 ページになりました。**312 分の 1** です。
時間も 1.699 ミリ秒から 0.033 ミリ秒になっていますが、当てにするのはページ数の方です。
索引の大きさは 16 kB です。`rental_date` の全行の B-tree は 1152 kB でしたから、**72 分の 1** で済んでいます。

```sql
DROP INDEX tmp_rental_unreturned;
```

部分索引が使われるのは、**問い合わせの条件が索引の `WHERE` を含んでいるとプランナが判断できるとき** だけです。
`WHERE return_date IS NULL` と書いた問い合わせには効きますが、`WHERE return_date > '2026-01-01'` には効きません。

### 式索引 — 計算した結果を索引にする

列に関数をかけると B-tree は使えません。`lower(title)` は `title` とは別の値だからです。

```sql
EXPLAIN (ANALYZE, BUFFERS) SELECT * FROM film WHERE lower(title) = 'academy dinosaur';
```

```
 Seq Scan on film  (cost=0.00..79.05 rows=5 width=402) (actual time=0.650..0.701 rows=1.00 loops=1)
   Filter: (lower(title) = 'academy dinosaur'::text)
   Rows Removed by Filter: 999
   Buffers: shared hit=64
 Execution Time: 0.732 ms
```

`idx_title` があるのに使えていません。式そのものを索引にすれば使えます。

```sql
CREATE INDEX tmp_film_lower_title ON film (lower(title));
EXPLAIN (ANALYZE, BUFFERS) SELECT * FROM film WHERE lower(title) = 'academy dinosaur';
```

```
 Bitmap Heap Scan on film  (cost=4.31..20.25 rows=5 width=402) (actual time=0.016..0.017 rows=1.00 loops=1)
   Recheck Cond: (lower(title) = 'academy dinosaur'::text)
   Heap Blocks: exact=1
   Buffers: shared hit=3
   ->  Bitmap Index Scan on tmp_film_lower_title  (cost=0.00..4.31 rows=5 width=0) (actual time=0.011..0.012 rows=1.00 loops=1)
         Index Cond: (lower(title) = 'academy dinosaur'::text)
         Index Searches: 1
 Execution Time: 0.024 ms
```

```sql
DROP INDEX tmp_film_lower_title;
```

式索引は、問い合わせに書いた式と **同じ形** のときだけ使われます。
`lower(title)` の索引は `upper(title)` には効きません。
また、式索引にできるのは結果が変わらない関数だけです。`date_trunc('month', rental_date)` のように
タイムゾーン設定で答えが変わる式は索引にできず、`ERROR: functions in index expression must be marked IMMUTABLE` になります。

```quiz
id: leading-column
type: choice
question: |
  `rental (staff_id, customer_id)` という索引があります。`staff_id` の値は 2 種類、
  `customer_id` の値は 997 種類です。
  `WHERE customer_id = 148` だけで絞る問い合わせはどうなりますか。
choices:
  - 索引は使えるが、先頭列の値ごとに探し直すので、先頭列が customer_id の索引より遅い
  - 先頭列が条件に無いので、索引はまったく使えない
  - 先頭列が条件に無くても、列の順番は結果に影響しない
  - 索引が壊れているとみなされ、エラーになる
answer: 0
explain: |
  PostgreSQL 18 の skip scan が働きます。先頭列が 2 種類しか無いので、
  その 2 つそれぞれの中を探し直せば答えが出ます。計画には `Index Searches: 4` と出ます。
  ただし先頭が `customer_id` の索引に比べると、読んだページは 3 倍、コストは 1.3 倍でした。
  先頭列の種類が数千あると、探し直しが高くつくのでこの手は使えなくなります。
  「よく絞る列を先に置く」という設計の指針は変わりません。
```

```quiz
id: partial-index-scope
type: choice
question: |
  `CREATE INDEX ... ON rental (rental_date) WHERE return_date IS NULL;` を作りました。
  この索引が使われるのはどの問い合わせですか。
choices:
  - "`SELECT ... FROM rental WHERE return_date IS NULL ORDER BY rental_date`"
  - "`SELECT ... FROM rental WHERE return_date > '2026-01-01' ORDER BY rental_date`"
  - "`SELECT ... FROM rental ORDER BY rental_date LIMIT 10`"
  - "`SELECT ... FROM rental WHERE rental_date IS NULL`"
answer: 0
explain: |
  部分索引には条件に合う行しか入っていません。
  ですからプランナが「この問い合わせは索引の条件の中に収まる」と判断できるときだけ使えます。
  2 番目と 3 番目は未返却以外の行も必要なので、この索引では答えが足りません。
  4 番目は `rental_date` が NULL の行を探していますが、この列は NOT NULL なので該当行はありません。
```

## 索引が効かない書き方と、索引の代償

最後に、現場でいちばんよく遭遇する 2 つを扱います。「作ったのに使われない」と「作りすぎて重い」です。

### 効かない書き方の 4 つの型

**1. 列に関数や計算をかけている。** これがいちばん多い型です。

```sql
-- 索引が効かない。624 ページ読んで 5.860 ミリ秒
EXPLAIN (ANALYZE, BUFFERS)
SELECT count(*) FROM rental WHERE date_trunc('month', rental_date) = '2026-07-01';

-- 効く。5 ページ読んで 0.127 ミリ秒
EXPLAIN (ANALYZE, BUFFERS)
SELECT count(*) FROM rental WHERE rental_date >= '2026-07-01' AND rental_date < '2026-08-01';
```

結果はどちらも 703 です。読んだページは **125 分の 1** になりました。
**列はそのまま置き、加工するのは比べる相手の方**。これが原則です。

**2. 型が合っていない。** 暗黙の変換のために列側にキャストが入ると、同じことが起きます。

```sql
-- Seq Scan。624 ページ
EXPLAIN (ANALYZE, BUFFERS) SELECT * FROM rental WHERE customer_id::text = '148';
```

**3. 前方一致でない `LIKE`。** `title LIKE '%DINOSAUR'` は B-tree では絞れません。
第 6 節の `pg_trgm` の GIN 索引を使ってください。

なお、このデータベースのロケールは `en_US.utf8` です。
このとき **前方一致の `LIKE 'ACADEMY%'` でも、ふつうの B-tree 索引は使われません**。
文字の並び順がバイトの並び順と違うためです。前方一致を索引で引きたいときは
`CREATE INDEX ... ON film (title text_pattern_ops);` のように演算子クラスを指定します。

**4. 選択率が悪い。** 第 4 節で見たとおり、大半の行を取るなら索引は使われません。
これは間違いではなく正しい判断です。

### 索引の代償 1 — 書き込みが遅くなる

行を 1 行入れると、その表の **すべての索引** にも 1 件ずつ入ります。10 万行を入れて比べます。

```sql
CREATE TABLE lab.ins_plain   (id integer, customer_id integer, rental_date timestamptz);
CREATE TABLE lab.ins_indexed (id integer, customer_id integer, rental_date timestamptz);
CREATE INDEX ON lab.ins_indexed (id);
CREATE INDEX ON lab.ins_indexed (customer_id);
CREATE INDEX ON lab.ins_indexed (rental_date);

EXPLAIN (ANALYZE, BUFFERS, TIMING OFF, COSTS OFF)
INSERT INTO lab.ins_plain
SELECT g, g % 1000, now() - (g || ' minutes')::interval FROM generate_series(1, 100000) AS g;

EXPLAIN (ANALYZE, BUFFERS, TIMING OFF, COSTS OFF)
INSERT INTO lab.ins_indexed
SELECT g, g % 1000, now() - (g || ' minutes')::interval FROM generate_series(1, 100000) AS g;

DROP TABLE lab.ins_plain, lab.ins_indexed;
```

| | 実行時間 | 触ったページ |
|---|---:|---:|
| 索引なし | 42 ms | 101,078 |
| 索引 3 本 | 202 ms | 718,077 |

**約 4.8 倍** の時間と、**約 7.1 倍** のページ操作です。索引を増やすほど `INSERT` `UPDATE` `DELETE` は遅くなります。

### 索引の代償 2 — 容量を食う

`rental` の実測です。

```sql
SELECT pg_size_pretty(pg_relation_size('rental')) AS 表,
       pg_size_pretty(pg_indexes_size('rental')) AS 索引の合計;
```

```
   表    | 索引の合計
---------+------------
 4992 kB | 4976 kB
```

**索引の合計が表本体とほぼ同じ大きさ** です。バックアップもメモリも、その分だけ余計に要ります。

### 使われていない索引を見つける

`pg_stat_user_indexes` に、索引ごとに何回使われたかが記録されています。

```sql
SELECT relname AS 表, indexrelname AS 索引, idx_scan AS 使われた回数
FROM pg_stat_user_indexes
WHERE schemaname = 'public'
ORDER BY idx_scan
LIMIT 10;
```

`idx_scan` が 0 のまま長く動いている索引は、書き込みを遅くして容量を食っているだけです。
ただし消す前に 3 つ確かめてください。

- 主キーや一意制約を支える索引は、使われていなくても消せません。
- 月末にしか動かない処理で使われる索引かもしれません。
- **`idx_scan` は「いつからの累計か」が分かって初めて意味を持ちます。**
  `pg_stat_reset()` を実行した時点、あるいはサーバを作り直した時点からの累計です。
  レプリカで実行された分も入りません。`pg_stat_user_tables.stats_reset` で起点を確かめてください。

### 遅い問い合わせを見つける

そもそも「どの問い合わせが遅いか」を知る必要があります。`pg_stat_statements` 拡張がそれを記録しています。

```sql
SELECT calls,
       round(total_exec_time::numeric, 1) AS 合計ミリ秒,
       round(mean_exec_time::numeric, 2) AS 平均ミリ秒,
       left(query, 60) AS 問い合わせ
FROM pg_stat_statements
ORDER BY total_exec_time DESC
LIMIT 10;
```

見るべきは平均ではなく **合計** です。1 回 500 ミリ秒でも 1 日 1 回なら放っておけますが、
1 回 5 ミリ秒でも 1 秒間に 1000 回呼ばれるなら、そちらを先に直すべきです。
合計の大きいものから `EXPLAIN` にかける。これが調査の入口です。

ただし **`pg_stat_statements` は既定では使えません**。`shared_preload_libraries` に登録してサーバを再起動し、
`CREATE EXTENSION pg_stat_statements;` を実行して初めて動きます。この学習環境では登録済みなので上の SQL が動きますが、
別のサーバで同じことをしようとして「そんなビューは無い」と言われたら、まずここを疑ってください。

この章でやったことをまとめます。**計画を読み、見積りと実測のずれを探し、選択率を考えて索引を決め、
作った索引が本当に使われているかを後から確かめる。** 索引は作って終わりではありません。

```quiz
id: not-sargable
type: multi
question: |
  `rental.rental_date` に B-tree 索引があります。
  次のうち、その索引が使われない書き方をすべて選んでください。
choices:
  - "`WHERE date_trunc('month', rental_date) = '2026-07-01'`"
  - "`WHERE rental_date >= '2026-07-01' AND rental_date < '2026-08-01'`"
  - "`WHERE rental_date::text LIKE '2026-07%'`"
  - "`WHERE rental_date > now() - interval '7 days'`"
answer: [0, 2]
explain: |
  1 番目と 3 番目は列に関数やキャストをかけているので、索引の中の値と比べられません。
  2 番目は列をそのまま置いて範囲で絞っているので効きます。1 番目と同じ結果になります。
  4 番目も列はそのままです。`now() - interval '7 days'` は比べる相手の側の計算なので、
  実行時に 1 回計算されてから索引を引きます。
  **列はそのまま、加工するのは相手側** を思い出してください。
```

```quiz
id: find-unused-indexes
type: sql
question: |
  表に索引が 12 本付いていて、`INSERT` が遅いと相談されました。
  まず「一度も使われていない索引」を洗い出します。
  `public` スキーマの索引のうち `idx_scan` が 0 のものについて、
  表の名前（`relname`）と索引の名前（`indexrelname`）を出す SQL を書いてください。
starter: |
  SELECT
  FROM pg_stat_user_indexes
  WHERE schemaname = 'public';
solution: |
  SELECT relname, indexrelname
  FROM pg_stat_user_indexes
  WHERE schemaname = 'public' AND idx_scan = 0;
explain: |
  `SELECT relname, indexrelname FROM pg_stat_user_indexes WHERE schemaname = 'public' AND idx_scan = 0;` です。
  使われていない索引は、書き込みを遅くして容量を食うだけの存在なので、まずこれを見つけます。
  ただしこの一覧をそのまま消してはいけません。主キーや一意制約を支える索引は消せませんし、
  `idx_scan` が 0 なのは統計をリセットした直後だからかもしれません。
```
