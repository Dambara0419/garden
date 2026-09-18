---
title: ウィンドウ関数
summary: 行を残したまま、順位・前月比・累積・移動平均を計算する
docs:
  - title: 3.5. Window Functions
    url: https://www.postgresql.org/docs/18/tutorial-window.html
  - title: 4.2.8. Window Function Calls
    url: https://www.postgresql.org/docs/18/sql-expressions.html#SYNTAX-WINDOW-FUNCTIONS
  - title: 7.2.5. Window Function Processing
    url: https://www.postgresql.org/docs/18/queries-table-expressions.html#QUERIES-WINDOW
  - title: 9.22. Window Functions
    url: https://www.postgresql.org/docs/18/functions-window.html
---

第 4 章の集約は、たくさんの行を 1 行にたたむ道具でした。
「レーティングごとの平均上映時間」は出せます。
しかし「この作品は、同じレーティングの平均より長いのか短いのか」は出せません。
たたんだ時点で 1 本 1 本の作品が消えてしまうからです。

ウィンドウ関数は、行を残したまま集計する道具です。
順位付け、前月比、累積和、移動平均。業務の集計表でほしくなるものは、だいたいここに入っています。
この章を読み終えると、GROUP BY では書けなかった問い合わせが書けるようになります。

## 集約は行をたたみ、ウィンドウは行を残す

同じ問いを 2 通りで書くと違いがはっきりします。まず集約です。

```sql
SELECT rating, count(*) AS films, round(avg(length), 1) AS avg_len
FROM film
GROUP BY rating
ORDER BY rating;
```

```
 rating | films | avg_len
--------+-------+---------
 G      |   178 |   111.1
 PG     |   194 |   112.0
 PG-13  |   223 |   120.4
 R      |   195 |   118.7
 NC-17  |   210 |   113.2
```

1000 行が 5 行になりました。作品の題名はもう取り出せません。

次に同じ平均を、ウィンドウ関数で出します。

```sql
SELECT title, rating, length,
       round(avg(length) OVER (PARTITION BY rating), 1) AS avg_len
FROM film
ORDER BY title
LIMIT 5;
```

```
      title       | rating | length | avg_len
------------------+--------+--------+---------
 ACADEMY DINOSAUR | PG     |     86 |   112.0
 ACE GOLDFINGER   | G      |     48 |   111.1
 ADAPTATION HOLES | NC-17  |     50 |   113.2
 AFFAIR PREJUDICE | G      |    117 |   111.1
 AFRICAN EGG      | G      |    130 |   111.1
```

返るのは 1000 行のままです（ここでは `LIMIT 5` で先頭だけ見ています）。
各行に、その行と同じレーティングの平均が横に付きました。
`ACADEMY DINOSAUR` は 86 分で、PG の平均 112.0 分より短い、と 1 行の中で比べられます。

書き方は「集約関数 + `OVER (...)`」です。`OVER` が付いた瞬間、その関数は行をたたむのをやめます。

- `OVER ()` … 中身が空なら、対象は結果全体です。`count(*) OVER ()` は全体の行数になります。
- `OVER (PARTITION BY 列)` … その列の値が同じ行どうしを 1 つのかたまりとして計算します。
  かたまりのことを**パーティション** と呼びます。`GROUP BY` の「まとめる単位」と同じ考えですが、
  行はたたまれません。

落とし穴が 1 つあります。**`WHERE` はウィンドウ関数より先に働きます。**
`WHERE rating = 'G'` と書けば、ウィンドウ関数が見るのは残った 178 行だけです。
「全体に対する割合」を出したいのに `WHERE` で絞ってしまい、分母が変わっていた、という間違いがよく起きます。

```quiz
id: where-before-window
type: predict
sql: |
  SELECT count(*) OVER () AS a,
         count(*) OVER (PARTITION BY rating) AS b
  FROM film
  WHERE rating = 'G'
  LIMIT 1;
question: |
  `film` は全部で 1000 行、`rating = 'G'` の作品は 178 本あります。
  この問い合わせが返す 1 行は、どの値の組になるでしょうか。
choices: ["(1000, 178)", "(178, 178)", "(1000, 1000)", "(178, 1000)"]
answer: 1
explain: |
  どちらも 178 です。`WHERE` が先に働いて 178 行に絞られ、ウィンドウ関数はその 178 行しか見ません。
  `OVER ()` は「結果全体」であって「表全体」ではない、というのがここの要点です。
  `(1000, 178)` を選んだ人は、`OVER ()` が `film` の 1000 行を見ていると考えました。
  表全体に対する割合がほしいなら、`WHERE` で絞らずに `CASE` などで数え分けます。
```

```quiz
id: write-partition-by
type: sql
question: |
  各作品の題名と、その作品と同じ `rating` が付いた作品の本数を、横に並べた表がほしいです。
  1 文で書いてください。並び順は問いません。
starter: |
  SELECT title,
  FROM film;
solution: SELECT title, count(*) OVER (PARTITION BY rating) FROM film;
explain: |
  `SELECT title, count(*) OVER (PARTITION BY rating) FROM film;` です。1000 行返ります。
  `GROUP BY rating` と書くと 5 行になってしまい、題名を出せません。
  `OVER` を付けると `count(*)` は行をたたまなくなる、という違いをここで固定してください。
```

## 順位を付ける

「売上の多い順に番号を振る」は集約では書けません。順位付けはウィンドウ関数の独壇場です。
よく使うのは 3 つで、違いは**同着のとき** だけに出ます。

| 関数 | 同着のとき |
|---|---|
| `row_number()` | 同着でも 1、2、3 と別々の番号を振る |
| `rank()` | 同着に同じ順位を振り、次の順位はその分だけ飛ぶ |
| `dense_rank()` | 同着に同じ順位を振り、次の順位は飛ばない |

ジャンルごとの作品数で実際に見ます。この店のジャンル別作品数には同着がいくつもあります。

```sql
WITH per_category AS (
    SELECT c.name, count(*) AS films
    FROM film_category fc
    JOIN category c ON c.category_id = fc.category_id
    GROUP BY c.name
)
SELECT name, films,
       row_number() OVER (ORDER BY films DESC) AS rn,
       rank()       OVER (ORDER BY films DESC) AS rk,
       dense_rank() OVER (ORDER BY films DESC) AS dr
FROM per_category
ORDER BY films DESC, name;
```

```
    name     | films | rn | rk | dr
-------------+-------+----+----+----
 Drama       |   152 |  1 |  1 |  1
 Music       |   152 |  2 |  1 |  1
 Travel      |   151 |  3 |  3 |  2
 Children    |   150 |  5 |  4 |  3
 Foreign     |   150 |  6 |  4 |  3
 Games       |   150 |  4 |  4 |  3
 Action      |   149 |  8 |  7 |  4
 Sci-Fi      |   149 |  7 |  7 |  4
 Animation   |   148 |  9 |  9 |  5
 Classics    |   147 | 11 | 10 |  6
 Family      |   147 | 10 | 10 |  6
 New         |   147 | 12 | 10 |  6
 Documentary |   145 | 14 | 13 |  7
 Sports      |   145 | 13 | 13 |  7
 Comedy      |   143 | 15 | 15 |  8
 Horror      |   142 | 16 | 16 |  9
```

152 本が 2 つ並んでいます。`rank` はどちらも 1 位とし、次の 151 本を 3 位にしました。
`dense_rank` は同じく 1 位とし、次を 2 位にしました。作品数の値は 9 種類あり、
`dense_rank` の最大値も 9 になっています。

**`OVER` の中の `ORDER BY` は、結果の並び順を決めません。**
上の例は `OVER` の中が `ORDER BY films DESC`、文末が `ORDER BY films DESC, name` とわざと違えてあります。
`OVER` の中は「この関数が順位を数えるときの並び」、文末は「表示の並び」で、別のものです。
文末の `ORDER BY` を消すと表示の順序は保証されなくなりますが、`rk` や `dr` の値は変わりません。

`row_number` の列を見てください。150 本の 3 ジャンルに付いた番号は 4・5・6 ですが、
`Games` が 4 で `Children` が 5 です。**同着の中でどの行が先になるかは `OVER` の `ORDER BY` では決まりません。**
そのため手元で実行すると、この `rn` の列だけは上と違う組み合わせになることがあります。
第 0 章で「数字が本文と違ったらデータが変わっている」と書きましたが、**この列はその例外** です。
`rn` が本文と違っても `make reset-data` は要りません。番号まで決めたいなら
`row_number() OVER (ORDER BY films DESC, name)` のように、重複しないところまで並べ替えの列を足します。

`PARTITION BY` と組み合わせると「グループごとの順位」になります。
`rank() OVER (PARTITION BY category ORDER BY sales DESC)` なら、ジャンルごとに 1 位から番号が振り直されます。

```quiz
id: rank-vs-dense-rank
type: predict
sql: |
  WITH per_category AS (
      SELECT c.name, count(*) AS films
      FROM film_category fc
      JOIN category c ON c.category_id = fc.category_id
      GROUP BY c.name
  ), ranked AS (
      SELECT films,
             rank()       OVER (ORDER BY films DESC) AS rk,
             dense_rank() OVER (ORDER BY films DESC) AS dr
      FROM per_category
  )
  SELECT DISTINCT rk, dr FROM ranked WHERE films = 150;
question: |
  作品数は多い順に 152、152、151、150、150、150、… と並んでいます。
  作品数 150 のジャンルの `rank` と `dense_rank` はいくつになるでしょうか。
choices: ["(3, 3)", "(4, 3)", "(4, 4)", "(5, 4)"]
answer: 1
explain: |
  `rank` は 4、`dense_rank` は 3 です。
  `rank` は「自分より大きい値の行数 + 1」なので、152 が 2 つと 151 が 1 つ、合わせて 3 行の次で 4 位です。
  `dense_rank` は「自分より大きい値の種類 + 1」なので、152 と 151 の 2 種類の次で 3 位です。
  `(3, 3)` は同着の 152 を 1 行と数えてしまった場合、`(4, 4)` は 2 つを取り違えた場合の値です。
  `(5, 4)` は同着の 150 を数え始めてしまった場合で、同着の 3 行はすべて同じ 4 位になります。
```

```quiz
id: ranking-facts
type: multi
question: |
  順位付けの 3 つの関数について、正しい説明をすべて選んでください。
choices:
  - row_number は、値が同着でも 1 つずつ違う番号を振る
  - rank は、同着があると次の順位がその分だけ飛ぶ
  - dense_rank の最大値は、順位付けに使った値の種類の数と一致する
  - 同着の行では rank と dense_rank が必ず同じ値になる
answer: [0, 1, 2]
explain: |
  はじめの 3 つが正しい説明です。
  上の実行結果では作品数が 152 から 142 まで 9 種類あり、`dense_rank` の最大値も 9 でした。
  4 番目は違います。150 本の行は `rank` が 4、`dense_rank` が 3 で、値が食い違っていました。
  同着どうしが同じ値になるだけで、`rank` と `dense_rank` の間で一致するとは限りません。
```

## 前の行・次の行を見る

「前月と比べてどうか」は、集約では書けません。
前の月の値は別の行にあり、SQL は普通ひとつの行しか見ないからです。
`lag` と `lead` は、この「別の行」を取ってくる関数です。

- `lag(列)` … 並び順で 1 つ前の行の値
- `lead(列)` … 並び順で 1 つ後ろの行の値

2026 年の月ごとの売上で前月比を出します。月は `date_trunc('month', payment_date)` で作ります。
`date_trunc` は日時を指定した単位に切り落とす関数で、`2026-03-17 09:12:00+00` は
`2026-03-01 00:00:00+00` になります。

```sql
WITH monthly AS (
    SELECT date_trunc('month', payment_date) AS month,
           sum(amount) AS total
    FROM payment
    WHERE payment_date >= DATE '2026-01-01'
    GROUP BY date_trunc('month', payment_date)
)
SELECT month::date AS month,
       total,
       lag(total) OVER (ORDER BY month) AS prev_total,
       total - lag(total) OVER (ORDER BY month) AS diff,
       round((total / lag(total) OVER (ORDER BY month) - 1) * 100, 1) AS pct
FROM monthly
ORDER BY month;
```

```
   month    |  total  | prev_total |  diff   |  pct
------------+---------+------------+---------+-------
 2026-01-01 | 2255.39 |            |         |
 2026-02-01 | 2059.00 |    2255.39 | -196.39 |  -8.7
 2026-03-01 | 2366.97 |    2059.00 |  307.97 |  15.0
 2026-04-01 | 2051.04 |    2366.97 | -315.93 | -13.3
 2026-05-01 | 2380.18 |    2051.04 |  329.14 |  16.0
 2026-06-01 | 2105.73 |    2380.18 | -274.45 | -11.5
 2026-07-01 | 2409.88 |    2105.73 |  304.15 |  14.4
```

1 月の `prev_total` は空欄です。前の行が無いので NULL になります。
NULL を含む引き算は NULL なので、`diff` も `pct` も NULL になりました。
0 を入れておきたいなら第 3 引数に既定値を書きます。`lag(total, 1, 0)` です。
第 2 引数は「いくつ前を見るか」で、既定は 1 です。

注意すべき点が 3 つあります。

- `lag` と `lead` に `ORDER BY` は事実上必須です。省略しても構文としては通りますが、
  「1 つ前」がどの行かは決まらなくなり、結果は当てになりません。
- `PARTITION BY` を忘れると、別の顧客や別の店舗の行をまたいで「1 つ前」を取ってしまいます。
  顧客ごとの前回の貸出を見たいなら `OVER (PARTITION BY customer_id ORDER BY rental_date)` です。
  これはエラーにならず、静かに間違った値を返します。
- **`lag` が数えるのは行であって期間ではありません。** `lag(total, 12)` は「12 行前の行」です。
  月の行が 1 つも欠けていない表なら前年同月になりますが、支払いが 1 件も無い月はそもそも行ができないので、
  そこを挟むと 12 行前は前年同月ではなくなります。これもエラーにならず、静かにずれます。
  期間でそろえたいなら、欠けた月を 0 で埋めた表を先に作ってから `lag` を使ってください。

```quiz
id: lag-counts-rows
type: predict
sql: |
  WITH monthly(month, total) AS (
      VALUES (DATE '2026-01-01', 100),
             (DATE '2026-02-01', 200),
             (DATE '2026-04-01', 400)
  )
  SELECT lag(total) OVER (ORDER BY month) AS prev
  FROM monthly
  ORDER BY month DESC
  LIMIT 1;
question: |
  月ごとの売上が 1 月 100、2 月 200、4 月 400 の 3 行しかない表です。3 月の行はありません。
  4 月の行の `lag(total)` は何を返すでしょうか。
choices: ["200", "NULL", "400", "0"]
answer: 0
explain: |
  200、つまり 2 月の値です。`lag` が取るのは「1 か月前」ではなく「1 行前」です。
  3 月の行が無いので、4 月の 1 行前は 2 月になりました。
  NULL にも 0 にもならず、エラーも出ません。前月比のつもりで書いた式が、
  黙って 2 か月前との比較に変わります。
  売上が 1 件も無い月がありうるデータでは、月の一覧を作って穴を埋めてから `lag` を使ってください。
```

```quiz
id: lag-first-row
type: predict
sql: |
  WITH monthly AS (
      SELECT date_trunc('month', payment_date) AS month,
             sum(amount) AS total
      FROM payment
      WHERE payment_date >= DATE '2026-01-01'
      GROUP BY date_trunc('month', payment_date)
  )
  SELECT lag(total) OVER (ORDER BY month) AS prev
  FROM monthly
  ORDER BY month
  LIMIT 1;
question: |
  2026 年で最初の月は 1 月、その月の売上は 2255.39 です。
  いちばん古い月の行で `lag(total)` は何を返すでしょうか。
choices: ["NULL", "2255.39", "2059.00", "0"]
answer: 0
explain: |
  NULL です。1 つ前の行が存在しないからです。0 ではありません。
  `2255.39` を選んだ人は「前の行が無いなら自分自身」と考えましたが、そうはなりません。
  0 にしたいときは `lag(total, 1, 0)` のように第 3 引数で既定値を渡します。
  前月比を割り算で出すときは、この NULL がそのまま結果に伝わることに注意してください。
```

```quiz
id: lag-partition-pitfall
type: choice
question: |
  顧客ごとに「前回の貸出からの間隔」を出したくて、
  `lag(rental_date) OVER (ORDER BY rental_date)` と書きました。
  `PARTITION BY customer_id` を書き忘れています。何が起きますか。
choices:
  - エラーは出ず、別の顧客の貸出を前回として拾った値が返る
  - PARTITION BY が無いというエラーになる
  - 顧客ごとに区切られるので、書いても書かなくても同じ結果になる
  - 全部の行で NULL になる
answer: 0
explain: |
  エラーは出ません。店全体を 1 つの並びとみなし、直前の行が誰の貸出であっても前回として拾います。
  結果は「店で誰かが借りてから次に誰かが借りるまでの間隔」になり、
  ほしかった値とはまったく別のものです。
  エラーにならず静かに間違うので、`PARTITION BY` の書き忘れは自分で気付くしかありません。
  ウィンドウ関数を書いたら「どの範囲を見ているか」を毎回口に出して確かめてください。
```

## フレーム — どこからどこまでを計算に入れるか

`OVER` に `ORDER BY` を書くと、`sum` の意味が変わります。累積和になります。

```sql
WITH monthly AS (
    SELECT date_trunc('month', payment_date) AS month, sum(amount) AS total
    FROM payment
    WHERE payment_date >= DATE '2026-01-01'
    GROUP BY date_trunc('month', payment_date)
)
SELECT month::date AS month, total,
       sum(total) OVER ()                 AS whole,
       sum(total) OVER (ORDER BY month)   AS upto
FROM monthly
ORDER BY month;
```

```
   month    |  total  |  whole   |   upto
------------+---------+----------+----------
 2026-01-01 | 2255.39 | 15628.19 |  2255.39
 2026-02-01 | 2059.00 | 15628.19 |  4314.39
 2026-03-01 | 2366.97 | 15628.19 |  6681.36
 2026-04-01 | 2051.04 | 15628.19 |  8732.40
 2026-05-01 | 2380.18 | 15628.19 | 11112.58
 2026-06-01 | 2105.73 | 15628.19 | 13218.31
 2026-07-01 | 2409.88 | 15628.19 | 15628.19
```

同じ `sum(total)` なのに、`ORDER BY` の有無で答えが変わりました。
この違いを説明するのが**フレーム** です。
フレームは「その行から見て、パーティションのどこからどこまでを計算に入れるか」の指定です。

既定のフレームはどちらの場合も `RANGE BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW`、
つまり「先頭から現在行まで」です。変わるのは **CURRENT ROW が指す範囲** の方です。
`RANGE` は `ORDER BY` の値が同じ行どうしを**同着 (peer)** として 1 かたまりに扱い、
`CURRENT ROW` は「現在行と同着の行の、最後の 1 行まで」を指します。
`ORDER BY` を書かなければ全行が互いに同着になるので、フレームはパーティション全体になります。
これが `OVER ()` で合計が出る理由です。

数え方はもう 1 つあります。`ROWS` は同着を気にせず**物理的な行数** で数えます。
違いが出るのは同着があるときです。ジャンル別作品数（152、152、151、150、150、150、…）で見ます。

```sql
WITH per_category AS (
    SELECT c.name, count(*) AS films
    FROM film_category fc
    JOIN category c ON c.category_id = fc.category_id
    GROUP BY c.name
)
SELECT films,
       sum(films) OVER (ORDER BY films DESC) AS range_sum,
       sum(films) OVER (ORDER BY films DESC ROWS UNBOUNDED PRECEDING) AS rows_sum
FROM per_category
ORDER BY rows_sum;
```

```
 films | range_sum | rows_sum
-------+-----------+----------
   152 |       304 |      152
   152 |       304 |      304
   151 |       455 |      455
   150 |       905 |      605
   150 |       905 |      755
   150 |       905 |      905
   149 |      1203 |     1054
   149 |      1203 |     1203
```

（16 行のうち上から 8 行です。`ROWS UNBOUNDED PRECEDING` は
`ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW` の短い書き方です。）

152 が 2 つ並ぶところを見てください。`RANGE` はどちらも 304 です。
2 つを同着として一気に足し込むからです。`ROWS` は 152 と 304 に分かれます。1 行ずつ足していくからです。

同着がありうる列で累積和を出すときは、ほしい形で選びます。
同着の行に同じ値が付いてよいなら `RANGE`、1 行ごとに増える累計がほしいなら `ROWS` です。
ただし `ROWS` は「どちらの 152 が先か」で答えが変わり、その順番は SQL では決まっていません。
**`ROWS` を使うなら `ORDER BY` を一意になるまで足す。** これが実務での定石です。

最後に、フレームが効く関数は限られています。フレームを見るのは `sum` や `avg` などの集約関数と、
次の節以降で出てくる `first_value` / `last_value` / `nth_value` だけです。
`row_number` / `rank` / `dense_rank` / `lag` / `lead` にフレームを書いてもエラーにはならず、黙って無視されます。
前の節で `row_number` が同着の 3 行に 4・5・6 と別々の番号を振ったのはそのためです。

```quiz
id: default-frame-facts
type: multi
question: |
  フレームの既定について、正しい説明をすべて選んでください。
choices:
  - 既定のフレームは RANGE BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW である
  - OVER に ORDER BY を書かないと、フレームはパーティション全体になる
  - 既定の RANGE では、sum などの集約関数は同着の行に同じ値を返す
  - 既定のフレームは ROWS で数えるので、同着があっても 1 行ずつ足される
answer: [0, 1, 2]
explain: |
  はじめの 3 つが正しい説明です。
  既定は `ORDER BY` の有無にかかわらず `RANGE BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW` ですが、
  `ORDER BY` が無いと全行が互いに同着になり、結果としてパーティション全体が入ります。
  3 番目が集約関数に限られることに注意してください。`row_number` はフレームを見ないので、
  同着の行にも別々の番号を振ります。
  4 番目は違います。既定は `ROWS` ではなく `RANGE` です。
  1 行ずつ足したいなら `ROWS UNBOUNDED PRECEDING` と自分で書く必要があります。
```

```quiz
id: range-peer-sum
type: predict
sql: |
  WITH per_category AS (
      SELECT c.name, count(*) AS films
      FROM film_category fc
      JOIN category c ON c.category_id = fc.category_id
      GROUP BY c.name
  ), cum AS (
      SELECT films, sum(films) OVER (ORDER BY films DESC) AS range_sum
      FROM per_category
  )
  SELECT DISTINCT range_sum FROM cum WHERE films = 152;
question: |
  作品数がいちばん多いのは 152 本のジャンルで、2 つあります。
  既定のフレーム（`RANGE`）で累積和を取ると、この 2 行の `range_sum` はいくつになるでしょうか。
  `DISTINCT` を付けているので、2 行の値が違えば 2 行返ります。
choices: ["152", "304", "456", "2367"]
answer: 1
explain: |
  どちらの行も 304 で、返るのは 1 行だけです。
  `RANGE` は同着の行をまとめてフレームに入れるので、152 + 152 = 304 が両方に付きます。
  `152` は `ROWS` にしたときの 1 行目の値です。`ROWS` なら 152 と 304 の 2 行が返ります。
  `456` は 152 が 3 つあると数えた場合の値です。152 のジャンルは Drama と Music の 2 つだけです。
  `2367` は 16 ジャンル全部を足した数で、`OVER ()` のときの値です。
```

## 移動平均 — フレームを自分で書く

フレームを自分で書けるようになると、移動平均が書けます。
「その月を含む直近 3 か月の平均」なら、フレームは「2 行前から現在行まで」です。

```sql
WITH monthly AS (
    SELECT date_trunc('month', payment_date) AS month, sum(amount) AS total
    FROM payment
    WHERE payment_date >= DATE '2026-01-01'
    GROUP BY date_trunc('month', payment_date)
)
SELECT month::date AS month, total,
       round(avg(total) OVER (ORDER BY month ROWS BETWEEN 2 PRECEDING AND CURRENT ROW), 2) AS ma3
FROM monthly
ORDER BY month;
```

```
   month    |  total  |   ma3
------------+---------+---------
 2026-01-01 | 2255.39 | 2255.39
 2026-02-01 | 2059.00 | 2157.20
 2026-03-01 | 2366.97 | 2227.12
 2026-04-01 | 2051.04 | 2159.00
 2026-05-01 | 2380.18 | 2266.06
 2026-06-01 | 2105.73 | 2178.98
 2026-07-01 | 2409.88 | 2298.60
```

1 月の `ma3` は 2255.39、つまり 1 月の売上そのままです。
フレームは「2 行前から」ですが、前に行が無ければその分は単に入りません。
2 月は 2 行分、3 月からようやく 3 行分の平均になります。
移動平均の最初の数行は平均する行数が足りない、というのは押さえておいてください。

ここでも数えているのは行です。`ROWS BETWEEN 2 PRECEDING AND CURRENT ROW` は
「2 か月前から」ではなく「2 行前から」という意味です。
この表は 2022 年 1 月から 2026 年 7 月まで 55 か月が 1 つも欠けていないので結果は一致しますが、
支払いが 1 件も無い月があるデータでは、3 行が 3 か月分とは限りません。
期間でそろえたいなら `RANGE BETWEEN INTERVAL '2 months' PRECEDING AND CURRENT ROW` と書きます。
`ROWS` は行を数え、`RANGE` は `ORDER BY` の値そのものを見る、という違いがここでも効きます。

```quiz
id: moving-average-first-row
type: predict
sql: |
  WITH monthly AS (
      SELECT date_trunc('month', payment_date) AS month, sum(amount) AS total
      FROM payment
      WHERE payment_date >= DATE '2026-01-01'
      GROUP BY date_trunc('month', payment_date)
  )
  SELECT round(avg(total) OVER (ORDER BY month
                                ROWS BETWEEN 2 PRECEDING AND CURRENT ROW), 2) AS ma3
  FROM monthly
  ORDER BY month
  LIMIT 1;
question: |
  2026 年の月ごとの売上は、1 月から順に 2255.39、2059.00、2366.97、… です。
  3 か月移動平均を取ったとき、いちばん古い 1 月の行の値はいくつになるでしょうか。
choices: ["2255.39", "2157.20", "2227.12", "NULL"]
answer: 0
explain: |
  2255.39、つまり 1 月の売上そのままです。
  フレームは「2 行前から現在行まで」ですが、1 月より前に行が無いので、フレームに入るのは 1 月の 1 行だけです。
  1 行の平均はその値自身になります。`2157.20` は 2 月の値（1 月と 2 月の平均）です。
  `NULL` にはなりません。行が足りなくてもエラーにも NULL にもならず、あるだけで計算されます。
  移動平均の先頭が実は平均になっていない、というのはグラフにしたときに効いてきます。
```

## 先頭と末尾の値を取る

フレームの中の特定の行を取る関数もあります。`first_value`、`last_value`、`nth_value` です。
ここで多くの人がつまずきます。

```sql
WITH monthly AS (
    SELECT date_trunc('month', payment_date) AS month, sum(amount) AS total
    FROM payment
    WHERE payment_date >= DATE '2026-01-01'
    GROUP BY date_trunc('month', payment_date)
)
SELECT month::date AS month, total,
       first_value(total) OVER w AS first_v,
       last_value(total)  OVER w AS last_v,
       last_value(total)  OVER (ORDER BY month
                                ROWS BETWEEN UNBOUNDED PRECEDING
                                         AND UNBOUNDED FOLLOWING) AS last_fixed
FROM monthly
WINDOW w AS (ORDER BY month)
ORDER BY month;
```

```
   month    |  total  | first_v | last_v  | last_fixed
------------+---------+---------+---------+------------
 2026-01-01 | 2255.39 | 2255.39 | 2255.39 |    2409.88
 2026-02-01 | 2059.00 | 2255.39 | 2059.00 |    2409.88
 2026-03-01 | 2366.97 | 2255.39 | 2366.97 |    2409.88
 2026-04-01 | 2051.04 | 2255.39 | 2051.04 |    2409.88
 2026-05-01 | 2380.18 | 2255.39 | 2380.18 |    2409.88
 2026-06-01 | 2105.73 | 2255.39 | 2105.73 |    2409.88
 2026-07-01 | 2409.88 | 2255.39 | 2409.88 |    2409.88
```

`last_v` が、その行の `total` と同じ値になっています。最後の月の 2409.88 にはなりません。
理由はフレームです。既定のフレームは「先頭から現在行まで」なので、
その中の最後の行は現在行そのものです。`last_value` は正しく仕事をしています。
範囲の指定が思っていたものと違っただけです。

末尾の値がほしいなら、フレームを末尾まで広げます。それが `last_fixed` の書き方です。
`first_value` が素直に動いて見えるのは、フレームの先頭がたまたまパーティションの先頭と一致しているからです。
`PARTITION BY` を付けたときも同じで、「そのグループの最後の値」を各行に付けたいなら、
`ROWS BETWEEN UNBOUNDED PRECEDING AND UNBOUNDED FOLLOWING` まで広げる必要があります。

`nth_value(total, 2)` は、フレームの中の 2 行目を返します。フレームに 2 行目がまだ無い
1 月の行では NULL になります。

最後に `WINDOW` 句です。上の例で `OVER w` と書けたのは、
末尾に `WINDOW w AS (ORDER BY month)` と名前を付けたからです。
同じウィンドウ指定を何度も書くとずれが起きます。名前を付けて使い回してください。
`WINDOW` 句は `HAVING` の後ろ、`ORDER BY` の前に書きます。

```quiz
id: last-value-frame
type: choice
question: |
  `last_value(total) OVER (ORDER BY month)` が、いつも現在行の値を返してしまいます。
  原因はどれですか。
choices:
  - 既定のフレームの終わりが現在行なので、その最後の行は現在行だから
  - last_value は ORDER BY を無視して、いつも現在行を返す関数だから
  - ORDER BY が昇順なので、降順に書き直さないと末尾を取れないから
  - WINDOW 句で名前を付けないと last_value が末尾を見ないから
answer: 0
explain: |
  既定のフレームが `RANGE BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW` だからです。
  この範囲の最後の行は現在行なので、`last_value` は現在行の値を返します。
  `ROWS BETWEEN UNBOUNDED PRECEDING AND UNBOUNDED FOLLOWING` と書いてフレームを末尾まで広げれば、
  パーティションの最後の値が取れます。
  降順にするのは回避策になりますが、`first_value` に書き換える必要があり、原因の説明にはなっていません。
  `WINDOW` 句は同じ指定を使い回すための書き方で、フレームの範囲とは関係ありません。
```

## ウィンドウ関数を WHERE で使えない理由

「ジャンルごとの売上上位 3 作品」を出したくなります。順位は `rank` で付けられます。
そのまま `WHERE` で絞りたくなりますが、これは通りません。

```sql
SELECT title FROM film WHERE row_number() OVER (ORDER BY title) <= 3;
```

```
ERROR:  window functions are not allowed in WHERE
```

`HAVING` でも同じエラーになります。理由は評価の順序です。
SELECT 文は、書いた順ではなく次の順で処理されます。

```
FROM / JOIN  →  WHERE  →  GROUP BY  →  集約  →  HAVING
             →  ウィンドウ関数  →  SELECT の列  →  DISTINCT  →  ORDER BY  →  LIMIT
```

`WHERE` が働く時点では、ウィンドウ関数はまだ計算されていません。
無いものは条件に書けません。`WHERE` と `HAVING` がウィンドウ関数より先にあるのは偶然ではなく、
ウィンドウ関数が「絞り込みが終わった結果の集合」に対して働く関数だからです。

**ウィンドウ関数の結果を `WHERE` で直接絞る方法はありません。**
計算する問い合わせと、その結果を絞る問い合わせに分けます。第 5 章の CTE かサブクエリで包みます。

```sql
WITH film_sales AS (
    SELECT c.name AS category, f.title, sum(p.amount) AS sales
    FROM payment p
    JOIN rental r         ON r.rental_id = p.rental_id
    JOIN inventory i      ON i.inventory_id = r.inventory_id
    JOIN film f           ON f.film_id = i.film_id
    JOIN film_category fc ON fc.film_id = f.film_id
    JOIN category c       ON c.category_id = fc.category_id
    GROUP BY c.name, f.title
), ranked AS (
    SELECT category, title, sales,
           rank() OVER (PARTITION BY category ORDER BY sales DESC) AS rk
    FROM film_sales
)
SELECT category, title, sales
FROM ranked
WHERE rk <= 3
ORDER BY category, sales DESC;
```

```
  category   |        title         | sales
-------------+----------------------+--------
 Action      | CAT CONEHEADS        | 640.78
 Action      | HUSTLER PARTY        | 500.16
 Action      | GOODFELLAS SALUTE    | 469.17
 Animation   | WITCHES PANIC        | 503.04
 Animation   | SCORPION APOLLO      | 468.17
 Animation   | INNOCENT USUAL       | 461.20
 Children    | DOGMA FAMILY         | 498.06
 Children    | SATURDAY LAMBS       | 469.19
 Children    | HEARTBREAKERS BRIGHT | 457.15
```

全部で 48 行、16 ジャンルにちょうど 3 作品ずつ返ります（上は先頭の 9 行です）。
`ranked` の中で `rank` を計算し終えてから、外側の `WHERE rk <= 3` で絞っています。
外側から見れば `rk` はただの列なので、何の問題もありません。

第 5 章では、同じ「各ジャンルの上位 2 作品」を `LATERAL` で書きました。
ジャンルの一覧が別の表にあり、各ジャンルから数件ずつ取れればよいなら `LATERAL` が素直です。
順位そのものを列として見せたいときや、全行に順位を付けてから絞りたいときはウィンドウ関数を選びます。

`rank` ではなく `row_number` を使うと、同着があっても必ず 3 作品に切り詰められます。
どちらが正しいかは業務次第です。「上位 3 作品」が「3 件だけ」なら `row_number`、
「3 位まで（同着なら 4 件でもよい）」なら `rank` です。
この店のデータでは各ジャンルの 3 位に同着が無いので、今回はどちらでも 48 行になります。

なお `WITCHES PANIC` は Animation にも Documentary にも入っています。
`film_category` は 1000 作品に対して 2367 行あり、1 作品が複数のジャンルを持つからです。

```quiz
id: window-in-where
type: choice
question: |
  `SELECT title FROM film WHERE row_number() OVER (ORDER BY title) <= 3;`
  を実行するとどうなりますか。
choices:
  - エラーになる
  - 題名順に 3 行返る
  - 1000 行すべて返る
  - 0 行返る
answer: 0
explain: |
  `ERROR:  window functions are not allowed in WHERE` というエラーになります。
  `WHERE` はウィンドウ関数より先に評価されるので、その時点で `row_number` の値はまだ存在しません。
  3 行返ってほしいなら、`row_number` を計算する問い合わせをサブクエリか CTE にして、
  外側で `WHERE rn <= 3` と絞ります。
  なお `LIMIT 3` でも 3 行にはなりますが、`PARTITION BY` を使ったグループごとの上位は取れません。
```

```quiz
id: evaluation-order
type: choice
question: |
  次のうち、ウィンドウ関数の計算より **後** に行われる処理はどれですか。
choices:
  - ORDER BY による並べ替え
  - WHERE による絞り込み
  - GROUP BY によるグループ化
  - HAVING による絞り込み
answer: 0
explain: |
  ウィンドウ関数より後なのは `ORDER BY` と `LIMIT`、それに `DISTINCT` です。
  だから `count(*) OVER ()` は `LIMIT 5` を付けても全体の行数を返します。
  `WHERE`・`GROUP BY`・`HAVING` はどれも先に働くので、その中でウィンドウ関数は使えません。
  「絞り込みはウィンドウ関数より先、並べ替えは後」と覚えると、
  どこで包む必要があるかを迷わなくなります。
```
