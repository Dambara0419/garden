---
title: 問い合わせを組み立てる
summary: サブクエリ・EXISTS・LATERAL・CTE で、大きな問いを小さな問いに分けて解く
docs:
  - title: 9.24. Subquery Expressions
    url: https://www.postgresql.org/docs/18/functions-subquery.html
  - title: 9.25. Row and Array Comparisons
    url: https://www.postgresql.org/docs/18/functions-comparisons.html
  - title: 7.2. Table Expressions（FROM 句のサブクエリと LATERAL）
    url: https://www.postgresql.org/docs/18/queries-table-expressions.html
  - title: 7.8. WITH Queries (Common Table Expressions)
    url: https://www.postgresql.org/docs/18/queries-with.html
---

第 4 章までで、1 つの `SELECT` に書けることはひととおり出そろいました。
けれど実務の問いは、1 つの `SELECT` では届かないことがよくあります。

- 「平均より長い作品」… 平均を先に出さないと条件が書けません。
- 「一度も貸し出されていない作品」… 貸出の側に無いものを探すことになります。
- 「各ジャンルの上位 2 作品」… `LIMIT 2` はふつう問い合わせ全体に 1 回しか効きません。

この章では、問い合わせの中にもう 1 つの問い合わせを置く方法を学びます。
**サブクエリ** です。置ける場所は `SELECT` 句・`WHERE` 句・`FROM` 句の 3 か所あり、
それぞれ役割が違います。後半では、サブクエリに名前を付けて読みやすくする `WITH`（共通表式）と、
自分自身を参照して階層をたどる `WITH RECURSIVE` まで進みます。

## 値をひとつ返すサブクエリ

「全作品の平均上映時間より長い作品」を出したいとします。平均が何分なのかは、
数えてみないと分かりません。そこで、条件を書く場所に問い合わせをそのまま埋め込みます。

```sql
SELECT count(*)
FROM film
WHERE length > (SELECT avg(length) FROM film);
```

```
 count
-------
   489
```

1000 本のうち 489 本でした。`(SELECT avg(length) FROM film)` は 1 行 1 列だけを返します。
このように**結果が 1 行 1 列になるサブクエリを スカラーサブクエリ と呼びます**。
PostgreSQL はこれを 1 つの値として扱うので、`115.272` と直接書いたのと同じように比較できます。

スカラーサブクエリは `SELECT` 句にも置けます。次は各作品と、その作品の在庫本数です。

```sql
SELECT f.title,
       (SELECT count(*) FROM inventory i WHERE i.film_id = f.film_id) AS copies
FROM film f
ORDER BY f.title
LIMIT 5;
```

```
      title       | copies
------------------+--------
 ACADEMY DINOSAUR |      8
 ACE GOLDFINGER   |      3
 ADAPTATION HOLES |      4
 AFFAIR PREJUDICE |      7
 AFRICAN EGG      |      3
```

このサブクエリは外側の `f.film_id` を参照しています。外側の行が変わると答えも変わるので、
**外側の行ごとに評価されます**。これを **相関サブクエリ** と呼びます。
反対に、さきほどの `avg(length)` は外側を参照していないので 1 回計算すれば済みます。

落とし穴が 2 つあります。どちらも「1 行 1 列」という約束から来ています。

- **2 行以上返るとエラーになります。** `WHERE length = (SELECT length FROM film)` と書くと
  `more than one row returned by a subquery used as an expression` で止まります。
  手元のデータではたまたま 1 行しか返らず、本番で 2 行返って初めて落ちることがあります。
- **0 行のときは NULL になります。** エラーにはなりません。
  `(SELECT title FROM film WHERE film_id = -1)` は NULL を返します。
  NULL との比較は NULL なので、`WHERE 列 = (0 行のサブクエリ)` は 1 行も返しません。
  「なぜか結果が空」の原因の 1 つがこれです。

```quiz
id: avg-length-count
type: predict
sql: SELECT count(*) FROM film WHERE length > (SELECT avg(length) FROM film);
question: |
  全 1000 本の平均上映時間は 115.272 分です。
  `length > (SELECT avg(length) FROM film)` に当てはまる作品は何本でしょうか。
choices: ["489", "500", "511", "1000"]
answer: 0
explain: |
  489 本です。500 ではありません。平均は中央値ではないので、
  平均を上回る行がちょうど半分になるとは限りません。
  511 は平均以下（`length <= 115.272`）の本数です。
  1000 はサブクエリが 0 行を返して条件が効かなかったときに出る数ですが、
  その場合は実際には NULL 比較になり、逆に 0 本になります。
```

```quiz
id: scalar-zero-row
type: choice
question: |
  `SELECT title FROM film WHERE rating = (SELECT rating FROM film WHERE film_id = -1);`
  を実行すると何が起きますか。`film_id = -1` の行は存在しません。
choices:
  - 0 行が返る
  - 1000 行すべてが返る
  - サブクエリが 0 行だというエラーになる
  - rating が NULL の行だけが返る
answer: 0
explain: |
  0 行です。0 行のスカラーサブクエリは NULL になり、`rating = NULL` は真になりません。
  エラーにはなりません。エラーになるのは 2 行以上返ったときだけです。
  4 番目も違います。`rating` が NULL の行があっても `NULL = NULL` は真にならないので返りません。
  「結果が空なのに原因が分からない」ときは、まずサブクエリだけを単独で実行してください。
```

## IN で集合と照合する

スカラーサブクエリは 1 つの値でした。今度は**値の集合**と照合します。`IN` を使います。
「Sci-Fi ジャンルの作品は何本か」を、ジャンル側から `film_id` の集合を作って数えます。

```sql
SELECT count(*)
FROM film
WHERE film_id IN (
    SELECT fc.film_id
    FROM film_category fc
      JOIN category c ON c.category_id = fc.category_id
    WHERE c.name = 'Sci-Fi'
);
```

```
 count
-------
   149
```

`IN` の右にはいくつ行が返っても構いません。`x IN (集合)` は「集合のどれかと等しい」という意味で、
`x = ANY (集合)` とまったく同じものです。否定の `x NOT IN (集合)` は `x <> ALL (集合)` と同じです。
照合するのは 1 列が基本ですが、括弧でくくれば 2 列以上を組にして照合できます。
この括弧の形を **行コンストラクタ** と呼びます。

```sql
-- 「NC-17 の作品」かつ「店舗 1 の在庫」である在庫を数える
SELECT count(*)
FROM inventory i
WHERE (i.film_id, i.store_id) IN (SELECT f.film_id, 1 FROM film f WHERE f.rating = 'NC-17');
```

```
 count
-------
   465
```

### NOT IN は NULL で静かに壊れる

ここからが本題です。`NOT IN` は `IN` の否定ですが、**集合に NULL が混ざると挙動が変わります**。
「1 度も借りていない顧客」を数えてみます。顧客は 999 人います。

```sql
SELECT count(*)
FROM customer c
WHERE c.customer_id NOT IN (SELECT r.customer_id FROM rental r);
```

```
 count
-------
     2
```

正しく 2 人でした。`rental.customer_id` は `NOT NULL` なので、集合に NULL は入りません。
ところが、同じ集合を「顧客と貸出を外部結合した一覧」から取ると答えが変わります。

```sql
SELECT count(*)
FROM customer c
WHERE c.customer_id NOT IN (
    SELECT r.customer_id
    FROM customer x
      LEFT JOIN rental r ON r.customer_id = x.customer_id
);
```

```
 count
-------
     0
```

エラーも警告も出ません。**静かに間違った答えが返っています。**
外部結合は相手のいない行に NULL を詰めます。1 度も借りていない 2 人の分だけ
`r.customer_id` が NULL になり、集合に混ざりました。
列の定義が `NOT NULL` でも、外部結合や集約を通した後の値は NULL になりえます。

理由は 3 値論理です。`x NOT IN (1, 2, NULL)` は
`x <> 1 AND x <> 2 AND x <> NULL` に展開されます。`x <> NULL` はどんな `x` でも NULL です。
`真 AND NULL` は NULL、`偽 AND NULL` は偽。つまり結果は**真になりようがありません**。
`WHERE` は真の行だけを通すので、1 行も返らないのです。

```sql
SELECT 1 IN (1, NULL)        AS a,   -- t    一致する値があれば真
       3 IN (1, 2, NULL)     AS b,   -- NULL 一致は無いが NULL がある
       3 NOT IN (1, 2, NULL) AS c,   -- NULL
       3 NOT IN (1, 2)       AS d;   -- t
```

```
 a | b | c | d
---+---+---+---
 t |   |   | t
```

`IN` は「一致が見つかれば真」なので、NULL が混ざっていても平気です。
さきほどの外部結合の集合を `IN` で使うと、1 度でも借りた 997 人がきちんと返ります。
危ないのは `NOT IN` だけです。直し方は 2 つあります。

```sql
-- 1. サブクエリ側で NULL を除く
SELECT count(*) FROM customer c
WHERE c.customer_id NOT IN (
    SELECT r.customer_id FROM customer x LEFT JOIN rental r ON r.customer_id = x.customer_id
    WHERE r.customer_id IS NOT NULL);

-- 2. NOT EXISTS に書き換える（次の節）
SELECT count(*) FROM customer c
WHERE NOT EXISTS (SELECT 1 FROM rental r WHERE r.customer_id = c.customer_id);
```

どちらも 2 を返します。**サブクエリが NULL を返さないと確信できないなら、`NOT IN` を使わない。**
これを習慣にしてください。

```quiz
id: not-in-null
type: predict
sql: |
  SELECT count(*) FROM customer c
  WHERE c.customer_id NOT IN (
      SELECT r.customer_id FROM customer x LEFT JOIN rental r ON r.customer_id = x.customer_id);
question: |
  顧客は 999 人で、1 度も借りていない顧客は 2 人です。
  顧客と貸出を `LEFT JOIN` した一覧から `customer_id` の集合を作り、
  その集合に対する `NOT IN` で「1 度も借りていない顧客」を数えると、いくつ返るでしょうか。
choices: ["2", "0", "997", "999"]
answer: 1
explain: |
  0 です。`LEFT JOIN` が相手のいない 2 人に NULL を詰め、その NULL が集合に入ったためです。
  2 は本当にほしかった答えで、`NOT EXISTS` か `IS NOT NULL` を足せば返ります。
  997 は同じ集合を `IN` で使ったときの答え、つまり 1 度でも借りた顧客の数です。
  999 は条件がまったく効かなかったときの数ですが、`NOT IN` が壊れると全部落ちて 0 になるので出ません。
```

```quiz
id: not-in-fix
type: multi
question: |
  `x NOT IN (SELECT col FROM ...)` が意図せず 0 行になる問題について、
  正しい説明をすべて選んでください。
choices:
  - サブクエリが返す col に NULL が 1 つでもあると、結果は 1 行も返らない
  - col の列定義が NOT NULL でも、外部結合を通せば NULL が混ざることがある
  - "`NOT EXISTS` に書き換えれば NULL があっても意図どおり動く"
  - 同じ理由で `IN` も NULL があると 1 行も返らなくなる
answer: [0, 1, 2]
explain: |
  最初の 3 つが正しい説明です。
  2 番目がこの節の例そのもので、列の定義だけを見て安心できない理由です。
  4 番目は違います。`IN` は「一致が見つかれば真」なので、
  一致する値さえあれば NULL が混ざっていても真になります。
  NULL で結果が変わるのは、一致しなかった行の判定が偽ではなく NULL になる `NOT IN` のときです。
```

## EXISTS で「あるかないか」を問う

`IN` は値を突き合わせました。`EXISTS` は**行があるかどうかだけ**を見ます。
サブクエリが 1 行でも返せば真、1 行も返さなければ偽です。返る値の中身は見ません。

「未返却の貸出を抱えている顧客」を出します。

```sql
SELECT c.first_name, c.last_name
FROM customer c
WHERE EXISTS (
    SELECT 1
    FROM rental r
    WHERE r.customer_id = c.customer_id
      AND r.return_date IS NULL
)
ORDER BY c.last_name, c.first_name
LIMIT 5;
```

```
 first_name | last_name
------------+-----------
 RAFAEL     | ABNEY
 ISABELLA   | ADAMS
 LISA       | ANDERSON
 JORDAN     | ARCHULETA
 MELANIE    | ARMSTRONG
```

該当するのは 999 人中 201 人です。サブクエリの中に `c.customer_id` が出てくるので、
これは相関サブクエリです。`SELECT 1` と書いてあるのは「中身は使わない」という意思表示で、
`SELECT *` でも結果は変わりません。

`NOT EXISTS` はその否定です。**`NOT IN` と違い、NULL があっても壊れません。**
「行が返ったか、返らなかったか」の 2 通りしかなく、NULL という第 3 の状態が入り込む余地がないからです。

### IN と EXISTS はどちらを使うか

**肯定形なら、書きやすい方で構いません。** PostgreSQL は同じ実行計画に変換します。
確かめるには `EXPLAIN` を使います。`EXPLAIN` は SQL の前に付けると、
その問い合わせを**どう実行するつもりか**（実行計画）を表示するコマンドです。問い合わせ自体は実行しません。

```sql
EXPLAIN (COSTS OFF) SELECT count(*) FROM film f WHERE EXISTS (SELECT 1 FROM inventory i WHERE i.film_id = f.film_id);
EXPLAIN (COSTS OFF) SELECT count(*) FROM film f WHERE f.film_id IN (SELECT i.film_id FROM inventory i);
```

どちらも次の同じ計画になります。`Seq Scan` は表を先頭から全部読むこと、
`Hash Join` は片方をハッシュ表にしてから突き合わせる結合のことです。読み方は第 11 章で扱います。

```
 Aggregate
   ->  Hash Join
         Hash Cond: (f.film_id = i.film_id)
         ->  Seq Scan on film f
         ->  Hash
               ->  HashAggregate
                     Group Key: i.film_id
                     ->  Seq Scan on inventory i
```

**否定形は事情が違います。計画も違います。** 前の節の例を `EXPLAIN` にかけると、
`NOT EXISTS` は `Nested Loop Anti Join`（相手のいない行だけを残す専用の結合）になりますが、
`NOT IN` は `Seq Scan` に `hashed SubPlan` を付けた形のままで、この結合に変換されません。
意味が違うのだから計画も変えられない、ということです。
**否定を書くときは `NOT EXISTS`。** 肯定で 1 列を照合するなら `IN` が読みやすいです。

なお、`SELECT` 句に置いた相関サブクエリ（節 1 の `copies`）はまた別です。
こちらは計画に `SubPlan` として残り、**外側が実際に処理した行の数だけ**実行されます。
節 1 の例は `LIMIT 5` が付いていたので 5 回でした。`LIMIT` を外して 1000 行返せば 1000 回になります。
`SubPlan` を見つけたら結合で書き直せないか疑ってください（第 11 章）。

### 「すべての〜を満たす」を書く

`EXISTS` は「〜であるものが**存在する**」に対応します。
では「**すべての** ジャンルの作品を借りたことがある顧客」はどう書くのでしょうか。
SQL には「すべての」を直接書く構文がありません。そこで**二重否定**にします。

> すべてのジャンルを借りた = 借りていないジャンルが 1 つも存在しない

そのまま `NOT EXISTS` の中に `NOT EXISTS` を入れます。

```sql
SELECT count(*)
FROM customer c
WHERE NOT EXISTS (                       -- 次のようなジャンルは存在しない:
    SELECT 1
    FROM category cat
    WHERE NOT EXISTS (                   --   その顧客が借りていない
        SELECT 1
        FROM rental r
          JOIN inventory i ON i.inventory_id = r.inventory_id
          JOIN film_category fc ON fc.film_id = i.film_id
        WHERE r.customer_id = c.customer_id
          AND fc.category_id = cat.category_id
    )
);
```

```
 count
-------
   812
```

999 人のうち 812 人が、16 ジャンルすべてから借りた経験を持っていました。
この「`NOT EXISTS` の二重否定で全称を表す」形は、集合を扱う問い合わせの古典です。
形ごと覚えてしまってください。

```quiz
id: not-exists-unreturned
type: predict
sql: |
  SELECT count(*) FROM customer c
  WHERE NOT EXISTS (SELECT 1 FROM rental r
                    WHERE r.customer_id = c.customer_id AND r.return_date IS NULL);
question: |
  顧客は 999 人います。未返却の貸出を抱えている顧客は 201 人でした。
  `NOT EXISTS` で「未返却を 1 件も抱えていない顧客」を数えると何人になるでしょうか。
choices: ["798", "999", "241", "0"]
answer: 0
explain: |
  798 人です。999 − 201 = 798 で、`EXISTS` と `NOT EXISTS` はきれいに補い合います。
  241 は未返却の貸出の**行数**で、顧客の数ではありません。1 人が複数件抱えていることがあります。
  0 は `NOT IN` を使ったときに起きがちな結果ですが、`NOT EXISTS` は NULL の影響を受けません。
```

```quiz
id: double-not-exists
type: choice
question: |
  `NOT EXISTS ( ... NOT EXISTS ( ... ) )` という二重否定の形は、
  日本語にするとどの問いに対応しますか。
choices:
  - すべての〜を満たすもの
  - いずれかの〜を満たすもの
  - どの〜も満たさないもの
  - ちょうど 1 つの〜を満たすもの
answer: 0
explain: |
  「すべての」です。「満たさないものが存在しない」と言い換えるのが二重否定の核心です。
  「いずれかの」は `EXISTS` 1 つで書けます。
  「どの〜も満たさない」は `NOT EXISTS` 1 つです。
  「ちょうど 1 つ」は存在の有無では表せず、`GROUP BY` と `HAVING count(*) = 1` の仕事です。
```

## FROM 句のサブクエリ（派生表）

3 つめの置き場所は `FROM` 句です。ここに置いたサブクエリは**表として**振る舞います。
**派生表** と呼びます。

派生表がどうしても要る場面の 1 つが「集約した結果をもう一度集約する」ときです。
`GROUP BY` は 1 つの `SELECT` に 1 回しか書けないからです。
店舗ごとに「顧客 1 人あたりの平均貸出回数」を出してみます。

```sql
SELECT store_id, round(avg(rentals), 2) AS avg_rentals
FROM (
    SELECT c.store_id, c.customer_id, count(r.rental_id) AS rentals
    FROM customer c
      LEFT JOIN rental r ON r.customer_id = c.customer_id
    GROUP BY c.store_id, c.customer_id
) AS per_customer
GROUP BY store_id
ORDER BY store_id;
```

```
 store_id | avg_rentals
----------+-------------
        1 |       52.74
        2 |       50.88
```

内側で顧客ごとに数え、外側で店舗ごとに平均します。

**別名について。** SQL 標準では派生表に別名が必須です。
PostgreSQL は別名の省略を許していますが、公式ドキュメントも
「他のシステムに移植する可能性のあるコードでは書いておくのが良い習慣」と述べています。
それに、省略すると `per_customer.store_id` のような修飾ができず、
`missing FROM-clause entry for table "per_customer"` になります。**必ず付けてください。**

### つなぐ前に集約して二重計上を避ける

第 4 章の最後で「合計を正しく出すには、つなぐ前にそれぞれの表で集約する」と予告しました。
その書き方がこれです。顧客ごとに支払合計と貸出件数を並べたい、としましょう。
素直に 2 つの表をつなぐと壊れます。

```sql
SELECT c.customer_id, count(*) AS combos, sum(p.amount) AS paid, count(r.rental_id) AS rentals
FROM customer c
  JOIN payment p ON p.customer_id = c.customer_id
  JOIN rental  r ON r.customer_id = c.customer_id
WHERE c.customer_id <= 3
GROUP BY c.customer_id
ORDER BY c.customer_id;
```

```
 customer_id | combos |   paid   | rentals
-------------+--------+----------+---------
           1 |   4290 | 14345.10 |    4290
           2 |   4692 | 17617.08 |    4692
           3 |   4830 | 18781.70 |    4830
```

1 番の顧客の支払合計は本当は 217.35 です。66 回の貸出と 65 件の支払いがすべて組み合わされ、
1 行が 4290 行に膨らみました。金額も回数もその倍率で水増しされています。
`sum(DISTINCT ...)` では直りません。同じ金額の別の支払いまで 1 件に潰れてしまうからです。

正しくは、**つなぐ前に片方ずつ集約します**。集約済みの派生表どうしを結合すれば、
どちらも顧客 1 人につき 1 行なので膨らみようがありません。

```sql
SELECT c.customer_id, p.paid, r.rentals
FROM customer c
  JOIN (SELECT customer_id, sum(amount) AS paid FROM payment GROUP BY customer_id) AS p
    ON p.customer_id = c.customer_id
  JOIN (SELECT customer_id, count(*) AS rentals FROM rental GROUP BY customer_id) AS r
    ON r.customer_id = c.customer_id
WHERE c.customer_id <= 3
ORDER BY c.customer_id;
```

```
 customer_id |  paid  | rentals
-------------+--------+---------
           1 | 217.35 |      66
           2 | 255.32 |      69
           3 | 268.31 |      70
```

**1 つの表につき 1 つの派生表。** 2 つ以上の「多」の側を同時に結合したくなったら、
この形を思い出してください。

```quiz
id: preaggregate-fanout
type: choice
question: |
  顧客ごとの支払合計と貸出件数を、`customer` に `payment` と `rental` を同時に結合して
  `sum(p.amount)` と `count(r.rental_id)` で出したところ、金額が実際の 60 倍を超えました。
  正しく出すにはどうしますか。
choices:
  - payment と rental をそれぞれ顧客ごとに集約してから、その結果どうしを結合する
  - "`sum(DISTINCT p.amount)` に変える"
  - "`GROUP BY` に `p.payment_id` を足す"
  - 結合を LEFT JOIN に変える
answer: 0
explain: |
  つなぐ前に集約します。支払いと貸出はどちらも顧客 1 人に何行もぶら下がるので、
  同時に結合すると行数どうしが掛け算になります。
  `sum(DISTINCT ...)` は同じ金額の別の支払いまで 1 件に潰すので直りません。
  `GROUP BY` に列を足すと支払いごとの行に戻るだけで、貸出の側の膨らみは残ります。
  `LEFT JOIN` は相手のいない行を残すための指定で、膨らみとは関係ありません。
```

```quiz
id: derived-table-write
type: sql
question: |
  顧客 1 人あたりの貸出回数の平均を求めてください。
  まず `rental` を `customer_id` でまとめて 1 人あたりの回数を出し、
  その結果を派生表にして平均を取ります。答えは 1 行 1 列にしてください。
starter: |
  SELECT avg(rentals)
  FROM (
  ) AS per_customer;
solution: |
  SELECT avg(rentals)
  FROM (SELECT count(*) AS rentals FROM rental GROUP BY customer_id) AS per_customer;
explain: |
  `SELECT avg(rentals) FROM (SELECT count(*) AS rentals FROM rental GROUP BY customer_id) AS per_customer;`
  です。答えは 51.9608826479438315、丸めると 51.96 回でした。
  これは貸出のある 997 人の平均です。`rental` を `GROUP BY customer_id` すると、
  1 度も借りていない 2 人は行そのものが出てこないからです。
  0 回の 2 人も含めた 999 人で平均すると 51.86 になります。どちらを出すのかは問いの側で決めてください。
```

## LATERAL で行ごとにサブクエリを回す

派生表には制限があります。**`FROM` 句の他の項目を参照できません。**
「各ジャンルの上位 2 作品」を素直に書くと、`LIMIT 2` をジャンルごとに効かせたくなります。

```sql
SELECT c.name AS category, t.title, t.rentals
FROM category c
CROSS JOIN (
    SELECT f.title, count(*) AS rentals
    FROM film f
      JOIN film_category fc ON fc.film_id = f.film_id
      JOIN inventory i ON i.film_id = f.film_id
      JOIN rental r ON r.inventory_id = i.inventory_id
    WHERE fc.category_id = c.category_id      -- 外側の c を参照したい
    GROUP BY f.film_id, f.title
    ORDER BY count(*) DESC, f.title
    LIMIT 2
) AS t
ORDER BY c.name;
```

こう怒られます。

```
ERROR:  invalid reference to FROM-clause entry for table "c"
DETAIL:  There is an entry for table "c", but it cannot be referenced from this part of the query.
HINT:  To reference that table, you must mark this subquery with LATERAL.
```

ヒントのとおり `LATERAL` を付けると、**左側の行の値を受け取って**サブクエリを回せます。
外側の 1 行ごとに、内側が 1 回ずつ実行されるイメージです。

```sql
SELECT c.name AS category, t.title, t.rentals
FROM category c
CROSS JOIN LATERAL (
    SELECT f.title, count(*) AS rentals
    FROM film f
      JOIN film_category fc ON fc.film_id = f.film_id
      JOIN inventory i ON i.film_id = f.film_id
      JOIN rental r ON r.inventory_id = i.inventory_id
    WHERE fc.category_id = c.category_id      -- ここで外側の c を参照できる
    GROUP BY f.film_id, f.title
    ORDER BY count(*) DESC, f.title
    LIMIT 2
) AS t
WHERE c.name IN ('Games', 'Music', 'Travel')
ORDER BY c.name, t.rentals DESC, t.title;
```

```
 category |        title       | rentals
----------+--------------------+---------
 Games    | BUCKET BROTHERHOOD |     104
 Games    | CURTAIN VIDEOTAPE  |     101
 Music    | MUSCLE BRIGHT      |     107
 Music    | BUCKET BROTHERHOOD |     104
 Travel   | DEER VIRGINIAN     |     112
 Travel   | WIFE TURN          |     105
```

`LIMIT 2` が**ジャンルごとに**効いています。これが `LATERAL` の使いどころです。
`JOIN ... ON true` や `LEFT JOIN LATERAL ... ON true` とも書けます。
`LEFT JOIN` にすると、内側が 0 行になったジャンルも NULL 付きで残せます。
なお、同じ作品が複数のジャンルに属することがあります。
`BUCKET BROTHERHOOD` が Games と Music の両方に出ているのはそのためです。

```quiz
id: lateral-needed
type: choice
question: |
  `FROM` 句のサブクエリの中から、同じ `FROM` 句の左側にある表の列を参照しました。
  `LATERAL` を書かないとどうなりますか。
choices:
  - エラーになり、LATERAL を付けよという HINT が出る
  - 参照した列が NULL として扱われる
  - 正しく動くが、非常に遅くなる
  - 左側の表の最初の 1 行の値が使われる
answer: 0
explain: |
  エラーです。`invalid reference to FROM-clause entry` に続けて
  `To reference that table, you must mark this subquery with LATERAL.` という助言が出ます。
  静かに間違うのではなく、はっきり止まってくれる親切な落とし穴です。
  `LATERAL` が無い派生表は外側と独立に 1 回だけ評価されるので、
  そもそも「行ごとの値」を受け取りようがありません。
```

## WITH で問い合わせに名前を付ける

派生表は便利ですが、入れ子が深くなると読めなくなります。
`WITH` を使うと、サブクエリを前に出して**名前を付けられます**。
これを **共通表式**（CTE, Common Table Expression）と呼びます。
カンマで区切って複数並べられ、**後ろの定義は前の定義を参照できます**。

```sql
WITH per_customer AS (
    SELECT c.store_id, c.customer_id, count(r.rental_id) AS rentals
    FROM customer c
      LEFT JOIN rental r ON r.customer_id = c.customer_id
    GROUP BY c.store_id, c.customer_id
),
store_avg AS (
    SELECT store_id, avg(rentals) AS avg_rentals
    FROM per_customer                      -- 前の定義を使える
    GROUP BY store_id
)
SELECT p.store_id,
       round(s.avg_rentals, 2) AS avg_rentals,
       count(*) AS above_avg
FROM per_customer p
  JOIN store_avg s ON s.store_id = p.store_id
WHERE p.rentals > s.avg_rentals
GROUP BY p.store_id, s.avg_rentals
ORDER BY p.store_id;
```

```
 store_id | avg_rentals | above_avg
----------+-------------+-----------
        1 |       52.74 |       323
        2 |       50.88 |       281
```

同じことを派生表だけで書くと `per_customer` を 2 回書くことになります。
`WITH` なら 1 回です。**上から順に読める**のが最大の利点です。
なお `WITH` には `INSERT` / `UPDATE` / `DELETE` も書けますが、それは第 7 章で扱います。

### CTE は最適化の壁になるか

昔の PostgreSQL では、CTE は必ず先に計算されてから外側に渡されました。
「最適化の壁」と呼ばれた性質です。**PostgreSQL 12 でこれは変わりました。**
CTE が「再帰でない」「副作用が無い」「1 回しか参照されていない」の 3 つを満たすと、
外側に**インライン展開**されて一緒に最適化されます。
実行計画を表示する `EXPLAIN`（節 3 で使いました）で確かめられます。

```sql
EXPLAIN (COSTS OFF)
WITH long_films AS (SELECT film_id, title FROM film WHERE length > 180)
SELECT count(*) FROM long_films WHERE title LIKE 'A%';
```

```
 Aggregate
   ->  Seq Scan on film
         Filter: ((length > 180) AND (title ~~ 'A%'::text))
```

2 つの条件が 1 回の走査にまとまりました。CTE という節点は消えています。
`MATERIALIZED` を付けると、昔と同じ「先に計算する」動きに戻せます。

```sql
EXPLAIN (COSTS OFF)
WITH long_films AS MATERIALIZED (SELECT film_id, title FROM film WHERE length > 180)
SELECT count(*) FROM long_films WHERE title LIKE 'A%';
```

```
 Aggregate
   CTE long_films
     ->  Seq Scan on film
           Filter: (length > 180)
   ->  CTE Scan on long_films
         Filter: (title ~~ 'A%'::text)
```

`CTE long_films` という節点と `CTE Scan` が現れました。これが「分けて計算している」印です。
条件が押し込まれず、`length > 180` の 39 行を作ってから絞り込んでいます。
逆に、**2 回以上参照している CTE は既定でマテリアライズされます**。
重い計算を 1 回で済ませたいときはこれが得です。
何度も参照していても展開してほしいときは `NOT MATERIALIZED` を付けます。

```quiz
id: cte-facts
type: multi
question: |
  PostgreSQL 18 の `WITH`（共通表式）について、正しい説明をすべて選んでください。
choices:
  - 再帰でなく副作用が無く 1 回しか参照されない CTE は、既定で外側に展開される
  - 2 回以上参照される CTE は、既定では先に計算されて結果が使い回される
  - MATERIALIZED を付けると、展開せずに先に計算させられる
  - CTE は必ず先に計算されるので、外側の WHERE が内側に伝わることはない
answer: [0, 1, 2]
explain: |
  最初の 3 つが正しい説明です。
  4 番目は PostgreSQL 11 までの話で、今は当てはまりません。
  PostgreSQL 12 から、条件を満たす CTE はインライン展開されて外側と一緒に最適化されます。
  どちらになったかは実行計画で分かります。`EXPLAIN` の出力に `CTE Scan` があれば
  分けて計算しており、無ければ外側に展開されています。
```

## WITH RECURSIVE で階層をたどる

最後は `WITH RECURSIVE` です。**自分自身を参照する CTE** で、
「親をたどって根まで」「配下を全部」のような階層の問い合わせを 1 文で書けます。

その前に `UNION ALL` を 1 つ覚えてください。`A UNION ALL B` は
**2 つの問い合わせの結果を縦に足す**書き方です。列の数と型が合っていれば使えます。
`ALL` を外して `UNION` と書くと、足したうえで**重複する行を取り除きます**。
再帰では `UNION ALL` が基本です。形は必ずこうなります。

```
WITH RECURSIVE 名前 AS (
      出発点となる SELECT          -- 非再帰項
    UNION ALL
      自分自身を参照する SELECT     -- 再帰項。ここに終了条件を書く
)
SELECT ... FROM 名前;
```

動きはこうです。まず非再帰項を実行して結果に入れます。
次に「直前に追加された行」だけを相手に再帰項を実行し、出てきた行を足します。
これを、**再帰項が 0 行を返すまで**繰り返します。

いちばん小さい例です。2 を 2 倍し続けます。

```sql
WITH RECURSIVE t(n) AS (
      SELECT 2
    UNION ALL
      SELECT n * 2 FROM t WHERE n < 100
)
SELECT string_agg(n::text, ',' ORDER BY n) FROM t;
```

```
      string_agg
--------------------
 2,4,8,16,32,64,128
```

`WHERE n < 100` が終了条件です。`n` が 128 になったところで再帰項が 0 行を返し、止まります。
128 自体は結果に残ることに注意してください。判定されるのは「次の行を作るかどうか」です。

**終了条件を書き忘れると、止まる保証がなくなります。** ただし何が起きるかは中身で決まります。
この例から `WHERE n < 100` を消すと、`n` はすぐ `integer` の上限 2147483647 を超え、
`ERROR:  integer out of range` ですぐに落ちます。時間切れにはなりません。
`SELECT n + 1 FROM t` のように溢れない再帰にすると本当に終わらず、
この学習環境では `statement_timeout` が働いて
`canceling statement due to statement timeout` で 5 秒後に打ち切られます。

### 階層データをたどる

部門の親子関係を `WITH RECURSIVE` でたどります。
Pagila には階層データが無いので、ここでは `VALUES` でその場に作ります。そのまま実行できます。

```sql
WITH RECURSIVE dept(id, name, parent_id) AS (
    VALUES (1, '本社', NULL::integer),
           (2, '営業本部', 1), (3, '商品本部', 1), (4, '管理本部', 1),
           (5, '東日本営業部', 2), (6, '西日本営業部', 2),
           (7, '東京支店', 5), (8, '横浜支店', 5), (9, '大阪支店', 6),
           (10, '仕入部', 3), (11, '品質管理部', 3),
           (12, '経理部', 4), (13, '人事部', 4),
           (14, '渋谷営業所', 7), (15, '新宿営業所', 7)
),
tree AS (
      SELECT d.id, d.name, 1 AS depth
      FROM dept d
      WHERE d.parent_id IS NULL          -- 根から出発する
    UNION ALL
      SELECT d.id, d.name, t.depth + 1
      FROM dept d
        JOIN tree t ON d.parent_id = t.id  -- 親が既に見つかっている行だけ足す
)
SELECT depth, id, name FROM tree ORDER BY depth, id;
```

```
 depth | id |     name
-------+----+--------------
     1 |  1 | 本社
     2 |  2 | 営業本部
     2 |  3 | 商品本部
     2 |  4 | 管理本部
     3 |  5 | 東日本営業部
     3 |  6 | 西日本営業部
     3 | 10 | 仕入部
     3 | 11 | 品質管理部
     3 | 12 | 経理部
     3 | 13 | 人事部
     4 |  7 | 東京支店
     4 |  8 | 横浜支店
     4 |  9 | 大阪支店
     5 | 14 | 渋谷営業所
     5 | 15 | 新宿営業所
```

ここでは `JOIN tree t ON d.parent_id = t.id` が終了条件を兼ねています。
葉まで到達すると子が見つからず、再帰項が 0 行になって止まります。

落とし穴はデータの**循環**です。A の親が B、B の親が A になっていると、
同じ行を作り続けて永遠に止まりません。
自己参照の外部キーはこれを防いでくれません。`parent_id` が実在する `id` を指してさえいれば
制約は満たされるので、互いを指し合う 2 行はそのまま作れます。手当ては 3 つあります。

- `UNION ALL` を `UNION` にする。重複する行が捨てられるので、一周したところで再帰項が 0 行になります。
- 深さの列を持ち、`WHERE depth < 20` のような上限を再帰項に書く。
- PostgreSQL 14 以降の `CYCLE` 句を使う。通った経路を覚えて、循環した行に印を付けて止めてくれます。
  書き方は `docs` の 7.8 WITH Queries にあります。

```quiz
id: recursion-rows
type: predict
sql: |
  WITH RECURSIVE t(n) AS (SELECT 2 UNION ALL SELECT n * 2 FROM t WHERE n < 100)
  SELECT count(*) FROM t;
question: |
  2 から始めて 2 倍を繰り返し、`WHERE n < 100` を終了条件にしました。
  結果は何行になるでしょうか。
choices: ["6", "7", "8", "無限に回る"]
answer: 1
explain: |
  7 行です。2, 4, 8, 16, 32, 64, 128 が残ります。
  6 は 128 を数え落とした答えです。終了条件は「次の行を作るか」の判定なので、
  100 を超えた 128 も 1 行として結果に入ります。
  8 は 128 からさらに 256 を作ると数えた答えですが、128 は `n < 100` を満たさないので
  そこから先は作られません。終了条件があるので無限にも回りません。
```

```quiz
id: recursion-stop
type: choice
question: |
  `WITH RECURSIVE t(n) AS (SELECT 2 UNION ALL SELECT n * 2 FROM t)` と書きました。
  再帰項から終了条件を消した形です。この学習環境で実行すると何が起きますか。
choices:
  - "すぐに `integer out of range` というエラーで止まる"
  - statement_timeout に引っかかり、5 秒後に打ち切られる
  - PostgreSQL が循環を検出して即座にエラーを返す
  - 非再帰項の結果だけが返る
answer: 0
explain: |
  `integer out of range` です。2 倍を 31 回も繰り返せば `integer` の上限 2147483647 を超え、
  次の値を作った時点で溢れます。5 秒の `statement_timeout` に届く前に落ちるので 2 番目は起きません。
  時間切れになるのは `SELECT n + 1 FROM t` のように溢れない再帰のときです。
  PostgreSQL は終了条件も循環の検出も自動ではやりません。止まるかどうかは書いた人の責任です。
```
