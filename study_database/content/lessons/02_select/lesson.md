---
title: 行を絞る・列を選ぶ
summary: SELECT 文で必要な行と列だけを取り出し、並べ、加工する
docs:
  - title: 7.3. Select Lists
    url: https://www.postgresql.org/docs/18/queries-select-lists.html
  - title: 7.5. Sorting Rows (ORDER BY)
    url: https://www.postgresql.org/docs/18/queries-order.html
  - title: 9.7. Pattern Matching
    url: https://www.postgresql.org/docs/18/functions-matching.html
  - title: 8.3. Character Types
    url: https://www.postgresql.org/docs/18/datatype-character.html
---

この章では `SELECT` 文を一通り使えるようにします。1 つの表から、ほしい行だけ・ほしい列だけを取り出し、
並べ替え、件数を絞り、必要なら計算した列を足す。ここまでが 1 つの表でできることのすべてです。

複数の表をつなぐ話は第 3 章、合計や件数をまとめる話は第 4 章です。
この章の範囲は「1 つの表を、見たい形に整える」ことだけです。
それでも実務の問い合わせの半分はこの範囲で書けます。

## 列を選び、行を絞る

表から必要なところだけ取り出したい。`SELECT` 文がやっていることは、突き詰めると 2 つの操作です。

- **射影 (projection)** … 縦に切る。ほしい列だけを残す。`SELECT` の後ろの列リストが担当します
- **選択 (selection)** … 横に切る。条件に合う行だけを残す。`WHERE` が担当します

この 2 つは**関係代数**の基本操作です。関係代数は「表を入れると表が出てくる操作」の体系で、
リレーショナルデータベースの土台になっている考え方です。
PostgreSQL は受け取った SQL を、最終的にこうした操作の組み合わせに分解して実行します。

これを知っていると、問い合わせが思い通りにならないときの切り分けができます。
**行数が合わないなら `WHERE` を疑い、列が足りないなら列リストを疑う**。
2 つは独立していて、片方を直してももう片方は変わりません。

上映時間が 3 時間を超える作品を探してみます。

```sql
SELECT title, length, rental_rate
FROM film
WHERE length > 180
ORDER BY length DESC, title
LIMIT 5;
```

```
     title      | length | rental_rate
----------------+--------+-------------
 CHICAGO NORTH  |    185 |        4.99
 CONTROL ANTHEM |    185 |        4.99
 DARN FORRESTER |    185 |        4.99
 GANGS PRIDE    |    185 |        2.99
 HOME PITY      |    185 |        4.99
```

`film` は 15 列ありますが、射影で 3 列に絞りました。
条件に合う行は全部で 39 行あり、そのうち 5 行だけを表示しています。

列リストに `*` と書くと全列が返ります。手で確かめるときは便利ですが、
アプリケーションから呼ぶ問い合わせに `*` を書くのはやめてください。
後から列が 1 つ増えただけで、返る列の数も順番も変わってしまうからです。ほしい列は必ず書きます。

```quiz
id: projection-and-selection
type: choice
question: |
  関係代数の「射影」と「選択」は、SQL のどこに対応しますか。
choices:
  - 射影が SELECT の列リスト、選択が WHERE
  - 射影が WHERE、選択が SELECT の列リスト
  - 射影が ORDER BY、選択が WHERE
  - 射影が SELECT の列リスト、選択が LIMIT
answer: 0
explain: |
  射影は列を選ぶ操作なので `SELECT` の列リスト、選択は行を絞る操作なので `WHERE` です。
  日本語の「選択」は列を選ぶことのように聞こえますが、逆なので気をつけてください。
  `ORDER BY` は並べ替え、`LIMIT` は件数の打ち切りで、どちらも行や列を選ぶ操作ではありません。
```

```quiz
id: and-narrows
type: predict
sql: SELECT count(*) FROM film WHERE rental_rate = 0.99 AND rating = 'G';
question: |
  `film` のうち `rental_rate` が 0.99 の作品は 341 本、`rating` が 'G' の作品は 178 本あります。
  両方に当てはまる作品は何本でしょうか。
choices: ["64", "178", "341", "519"]
answer: 0
explain: |
  64 本です。`AND` は両方を満たす行だけを残すので、結果はどちらの数よりも必ず小さくなります。
  178 や 341 は、片方の条件しか効いていないときに出る数です。
  519 は 2 つを足した数ですが、`OR` に書き換えても 519 にはなりません（実際は 455 本）。
  重なっている 64 本を二重に数えてしまうからです。
```

## 条件を組み立てる

`WHERE` には条件を書きます。使える比較演算子は次のとおりです。

| 書き方 | 意味 |
|---|---|
| `=` `<>` | 等しい / 等しくない。`!=` も同じ意味で使えます |
| `<` `<=` `>` `>=` | 大小 |
| `BETWEEN a AND b` | `a <= 列 AND 列 <= b` と同じ。両端を含みます |
| `IN (a, b, c)` | どれかに一致する |
| `IS NULL` `IS NOT NULL` | 値が無いかどうか |

条件は `AND` `OR` `NOT` でつなげます。ここに最初の落とし穴があります。
**`AND` は `OR` より先に結び付きます**。掛け算が足し算より先なのと同じです。

```sql
SELECT count(*) FROM film
WHERE rating = 'G' OR rating = 'PG' AND rental_rate = 0.99;
```

この条件は `rating = 'G' OR (rating = 'PG' AND rental_rate = 0.99)` と解釈され、240 行になります。
「G か PG で、かつ 0.99 のもの」のつもりなら括弧が要ります。

```sql
SELECT count(*) FROM film
WHERE (rating = 'G' OR rating = 'PG') AND rental_rate = 0.99;
```

こちらは 126 行です。エラーにはならず、静かに違う答えを返します。
`AND` と `OR` を混ぜたら括弧を書く、と決めておくのが安全です。

もう 1 つの落とし穴が NULL です。NULL は「値が無い」ことを表す印で、
**どんな値とも等しくなりません。NULL 同士でも等しくなりません**。

```sql
SELECT count(*) FROM rental WHERE return_date = NULL;   -- 0
SELECT count(*) FROM rental WHERE return_date IS NULL;  -- 241
```

`return_date = NULL` はエラーになりません。ただ 1 行も返らないだけです。
まだ返却されていない貸出は 241 件あるのに、0 件だと報告してしまいます。
値が無いことを調べたいときは必ず `IS NULL` を使ってください。

同じ理由で、`WHERE rating <> 'G'` のような条件は NULL の行を落とします。
`film.rating` に NULL はありませんが、NULL を含む列でこれをやると、
「G ではない行」のつもりが「値があって、かつ G ではない行」になります。

```quiz
id: and-or-precedence
type: predict
sql: |
  SELECT count(*) FROM film
  WHERE rating = 'G' OR rating = 'PG' AND rental_rate = 0.99;
question: |
  `rating` が 'G' の作品は 178 本、'PG' は 194 本、そのうち `rental_rate` が 0.99 なのは 62 本です。
  この問い合わせは何行を返すでしょうか。
choices: ["62", "126", "178", "240"]
answer: 3
explain: |
  240 行です。`AND` が先に結び付くので `rating = 'G' OR (rating = 'PG' AND rental_rate = 0.99)`、
  つまり 178 + 62 になります。126 は括弧を付けて `(G or PG) and 0.99` にしたときの数です。
  括弧を書き忘れてもエラーにはならないので、この 2 つは黙って食い違います。
```

```quiz
id: null-conditions
type: multi
question: |
  `rental` のうち、まだ返却されていない 241 行だけを取り出したい。
  正しく 241 行を返す条件をすべて選んでください。
choices:
  - "WHERE return_date IS NULL"
  - "WHERE return_date = NULL"
  - "WHERE NOT (return_date IS NOT NULL)"
  - "WHERE return_date <> return_date"
answer: [0, 2]
explain: |
  値が無いことを調べられるのは `IS NULL` だけです。3 番目はそれを二重に否定しただけで、同じ 241 行になります。
  `return_date = NULL` は比較の結果が真でも偽でもなく「不明」になるため、1 行も返りません。
  4 番目も同じ理由で 0 行です。NULL は自分自身とも等しくならないので、
  「必ず成り立つはず」に見える条件が成り立ちません。
```

## 文字列を探す

「題名に love が入っている作品」のような検索は `LIKE` で書きます。
`%` が 0 文字以上の任意の並び、`_` がちょうど 1 文字です。

```sql
SELECT title FROM film WHERE title LIKE 'ACADEMY%';   -- ACADEMY DINOSAUR
SELECT title FROM film WHERE title LIKE 'ZOR__ ___';  -- ZORRO ARK
```

ここで必ず引っかかるのが**大文字小文字の区別**です。`LIKE` は区別します。
`film.title` はすべて大文字で入っているので、次の 2 つは結果が違います。

```sql
SELECT count(*) FROM film WHERE title LIKE '%love%';   -- 0
SELECT count(*) FROM film WHERE title ILIKE '%love%';  -- 10
```

`ILIKE` は大文字小文字を無視する PostgreSQL 独自の演算子です。
検索窓から来た文字列をそのまま `LIKE` に渡すと、利用者が小文字で入力した瞬間に 0 件になります。
`ILIKE` を使うか、`lower(title) LIKE lower('%love%')` のように両側をそろえてください。

もっと細かい条件が要るときは正規表現の `~` 演算子が使えます。
`~` が「一致する」、`!~` が「一致しない」、大文字小文字を無視する `~*` もあります。

```sql
SELECT title FROM film WHERE title ~ '^A.*N$' ORDER BY title;
```

```
       title
-------------------
 AGENT TRUMAN
 ALLEY EVOLUTION
 ANONYMOUS HUMAN
 APOLLO TEEN
 ARGONAUTS TOWN
 ATTRACTION NEWTON
```

A で始まり N で終わる題名が 6 件でした。`^` が先頭、`$` が末尾を表します。
`LIKE` で書けることは `LIKE` で書いてください。正規表現は読みにくく、索引も効きにくくなります。

```quiz
id: like-is-case-sensitive
type: predict
sql: SELECT count(*) FROM film WHERE title LIKE '%love%';
question: |
  `film.title` に love を含む作品は、大文字小文字を無視して数えると 10 本あります。
  この問い合わせは何を返すでしょうか。
choices: ["0", "1", "10", "46"]
answer: 0
explain: |
  0 です。`LIKE` は大文字小文字を区別し、`film.title` は `GRAFFITI LOVE` のようにすべて大文字だからです。
  10 が返ると思った人は `ILIKE` の挙動を考えていました。
  検索機能でこれをやると、利用者には「該当なし」としか見えません。エラーが出ないぶん見つけにくい不具合です。
```

## 文字列の型と、見えない空白

文字列の列を作るとき、PostgreSQL には 3 つの型があります。

| 型 | 長さの制限 | 短い値を入れたとき |
|---|---|---|
| `text` | 無し | そのまま入る |
| `varchar(n)` | n 文字まで | そのまま入る |
| `character(n)` | n 文字 | **足りない分が空白で埋められる** |

`character(n)`（`char(n)` とも書きます）だけが特殊です。
`character(8)` の列に `'A1'` を入れると、実際には `'A1      '` が保存されます。
そしてこの空白は、画面で見てもほとんど分かりません。

自分の手で確かめてください。Playground で次を実行します。

```sql
CREATE TABLE lab.padding_demo (
    t text,
    v varchar(10),
    c character(10)
);

INSERT INTO lab.padding_demo (t, v, c) VALUES ('ab', 'ab', 'ab');

SELECT octet_length(t) AS t_bytes,
       octet_length(v) AS v_bytes,
       octet_length(c) AS c_bytes
FROM lab.padding_demo;
```

```
 t_bytes | v_bytes | c_bytes
---------+---------+---------
       2 |       2 |      10
```

`character(10)` の列だけ 10 バイト入っています。ところが `length(c)` を見ると 2 です。
`length()` は `character(n)` に対してだけ末尾の空白を無視するからです。
`'[' || c || ']'` と連結しても `[ab]` としか出ません。連結のときに空白が落ちるためです。
つまり **`character(n)` の空白埋めは、普通に見ているぶんには隠れています**。

隠れているのに、外に出た瞬間に問題になります。
アプリケーションのドライバは空白を落とさずに受け取るので、
プログラム側で `"A1      " == "A1"` が偽になり、突然データが一致しなくなります。

結論はかんたんです。**新しく表を作るときは `text` を使ってください**。
`varchar(n)` は文字数の上限を DB に守らせたいときだけ、`character(n)` は使わないでください。
PostgreSQL では `text` と `varchar` の性能差はありません。

古い資料には「Pagila の `language.name` は `character(20)` だから末尾に空白が入る」と書かれています。
この環境のデータでは違います。確かめ方はこうです。

```sql
SELECT attname, format_type(atttypid, atttypmod) AS type
FROM pg_attribute
WHERE attrelid = 'language'::regclass AND attnum > 0 AND NOT attisdropped
ORDER BY attnum;
```

```
   attname   |           type
-------------+--------------------------
 language_id | integer
 name        | text
 last_update | timestamp with time zone
```

`text` でした。空白は入りません。列の型を思い込みで決めつけず、`format_type` で確かめる癖を付けてください。

```quiz
id: char-padding-bytes
type: predict
sql: SELECT octet_length('ab'::character(10));
question: |
  `'ab'` を `character(10)` として扱い、実際に何バイトあるかを数えます。いくつになるでしょうか。
choices: ["0", "2", "10", "12"]
answer: 2
explain: |
  10 です。`character(10)` は足りない 8 文字を空白で埋めるからです。
  2 を選んだ人は `length()` の答えを考えていました。
  `length('ab'::character(10))` は末尾の空白を無視するので 2 を返し、空白埋めを隠してしまいます。
  実際に入っているバイト数を見たいときは `octet_length()` を使ってください。
```

## 並べる、そして絞る

**表の行には順序がありません**。並び順がほしいなら `ORDER BY` で必ず指定します。

```sql
SELECT film_id, title FROM film LIMIT 5;
```

```
 film_id |      title
---------+-----------------
     483 | JERICHO MULAN
     310 | FEVER EMPIRE
     349 | GANGS PRIDE
     475 | JAPANESE RUN
       7 | AIRPLANE SIERRA
```

`film_id` の 1 番から 5 番ではありません。PostgreSQL は表に置いてある順に読んだだけです。
この並びは保証されていないので、あなたの手元では違う 5 行が出るかもしれません。
**`ORDER BY` の無い `LIMIT` は、毎回同じ行が返ることを保証しません。**
「先頭 10 件」を取りたいときは、何の先頭なのかを必ず書いてください。

`ORDER BY` には列を複数並べられます。前の列が同じだったときに次の列を見ます。
`ASC` が昇順（既定）、`DESC` が降順です。

```sql
SELECT title, rental_rate, length
FROM film
ORDER BY rental_rate DESC, length ASC, title
LIMIT 5;
```

```
        title        | rental_rate | length
---------------------+-------------+--------
 IRON MOON           |        4.99 |     46
 HANOVER GALAXY      |        4.99 |     47
 ACE GOLDFINGER      |        4.99 |     48
 MIDSUMMER GROUNDHOG |        4.99 |     48
 PELICAN COMFORTS    |        4.99 |     48
```

料金が高い順、同じ料金なら短い順、それも同じなら題名順です。
最後に必ず値が重ならない列（ここでは題名）を置くと、並びが 1 つに決まります。
**`LIMIT` を使う問い合わせでは、この「決め手の列」を置いてください。**
置かないと、同着の行のうちどれが返るかがそのときの気分で変わります。

NULL は値の大小の外にあるので、どこに置くかを別に決める必要があります。
PostgreSQL の既定は **`ASC` なら最後 (`NULLS LAST`)、`DESC` なら最初 (`NULLS FIRST`)** です。
「いちばん大きい値」の側に NULL が来ると覚えてください。実際に確かめます。

```sql
SELECT rental_id, return_date
FROM rental
WHERE rental_id BETWEEN 11496 AND 11500
ORDER BY return_date DESC;
```

```
 rental_id |      return_date
-----------+------------------------
     11496 |
     11498 | 2022-08-25 02:27:54+00
     11500 | 2022-08-24 21:54:22+00
     11499 | 2022-08-24 02:37:12+00
     11497 | 2022-08-21 18:52:30+00
```

未返却の 11496 が先頭に来ました。「返却が新しい順」の一覧を作ったつもりが、
先頭に未返却が並ぶのは困ります。`NULLS LAST` と書けば末尾に送れます。

```sql
ORDER BY return_date DESC NULLS LAST
```

件数を絞るのが `LIMIT`、先頭を読み飛ばすのが `OFFSET` です。
`ORDER BY title LIMIT 3 OFFSET 20` なら、題名順に並べた 21 件目から 3 件が返ります。
画面のページ送りはこの組み合わせで作ります。

重複を消したいときは `DISTINCT` です。`SELECT DISTINCT rating FROM film ORDER BY rating;` は 5 行、
`SELECT DISTINCT rating, rental_rate FROM film` は 15 行を返します。
`DISTINCT` は選んだ列の**組み合わせ**が重複しない行を残します。列を増やすと結果が増えます。

PostgreSQL にはもう 1 つ `DISTINCT ON` があります。
「グループごとに 1 行だけ」を取るための、標準 SQL には無い書き方です。

```sql
SELECT DISTINCT ON (rating) rating, title, length
FROM film
ORDER BY rating, length DESC, title;
```

```
 rating |      title       | length
--------+------------------+--------
 G      | CONTROL ANTHEM   |    185
 PG     | WORST BANGER     |    185
 PG-13  | CHICAGO NORTH    |    185
 R      | HOME PITY        |    185
 NC-17  | CRYSTAL BREAKING |    184
```

レーティングごとに、いちばん長い作品が 1 本ずつ出ました。
`DISTINCT ON (列)` は、その列の値が同じ行の中から**並べ替えた結果の先頭 1 行**を残します。
ですから `ORDER BY` の先頭は `DISTINCT ON` に書いた列と同じでなければならず、
その後ろに「どれを残したいか」を書きます。185 分の作品は G だけで 3 本あるので、
題名順という決め手を最後に置いて 1 本に決めています。

（`rating` の並びが G, PG, PG-13, R, NC-17 なのはアルファベット順ではないからです。
この列は決められた値しか入らない専用の型で、その型に定義された順に並びます。第 9 章で扱います。）

```quiz
id: nulls-default-order
type: choice
question: |
  `ORDER BY return_date` と `ORDER BY return_date DESC` を書いたとき、
  PostgreSQL は NULL の行をどこに置きますか。
choices:
  - 昇順では最後、降順では最初
  - 昇順では最初、降順では最後
  - どちらでも最初
  - どちらでも最後
answer: 0
explain: |
  既定は `ASC` なら `NULLS LAST`、`DESC` なら `NULLS FIRST` です。
  NULL を「いちばん大きい値」の位置に置く、と考えると両方まとめて覚えられます。
  他のデータベースでは既定が逆のこともあるので、移植するときは `NULLS FIRST` / `NULLS LAST` を明示してください。
```

```quiz
id: distinct-ratings
type: sql
question: |
  この店が扱っているレーティング（`film.rating`）の種類を、重複なく出す SQL を書いてください。
  並び順は問いません。
starter: |
  SELECT
  FROM film;
solution: SELECT DISTINCT rating FROM film;
explain: |
  `SELECT DISTINCT rating FROM film;` です。5 種類が返ります。
  `DISTINCT` は選んだ列の組み合わせで重複を判定するので、
  `SELECT DISTINCT rating, title` のように列を足すと、題名がすべて違うぶん 1000 行に戻ってしまいます。
  「種類を知りたい」ときは、知りたい列だけを選んでください。
```

## 式と関数で列を作る

`SELECT` の列リストには、列そのものだけでなく**式**を書けます。
計算した結果を新しい列として返せる、ということです。

```sql
SELECT customer_id, first_name || ' ' || last_name AS full_name
FROM customer
ORDER BY customer_id
LIMIT 3;
```

```
 customer_id |    full_name
-------------+------------------
           1 | MARY SMITH
           2 | PATRICIA JOHNSON
           3 | LINDA WILLIAMS
```

`||` が文字列の連結、`AS` が列の別名です。別名を付けないと `?column?` という名前で返ります。

算術で 1 つ落とし穴があります。**整数どうしの割り算は整数になります**。小数点以下は切り捨てです。

```sql
SELECT 7 / 2 AS int_div, 7.0 / 2 AS num_div, 7 % 2 AS rem;
```

```
 int_div |      num_div       | rem
---------+--------------------+-----
       3 | 3.5000000000000000 |   1
```

`film.length` は整数なので、上映時間を時間に直そうとして `length / 60` と書くと痛い目に遭います。

```sql
SELECT title, length, length / 60 AS hours_int, round(length / 60.0, 2) AS hours
FROM film WHERE title = 'ACADEMY DINOSAUR';
```

```
      title       | length | hours_int | hours
------------------+--------+-----------+-------
 ACADEMY DINOSAUR |     86 |         1 |  1.43
```

86 分が「1 時間」になりました。片方を小数にする（`60.0`）か、`length::numeric / 60` と型を変えてから割ります。
`round(値, 桁数)` は四捨五入で、桁数を指定するには値が `numeric` である必要があります。

型を変えるのが `CAST` です。`CAST('2026-07-01' AS date)` と書いても、
PostgreSQL 独自の短い書き方 `'2026-07-01'::date` と書いても同じです。実務では `::` をよく見ます。

日付から一部を取り出す道具も覚えてください。

```sql
SELECT rental_date,
       EXTRACT(YEAR FROM rental_date) AS yr,
       date_trunc('month', rental_date) AS month_start,
       rental_date::date AS d
FROM rental WHERE rental_id = 1;
```

```
      rental_date       |  yr  |      month_start       |     d
------------------------+------+------------------------+------------
 2022-05-24 21:53:30+00 | 2022 | 2022-05-01 00:00:00+00 | 2022-05-24
```

`EXTRACT` は年や月を**数値として**取り出します。`date_trunc` は指定した単位より下を切り捨て、
日時のまま返します。月ごとの集計では `date_trunc('month', ...)` が定番です。

最後に NULL を扱う 3 つの式です。

- `COALESCE(a, b)` … `a` が NULL なら `b` を返す。表示用の既定値に使います
- `NULLIF(a, b)` … `a` と `b` が等しければ NULL を返す。`100 / NULLIF(x, 0)` でゼロ除算を避けられます
- `CASE WHEN 条件 THEN 値 ... ELSE 値 END` … 条件で値を振り分ける

```sql
SELECT title, length,
       CASE WHEN length < 90 THEN '短編'
            WHEN length < 150 THEN '標準'
            ELSE '長編' END AS size
FROM film ORDER BY film_id LIMIT 4;
```

```
      title       | length | size
------------------+--------+------
 ACADEMY DINOSAUR |     86 | 短編
 ACE GOLDFINGER   |     48 | 短編
 ADAPTATION HOLES |     50 | 短編
 AFFAIR PREJUDICE |    117 | 標準
```

`CASE` は上から順に判定し、最初に当てはまった `THEN` を返します。
`ELSE` を書かないと、どれにも当てはまらない行は NULL になります。

```quiz
id: integer-division
type: predict
sql: SELECT length / 60 AS hours FROM film WHERE title = 'ACADEMY DINOSAUR';
question: |
  `ACADEMY DINOSAUR` の上映時間は 86 分です。`length / 60` は何を返すでしょうか。
choices: ["0", "1", "1.43", "86"]
answer: 1
explain: |
  1 です。`length` は整数、`60` も整数なので、割り算の結果も整数に切り捨てられます。
  1.43 を期待した人は、`length / 60.0` または `length::numeric / 60` と書く必要があります。
  エラーにならず、それらしい数が返るのがこの落とし穴の厄介なところです。
  金額や比率の計算で混ざり込むと、集計した後まで気付きません。
```

```quiz
id: coalesce-vs-nullif
type: choice
question: |
  `return_date` が NULL の行に「未返却」と表示し、それ以外は日時をそのまま出したい。
  どれを使いますか。
choices:
  - "COALESCE(return_date::text, '未返却')"
  - "NULLIF(return_date::text, '未返却')"
  - "CASE WHEN return_date THEN '未返却' END"
  - "return_date = NULL"
answer: 0
explain: |
  `COALESCE` は「左が NULL なら右を返す」なので、これがそのまま目的に合います。
  `NULLIF` は逆で、2 つが等しいときに NULL を作る式です。ゼロ除算よけなどに使います。
  3 番目は `WHEN` に真偽値が要るので、日時をそのまま書くと型が合わずエラーになります。
  4 番目は前の節のとおり、NULL との `=` は何も返しません。
```

## SQL が評価される順番

`AS` で付けた別名を `WHERE` で使おうとすると、必ずエラーになります。

```sql
SELECT rental_rate * 100 AS cents
FROM film
WHERE cents > 300;
```

```
ERROR:  column "cents" does not exist
```

ところが `ORDER BY` では同じ別名が使えます。

```sql
SELECT rental_rate * 100 AS cents
FROM film
ORDER BY cents DESC, film_id
LIMIT 3;
```

理由は、書いた順と処理される順が違うからです。SQL は次の順で評価されます。

```
FROM  →  WHERE  →  SELECT（列リストと別名）  →  ORDER BY  →  LIMIT
```

`WHERE` が動く時点では、まだ列リストを評価していないので `cents` という名前は存在しません。
`ORDER BY` は列リストの後なので、そのときには `cents` ができあがっています。
`WHERE` で使いたければ式をそのまま書いてください（`WHERE rental_rate * 100 > 300`）。

この順番はこの先ずっと効いてきます。第 4 章で出てくる「`WHERE` では集計結果を条件にできない」も、
まったく同じ理由です。**別名や集計結果を `WHERE` で使えないのは、そこがまだ作られていないから**です。

もう 1 つ、名前についての落とし穴があります。
**引用符で囲まない識別子は、すべて小文字に畳まれます**。

```sql
SELECT title AS Title FROM film LIMIT 1;
```

```
      title
------------------
 ACADEMY DINOSAUR
```

`Title` と書いたのに、返ってきた列名は `title` です。`SELECT TITLE FROM film` も動きます。
どう書いても小文字の `title` として扱われるからです。

一方、ダブルクォートで囲むと書いたとおりの名前になります。

```sql
SELECT "Title" FROM film LIMIT 1;
-- ERROR:  column "Title" does not exist
-- HINT:  Perhaps you meant to reference the column "film.title".
```

`"Title"` は `Title` という名前の列を探しに行き、存在しないので落ちます。
`CREATE TABLE lab.t ("Foo" integer)` のように大文字混じりの名前で表や列を作ると、
以後どの問い合わせでもダブルクォートが必要になります。
**表や列の名前は小文字と `_` だけで付けてください。** これが PostgreSQL での作法です。

なお、第 0 章で触れたとおり、ダブルクォートは識別子、シングルクォートは文字列です。
`WHERE title = "ACADEMY DINOSAUR"` と書くと「そんな名前の列は無い」と怒られます。
この 2 つを取り違えたときのエラーメッセージを、今のうちに一度見ておいてください。

```quiz
id: alias-in-where
type: choice
question: |
  `SELECT rental_rate * 100 AS cents FROM film WHERE cents > 300;` がエラーになるのはなぜですか。
choices:
  - WHERE は列リストより先に評価され、その時点で別名が存在しないから
  - 別名は数値に使えず、文字列の列にしか付けられないから
  - cents が予約語で、識別子として使えないから
  - 別名は ORDER BY 専用で、他の句では一切使えないから
answer: 0
explain: |
  評価の順が `FROM → WHERE → SELECT → ORDER BY` だからです。
  `WHERE` が動く時点では列リストがまだ評価されておらず、`cents` という名前はできていません。
  `ORDER BY` は列リストの後ろなので、そこでは同じ別名が使えます。
  第 4 章の「集計結果は `WHERE` に書けない」もこれとまったく同じ理由です。
```
