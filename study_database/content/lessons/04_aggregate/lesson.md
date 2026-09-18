---
title: 集約する
summary: 多くの行を 1 行にたたみ、グループごとの数字を出す
docs:
  - title: 4.2.7. Aggregate Expressions
    url: https://www.postgresql.org/docs/18/sql-expressions.html#SYNTAX-AGGREGATES
  - title: 7.2.3. The GROUP BY and HAVING Clauses
    url: https://www.postgresql.org/docs/18/queries-table-expressions.html#QUERIES-GROUP
  - title: 7.2.4. GROUPING SETS, CUBE, and ROLLUP
    url: https://www.postgresql.org/docs/18/queries-table-expressions.html#QUERIES-GROUPING-SETS
  - title: 9.21. Aggregate Functions
    url: https://www.postgresql.org/docs/18/functions-aggregate.html
---

ここまでの章では、行を選び、並べ、つなぐことを学びました。返ってくるのはいつも「行の一覧」でした。

しかし実務で聞かれるのは、たいてい一覧ではありません。「今月はいくら売れたのか」「ジャンルごとに何本あるのか」
「返却が遅れているのは全体の何割か」。どれも**多くの行を 1 つの数字にまとめる**質問です。

この章で扱うのが**集約 (aggregation)** です。集約は「行の集合を 1 行にたたむ」操作だと考えてください。
51805 行の貸出記録が、たたまれて 1 行の「51805」になります。どうたたむかを決めるのが `GROUP BY` です。

## 行の集合を 1 つの値にする

「支払いは全部で何件で、合計いくらか」を知りたいとします。1 行ずつ見ていては答えが出ません。
**集約関数 (aggregate function)** は、表の全行から 1 つの値を計算します。

```sql
SELECT count(*)              AS payments,
       sum(amount)           AS total,
       round(avg(amount), 2) AS average,
       min(amount)           AS min,
       max(amount)           AS max
FROM payment;
```

```
 payments |   total   | average | min  |  max
----------+-----------+---------+------+-------
    51061 | 170962.39 |    3.35 | 0.00 | 11.99
```

51061 行あった `payment` が 1 行になりました。これが集約です。
基本の 5 つは `count`（件数）、`sum`（合計）、`avg`（平均）、`min`（最小）、`max`（最大）です。

`count` には 3 つの書き方があり、**数えるものが違います**。取り違えると、エラーが出ないまま答えが狂います。

```sql
SELECT count(*)                    AS rows,
       count(return_date)          AS returned,
       count(DISTINCT customer_id) AS customers
FROM rental;
```

```
 rows  | returned | customers
-------+----------+-----------
 51805 |    51564 |       997
```

- `count(*)` … 行を数えます。値は見ません。51805 行です。
- `count(列)` … その列が **NULL でない行だけ** を数えます。返却日が入っている 51564 件です。
  差の 241 件が、まだ返ってきていない貸出です。
- `count(DISTINCT 列)` … その列の**異なる値の個数**です。997 人の顧客が借りています。
  `customer` は 999 人なので、1 度も借りていない顧客が 2 人いると分かります。

ここが落とし穴です。NULL の行を飛ばすのは `count(列)` だけではありません。
`sum`・`avg`・`min`・`max` も同じです。例外は 2 つ。値を見ない `count(*)` は全行を数えます。
`array_agg` と `json_agg` は NULL も**そのまま配列に入れます** 。

飛ばした結果、計算する相手が 1 つも残らないこともあります。
`film` の `original_language_id`（原語）は 1000 行すべてが NULL です。

```sql
SELECT count(*)                    AS rows,
       count(original_language_id) AS non_null,
       sum(original_language_id)   AS total
FROM film;
```

```
 rows | non_null | total
------+----------+-------
 1000 |        0 |
```

`total` は空欄、つまり **NULL** です。0 ではありません。「足せる値が 1 つも無かった」からです。
金額を画面に出すときは `coalesce(sum(amount), 0)` と書くのが定石です。
`count` だけは例外で、数える相手が無ければ 0 を返します。

```quiz
id: count-column-vs-star
type: predict
sql: SELECT count(return_date) FROM rental;
question: |
  `rental` は 51805 行あり、そのうち 241 件はまだ返却されていません（`return_date` が NULL）。
  `count(return_date)` はいくつを返すでしょうか。
choices: ["241", "51564", "51805", "997"]
answer: 1
explain: |
  51564 です。`count(列)` はその列が NULL の行を数えないので、51805 − 241 = 51564 になります。
  241 は逆に「NULL の行数」で、これを出したいなら `count(*) - count(return_date)` と書きます。
  51805 は `count(*)` の答え、997 は `count(DISTINCT customer_id)` の答えです。
  `count(*)` を `count(列)` に書き換えても**エラーは出ません**。静かに数が減るだけなので、
  どちらを書いているかは毎回意識してください。
```

```quiz
id: avg-skips-null
type: predict
sql: SELECT avg(x) FROM (VALUES (10), (NULL), (20)) AS t(x);
question: |
  10、NULL、20 の 3 行から平均を取ります。`avg(x)` はいくつを返すでしょうか。

  （`(VALUES (10), (NULL), (20)) AS t(x)` は、その場で作った 3 行 1 列の表です。
  `AS t(x)` で表に `t`、1 列目に `x` という名前を付けています。）
choices: ["10", "15", "30", "NULL"]
answer: 1
explain: |
  15 です。NULL の行は飛ばされ、**分母にも入りません**。30 ÷ 3 = 10 ではなく 30 ÷ 2 = 15 になります。
  10 は「NULL を 0 とみなして 3 で割った」答えで、そう扱いたいなら `avg(coalesce(x, 0))` と自分で書きます。
  30 は `sum(x)` の答え、NULL は「値が 1 つでも NULL なら結果も NULL」と考えた答えです。
  集約関数は NULL の行を無視するだけで、結果まで NULL にはしません（全行が NULL のときを除く）。
```

```quiz
id: sum-all-null
type: predict
sql: SELECT sum(original_language_id) FROM film;
question: |
  `film` の `original_language_id` は 1000 行すべてが NULL です。
  `sum(original_language_id)` は何を返すでしょうか。
choices: ["0", "NULL", "1000", "エラーになる"]
answer: 1
explain: |
  NULL です。`sum` は NULL の行を無視するので、足す相手が 1 つも残らず、
  「合計が無い」という意味の NULL を返します。0 ではありません。合計を 0 で受けたいなら
  `coalesce(sum(...), 0)` と書きます。1000 は行数（`count(*)`）で、`sum` は行を数えません。
  NULL を足してもエラーにはなりません。静かに NULL が返るので、画面が空欄になって初めて気付きます。
```

## GROUP BY でグループごとに 1 行にする

前の節では表全体を 1 行にたたみました。しかし実際に欲しいのは
「レーティングごとの本数」のような**種類ごとの数字**です。`GROUP BY` は、たたむ前に行を仲間分けします。

```sql
SELECT rating,
       count(*)              AS films,
       round(avg(length), 1) AS avg_length
FROM film
GROUP BY rating
ORDER BY films DESC;
```

```
 rating | films | avg_length
--------+-------+------------
 PG-13  |   223 |      120.4
 NC-17  |   210 |      113.2
 R      |   195 |      118.7
 PG     |   194 |      112.0
 G      |   178 |      111.1
```

`GROUP BY rating` は 1000 行を `rating` の値ごとに 5 つの束に分け、集約関数を**束ごとに 1 回ずつ**計算します。

ここが要点です。**GROUP BY を書いた瞬間、結果の 1 行は「元の 1 行」ではなく「1 グループ」を表すようになります。**
`count(*)` は「全部で何行か」ではなく「このグループに何行あるか」に意味が変わります。

グループは `GROUP BY` に書いた列の**値**から作られます。表にある値ではなく、
`WHERE` を通り抜けた行の値です。

```sql
SELECT rating,
       count(*) AS films,
       string_agg(title, ', ' ORDER BY title) AS titles
FROM film
WHERE length <= 47
GROUP BY rating
ORDER BY rating;
```

```
 rating | films |                                      titles
--------+-------+----------------------------------------------------------------------------------
 G      |     2 | DIVORCE SHINING, DOWNHILL ENOUGH
 PG     |     3 | IRON MOON, SHANGHAI TYCOON, SUSPECTS QUILLS
 PG-13  |     5 | HALLOWEEN NUTS, HAWK CHILL, KWAI HOMEWARD, LABYRINTH LEAGUE, RIDGEMONT SUBMARINE
 NC-17  |     2 | ALIEN CENTER, HANOVER GALAXY
```

5 行ではなく 4 行です。47 分以下の `R` の作品が 1 本も無いので、`R` のグループ自体ができません。
**空のグループは作られない**、と覚えてください。「0 件」という行が欲しいなら、
グループの一覧を持つ表から外部結合する必要があります（第 3 章）。

並びがアルファベット順（`G`, `NC-17`, `PG`, `PG-13`）でないことにも気付いてください。
`rating` は `mpaa_rating` という **ENUM 型** で、取れる値をあらかじめ決めた列です。
大小は文字ではなく定義順、つまり `G` → `PG` → `PG-13` → `R` → `NC-17` で決まります。

集約関数は NULL の行を飛ばしますが、**`GROUP BY` は NULL どうしを 1 つのグループにまとめます**。

`string_agg` は文字列を集める集約関数です。中身をそのまま見せられるので検算に便利です。
配列で受け取るなら `array_agg` ですが、前の節のとおりこちらは NULL を飛ばしません。
`LEFT JOIN` で相手がいなかった行を集めると、空の配列ではなく `{NULL}` が返ります。

```sql
SELECT f.title,
       array_agg(i.inventory_id)             AS by_array,
       string_agg(i.inventory_id::text, ',') AS by_string
FROM film f
LEFT JOIN inventory i ON i.film_id = f.film_id
WHERE f.title = 'ALICE FANTASIA'
GROUP BY f.film_id;
```

```
     title      | by_array | by_string
----------------+----------+-----------
 ALICE FANTASIA | {NULL}   |
```

```quiz
id: group-by-null-rows
type: predict
sql: SELECT count(*) FROM film GROUP BY original_language_id;
question: |
  `film` の `original_language_id` は 1000 行すべてが NULL です。
  `SELECT count(*) FROM film GROUP BY original_language_id;` は何を返すでしょうか。
choices: ["0", "1000", "1 行も返らない", "エラーになる"]
answer: 1
explain: |
  1 行だけ返り、その値は 1000 です。`GROUP BY` は NULL どうしを 1 つのグループにまとめるので、
  全 1000 行が入った束が 1 つでき、その中を数えて 1000 になります。
  0 は `count(DISTINCT original_language_id)` の答えです。こちらは集約関数なので NULL を飛ばし、
  数える値が 1 つも残りません。**同じ列でも、グループの数と `count(DISTINCT)` は一致しないこと**があります。
  「1 行も返らない」は空のグループの話で、行そのものは 1000 行あります。
  NULL の列で `GROUP BY` してもエラーにはなりません。
```

## 評価順序と、SELECT に書ける列

`GROUP BY` を書いたあと `SELECT` に好きな列を足すと、よくこう怒られます。

```sql
SELECT rating, title, count(*)
FROM film
GROUP BY rating;
```

```
ERROR:  column "film.title" must appear in the GROUP BY clause or be used in an aggregate function
```

理由は前の節のとおりです。結果の 1 行は 223 本の作品をまとめたグループであって、
そのグループの `title` は 1 つに決まりません。**決まらない値は書けない**、というだけの規則です。
`GROUP BY` を書いたら、`SELECT` に置けるのは次の 2 つだけになります。

1. `GROUP BY` に並べた列（グループの中で必ず同じ値）
2. 集約関数を通した式（グループから 1 つの値を作る）

ただし PostgreSQL は 1 つ例外を認めます。**主キーで `GROUP BY` すれば、同じ表の他の列はそのまま書けます。**

```sql
SELECT c.category_id, c.name, count(*) AS films
FROM category c
JOIN film_category fc ON fc.category_id = c.category_id
GROUP BY c.category_id
ORDER BY films DESC, c.name
LIMIT 3;
```

```
 category_id |  name  | films
-------------+--------+-------
           7 | Drama  |   152
          12 | Music  |   152
          16 | Travel |   151
```

`c.name` は `GROUP BY` に書いていないのに通ります。`category_id` が主キーなので、
その値が決まれば `name` も必ず 1 つに決まるからです。この「決まれば決まる」関係を
**関数従属性 (functional dependency)** と呼びます。PostgreSQL はこれを認識します。
主キー以外の列（例えば `c.name`）で `GROUP BY` した場合は認識されず、`c.last_update` を足すとエラーになります。

なぜこの規則になるのかは、SQL の**評価順序**を見ると一本につながります。

```
FROM      表を用意してつなぐ
  ↓
WHERE     行を捨てる          ← まだグループは無い。集約関数は書けない
  ↓
GROUP BY  残った行を束ねる
  ↓
HAVING    グループを捨てる    ← グループがあるので集約関数を書ける
  ↓
SELECT    列を計算する        ← ここで初めて別名が付く
  ↓
ORDER BY  並べる              ← SELECT の後なので別名を使える
  ↓
LIMIT     先頭だけ残す
```

`WHERE` が `SELECT` より先に動くので、`SELECT count(*) AS films` と付けた別名を `WHERE` では使えません。
逆に `ORDER BY` は `SELECT` より後なので `ORDER BY films DESC` と書けます。
（`GROUP BY` でも別名が使えますが、これは PostgreSQL が特別に許している書き方で、標準の順序とは別の話です。）

```quiz
id: groupby-select-columns
type: multi
question: |
  `SELECT ... FROM film GROUP BY rating` の `SELECT` に書ける式をすべて選んでください。
choices:
  - "rating"
  - "count(*)"
  - "max(title)"
  - "title"
answer: [0, 1, 2]
explain: |
  `GROUP BY` に並べた列と、集約関数を通した式だけが書けます。
  `max(title)` は集約関数なので、グループの中で題名がばらばらでも 1 つの値に決まります。
  `title` だけは書けません。1 つのグループに 178 本から 223 本の作品が入っていて、
  どの題名を返せばよいか決まらないからです。
```

```quiz
id: alias-in-where
type: choice
question: |
  `SELECT rating, count(*) AS films FROM film WHERE films > 200 GROUP BY rating;`
  を実行するとどうなりますか。
choices:
  - "エラーになる（`column \"films\" does not exist`）"
  - 200 より大きいグループだけが返る
  - 別名が無視され、5 行がそのまま返る
answer: 0
explain: |
  エラーです。別名は `SELECT` の段階で初めて付くもので、`WHERE` はその前に動きます。
  `WHERE` から見ると `films` という名前はまだこの世に存在しません。
  2 番目にはならないことがもう 1 つの理由からも分かります。`WHERE` が動く時点ではグループがまだ無く、
  「200 より大きいグループ」という判定自体ができません。
  3 番目のように条件が黙って無視されることは SQL では起きません。名前が無ければエラーになります。
```

## WHERE と HAVING の使い分け

`WHERE` と `HAVING` はどちらも行を捨てる句です。違いは**何を捨てるか**の 1 点だけです。

- `WHERE` … 束ねる**前**の、元の行を捨てる
- `HAVING` … 束ねた**後**の、グループを捨てる

「作品が 150 本以上あるジャンル」は、本数を数え終わるまで判定できません。だから `HAVING` です。

```sql
SELECT c.name, count(*) AS films
FROM film_category fc
JOIN category c ON c.category_id = fc.category_id
GROUP BY c.name
HAVING count(*) >= 150
ORDER BY films DESC, c.name;
```

```
   name   | films
----------+-------
 Drama    |   152
 Music    |   152
 Travel   |   151
 Children |   150
 Foreign  |   150
 Games    |   150
```

両方を同時に使うこともよくあります。「150 分以上の長編に限って、それが 40 本以上あるジャンル」はこうです。

```sql
SELECT c.name, count(*) AS long_films
FROM film f
JOIN film_category fc ON fc.film_id = f.film_id
JOIN category c ON c.category_id = fc.category_id
WHERE f.length >= 150
GROUP BY c.name
HAVING count(*) >= 40
ORDER BY long_films DESC, c.name;
```

```
    name     | long_films
-------------+------------
 Documentary |         46
 Music       |         45
 Games       |         40
```

数の動きを追ってください。150 分以上の作品は `film` に 250 本あります。
その 250 本にジャンルを付けると、1 本が複数のジャンルに属するので 586 行になります。
`GROUP BY` が束ねるのはこの 586 行で、束ねた結果を `HAVING count(*) >= 40` で絞りました。

判断のしかたはこうです。**1 行だけ見て判定できる条件は `WHERE` に、グループ全体を見ないと判定できない条件は `HAVING` に書きます。**
`length >= 150` は作品 1 本を見れば分かるので `WHERE`。`count(*) >= 40` はジャンル全体を数えないと分からないので `HAVING` です。

ここに落とし穴があります。**1 行で判定できる条件を `HAVING` に書いても動いてしまう**ことがあります。
`GROUP BY c.name HAVING c.name <> 'Horror'` はエラーになりません（`c.name` はグループで 1 つに決まるため）。
しかしこれは全グループを作ってから捨てる書き方で、`WHERE` に書くより無駄な仕事をします。
**捨てられる行は、できるだけ早く捨てる**のが原則です。

```quiz
id: where-or-having
type: choice
question: |
  「2 本以上の作品に出演している俳優」を探したい。
  `film_actor` を `GROUP BY actor_id` して数えるとき、この条件はどこに書きますか。
choices:
  - "`HAVING count(*) >= 2` と書く"
  - "`WHERE count(*) >= 2` と書く（先に絞る方が速いので）"
  - "`count(*) AS films` の別名を使って `WHERE films >= 2` と書く"
answer: 0
explain: |
  出演本数はグループを数え終わるまで分かりません。だから `HAVING` です。
  2 番目はエラーになります。`WHERE` は `GROUP BY` より先に動くので、その時点でグループはまだ存在せず、
  集約関数を書くことができません（`aggregate functions are not allowed in WHERE`）。
  3 番目もエラーです（`column "films" does not exist`）。別名は `SELECT` の段階で付くので `WHERE` からは見えません。
  仮に名前が見えたとしても、`WHERE` が捨てるのは束ねる前の 1 行なので、出演本数では絞れません。
```

```quiz
id: having-alias
type: choice
question: |
  `SELECT rating, count(*) AS films FROM film GROUP BY rating` に続けて
  「films が 200 より大きいものだけ」を出したい。`HAVING films > 200` と書くとどうなりますか。
choices:
  - "エラーになる（`column \"films\" does not exist`）"
  - 正しく動く。別名はどこでも使える
  - 条件が無視され、5 行がそのまま返る
answer: 0
explain: |
  エラーになります。別名は `SELECT` の段階で初めて付くもので、`HAVING` はその前に動くからです。
  `HAVING count(*) > 200` のように式をもう一度書いてください。
  2 番目は評価順序と食い違います。別名を使えるのは `SELECT` より後ろで動く `ORDER BY` だけです。
  3 番目のように条件が黙って無視されることはありません。名前が解決できない時点でエラーになります。
```

## FILTER で集約関数ごとに条件を付ける

「全体の件数」と「条件に合う件数」を並べて出したいことはよくあります。
`WHERE` で絞ると全体の件数まで減ってしまうので、この形は `WHERE` では書けません。
PostgreSQL では `FILTER` 句を使うと、集約関数 1 つずつに別々の条件を付けられます。

```sql
SELECT i.store_id,
       count(*)                                          AS rentals,
       count(*) FILTER (WHERE r.return_date IS NULL)     AS not_returned,
       count(CASE WHEN r.return_date IS NULL THEN 1 END) AS not_returned_old
FROM rental r
JOIN inventory i ON i.inventory_id = r.inventory_id
GROUP BY i.store_id
ORDER BY i.store_id;
```

```
 store_id | rentals | not_returned | not_returned_old
----------+---------+--------------+------------------
        1 |   25761 |          126 |              126
        2 |   26044 |          115 |              115
```

`rental` に店舗の列は無いので `inventory` をつないでいます。**店舗を決めているのは DVD です。**
貸出 1 件は在庫の DVD 1 本に対応し、その DVD は必ずどこか 1 つの店舗の持ち物だからです。
`rental.staff_id` から `staff.store_id` をたどる道もありますが、この題材でそれをやると答えが変わります。
貸出を担当した従業員は 2 人しかおらず、その 2 人の `store_id` は 25 と 33 で、
`customer` や `inventory` が使っている店舗番号（1 と 2）とつながらないからです。
店舗ごとの集計は `inventory.store_id` を使ってください。

`not_returned` と `not_returned_old` は同じ答えです。下は `FILTER` が無かった時代の書き方で、
条件に合わないときに NULL を返す `CASE` を作り、`count(列)` が NULL を飛ばす性質（第 1 節）を利用しています。
`FILTER` の方が読みやすく、`ELSE NULL` の書き忘れという事故も起きません。新しく書くなら `FILTER` を使ってください。

なお `WHERE r.return_date IS NULL` を外側に書いてしまうと、未返却の行しか残らないので
`rentals` まで 126 と 115 になります。**`FILTER` は「その集約関数だけ」に効く** 、が要点です。

```quiz
id: filter-write
type: sql
question: |
  `rental` から「貸出の総数」と「まだ返却されていない貸出の数」の 2 列を、
  1 回の問い合わせで出す SQL を書いてください。`FILTER` を使ってください。
starter: |
  SELECT count(*) AS rentals,
  FROM rental;
solution: |
  SELECT count(*) AS rentals,
         count(*) FILTER (WHERE return_date IS NULL) AS not_returned
  FROM rental;
explain: |
  `count(*) FILTER (WHERE return_date IS NULL)` です。答えは 51805 と 241 でした。
  `count(*) - count(return_date)` でも同じ 241 が出ます。どちらでも構いませんが、
  `FILTER` は条件を目で追えるので、条件が複雑になるほど読みやすくなります。
  `WHERE return_date IS NULL` を外側に書くと、総数まで 241 になってしまいます。
```

## 結合してから集約するときの罠

第 3 章で「結合すると行が増えることがある」と学びました。増えた状態で集約すると、
**エラーは出ないまま合計だけが水増しされます**。集約で最も多い事故です。

`film` は 1000 行で、レンタル料金の合計はこうです。

```sql
SELECT count(*) AS rows, sum(rental_rate) AS total_rate FROM film;
```

```
 rows | total_rate
------+------------
 1000 |    2980.00
```

ここに「ジャンルも見たいから」と `film_category` をつないでみます。

```sql
SELECT count(*) AS rows, sum(f.rental_rate) AS total_rate
FROM film f
JOIN film_category fc ON fc.film_id = f.film_id;
```

```
 rows | total_rate
------+------------
 2367 |    7077.33
```

合計が 2980.00 から 7077.33 に増えました。作品は 1 本も増えていません。
1 つの作品に複数のジャンルが付いているため、`film` の 1 行が `film_category` の行数だけ複製されたのです。

1 本で確かめると分かりやすいです。

```sql
SELECT f.title, count(*) AS rows, f.rental_rate, sum(f.rental_rate) AS summed
FROM film f
JOIN film_category fc ON fc.film_id = f.film_id
WHERE f.title = 'ACADEMY DINOSAUR'
GROUP BY f.film_id;
```

```
      title       | rows | rental_rate | summed
------------------+------+-------------+--------
 ACADEMY DINOSAUR |    3 |        0.99 |   2.97
```

この作品は 3 つのジャンルに属しているので、0.99 が 3 回足されて 2.97 になりました。

見分け方は単純です。**集約する前に、結合後の行数を数えてください。**
`count(*)` が元の表の行数より多ければ、その状態で `sum` を取ると二重計上になります。

数えるだけなら `count(DISTINCT f.film_id)` で正しく 1000 が出ます。
しかし `sum` には同じ逃げ道がありません（`sum(DISTINCT ...)` は「異なる金額」を 1 回ずつ足すだけで、
同じ料金の別作品まで消えてしまいます）。合計を正しく出すには、
つなぐ前にそれぞれの表で集約しておく必要があります。その書き方は第 5 章で扱います。

```quiz
id: join-then-count
type: predict
sql: SELECT count(*) FROM film f JOIN film_category fc ON fc.film_id = f.film_id;
question: |
  `film` は 1000 行、`film_category` は 2367 行あります。
  この 2 つを `film_id` で内部結合した結果は何行になるでしょうか。
choices: ["1000", "1367", "2367", "2367000"]
answer: 2
explain: |
  2367 行です。`film_category` の 1 行は必ず 1 本の作品に対応するので、
  結合しても `film_category` の行数のまま変わりません。作品の側が複製されています。
  1000 は「作品の数」で、`count(DISTINCT f.film_id)` の答えです。
  1367 は 2367 − 1000、つまり「増えた分」を答えた数です。結合は引き算ではありません。
  2367000 は結合条件を書き忘れたとき（交差結合）の行数です。
```

```quiz
id: double-count-symptoms
type: multi
question: |
  1 対多の結合をしたあとに集約したとき、二重計上が起きているかを確かめる方法として
  有効なものをすべて選んでください。
choices:
  - 結合後の `count(*)` が、元の表の行数より多くないか見る
  - 1 件だけ `WHERE` で絞り、手で計算した値と合うか見る
  - "`sum` の結果が NULL になっていないか見る"
answer: [0, 1]
explain: |
  行数の増加は二重計上の直接の原因なので、まず `count(*)` を見るのが確実です。
  1 件に絞って手計算と突き合わせるのも有効で、上の `ACADEMY DINOSAUR` で見たとおり原因まで分かります。
  3 番目は関係ありません。`sum` が NULL になるのは足す値が 1 つも無いときで、
  二重計上はむしろ値が増える現象です。エラーにも NULL にもならないから厄介なのです。
```

## 小計と総計を 1 回で出す

店舗ごと・レーティングごとの在庫数と、店舗ごとの小計と、全体の合計。
これを別々に問い合わせて手で足すのは面倒ですし、間違えます。
`GROUP BY` には**複数のまとめ方を一度に指定する**書き方があります。

```sql
SELECT i.store_id, f.rating, count(*) AS copies
FROM inventory i
JOIN film f ON f.film_id = i.film_id
WHERE f.rating IN ('G', 'PG')
GROUP BY ROLLUP (i.store_id, f.rating)
ORDER BY i.store_id, f.rating;
```

```
 store_id | rating | copies
----------+--------+--------
        1 | G      |    394
        1 | PG     |    444
        1 |        |    838
        2 | G      |    397
        2 | PG     |    480
        2 |        |    877
          |        |   1715
```

`rating` が空欄の行が店舗ごとの小計、両方とも空欄の行が総計です。
`ROLLUP (a, b)` は `(a, b)`、`(a)`、`()` の 3 通りのまとめ方をまとめて実行します。
左から順に列を落としていくので、階層のある集計（店舗 → レーティング）にちょうど合います。

3 つの書き方があります。

| 書き方 | 作るグループの組み合わせ |
|---|---|
| `GROUPING SETS ((a, b), (a), ())` | 書いたとおりの組み合わせだけ |
| `ROLLUP (a, b)` | `(a, b)`、`(a)`、`()` |
| `CUBE (a, b)` | `(a, b)`、`(a)`、`(b)`、`()` |

`ROLLUP` は `GROUPING SETS` の略記です。`CUBE` は全部の組み合わせを作るので、
上の例を `CUBE` にすると「レーティングだけの小計」が 2 行増えて 9 行になります。

注意点が 1 つあります。小計行の空欄は **NULL** です。
元のデータにも NULL がある列だと、「小計の NULL」と「データの NULL」が見分けられません。
そのための関数が `GROUPING()` です。引数に並べた列を左から順に上位のビットへ割り当て、
**まとめられた（その行では見出しを持たない）列のビットを 1 にした整数**を返します。
`GROUPING(i.store_id, f.rating)` なら `i.store_id` が 2 の位、`f.rating` が 1 の位です。
上の例では、明細行が 0、`rating` だけをまとめた店舗小計が 1、両方をまとめた総計が 2 + 1 = 3 を返します。

```quiz
id: rollup-row-count
type: choice
question: |
  店舗が 2 つ、レーティングが 5 種類あり、その全部の組み合わせに在庫があります。
  `GROUP BY ROLLUP (store_id, rating)` は何行返しますか。
choices: ["10 行", "11 行", "13 行", "18 行"]
answer: 2
explain: |
  13 行です。明細が 2 × 5 = 10 行、店舗ごとの小計が 2 行、総計が 1 行で合わせて 13 行です。
  10 行は普通の `GROUP BY store_id, rating` の答えで、小計も総計も付きません。
  11 行は明細 10 行に総計 1 行だけを足した数です。`ROLLUP (a, b)` は `(a)` でまとめた小計、
  つまり店舗ごとの 2 行も作るので、これを数え落としています。
  18 行は `CUBE` の答えで、レーティングだけの小計 5 行がさらに加わります。
```
