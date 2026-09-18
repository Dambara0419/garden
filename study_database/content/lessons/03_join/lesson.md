---
title: 表をつなぐ
summary: 分かれて置かれたデータを結合で 1 つの結果にまとめる
docs:
  - title: 2.6. Joins Between Tables
    url: https://www.postgresql.org/docs/18/tutorial-join.html
  - title: 7.2. Table Expressions
    url: https://www.postgresql.org/docs/18/queries-table-expressions.html
  - title: 9.24. Subquery Expressions
    url: https://www.postgresql.org/docs/18/functions-subquery.html
  - title: SELECT
    url: https://www.postgresql.org/docs/18/sql-select.html
---

第 0 章で、この題材のデータが 16 の表に分かれていることを見ました。
第 1 章では、その表と表が外部キーでつながっていることを見ました。
作品は `film`、在庫は `inventory`、貸出は `rental` に入っています。
1 つの大きな表にまとめないのは、同じ事実を 2 か所に書かないためです。
言語の名前を `film` の各行に持たせると、英語の作品 585 行すべてに `English` と書くことになり、
表記を直したいときに 585 行を直すことになります。

その代わり、ほしい答えが 1 つの表に収まらなくなります。
「作品の題名と、その言語の名前を一緒に見たい」という質問には、`film` だけでも `language` だけでも答えられません。
分かれた表を条件でつなぎ、1 つの結果にする操作を **結合 (join)** と呼びます。この章はそれだけを扱います。

## 内部結合 — 2 つの表をつなぐ

`film` を見ても言語の名前は分かりません。入っているのは番号だけです。

```sql
SELECT film_id, title, language_id FROM film ORDER BY film_id LIMIT 3;
```

```
 film_id |      title       | language_id
---------+------------------+-------------
       1 | ACADEMY DINOSAUR |           1
       2 | ACE GOLDFINGER   |           1
       3 | ADAPTATION HOLES |           2
```

名前は `language` 表にあります。`film.language_id` は `language.language_id` を指す外部キーです。
この対応を `JOIN ... ON` で書くと、2 つの表が 1 つの結果になります。

```sql
SELECT f.title, l.name AS language
FROM film f
JOIN language l ON l.language_id = f.language_id
ORDER BY f.title
LIMIT 5;
```

```
      title       | language
------------------+----------
 ACADEMY DINOSAUR | English
 ACE GOLDFINGER   | English
 ADAPTATION HOLES | Italian
 AFFAIR PREJUDICE | German
 AFRICAN EGG      | Mandarin
```

読み方はこうです。

- `FROM film f` … 起点の表。`f` は **別名 (alias)** で、以降 `f.title` のように短く書けます。
- `JOIN language l` … つなぐ相手の表。
- `ON l.language_id = f.language_id` … どういう組を作るかの条件。

`JOIN` は `INNER JOIN` の省略形で、**内部結合** と呼びます。
内部結合は `ON` の条件を満たした組だけを返します。条件に合う相手がいない行は消えます。

結合条件は、外部キーとその参照先の列の対にするのが基本です。
`ON l.name = f.title` のような、意味のつながっていない列で結合しても PostgreSQL は文句を言いません。
0 行返ってきたら、まず `ON` の列の対を疑ってください。

外部キーの列が NULL のときも「相手がいない」に含まれます。
`film.original_language_id` は 1000 行すべて NULL なので、その列で内部結合すると 1 行も残りません。

```sql
SELECT count(*) FROM language l JOIN film f ON f.original_language_id = l.language_id;  -- 0
```

**NULL の外部キーは、内部結合すると行ごと消えます。** これも 0 行になる原因の 1 つです。

なお `JOIN` に `ON` を書き忘れると `syntax error at or near ";"` になります。
書き忘れはエラーで止まります。止まらずに静かに間違う書き方は、次の節から出てきます。

```quiz
id: inner-join-meaning
type: choice
question: |
  `a JOIN b ON a.x = b.x` が返すのはどれですか。
choices:
  - ON の条件に合った組だけを返す
  - a の全行と、条件に合った b の値
  - a と b の全行を縦に並べたもの
  - a と b の全組み合わせ（直積）
answer: 0
explain: |
  内部結合は条件に合った組だけを返します。
  2 番目は外部結合（`LEFT JOIN`）の動きで、この章の第 3 節で扱います。
  3 番目は行を縦に足す `UNION` で、結合ではありません。
  4 番目は条件を付けない直積で、次の節で数えます。
```

```quiz
id: write-first-join
type: sql
question: |
  `film_id` が 1 の作品について、題名と言語の名前を出す SQL を書いてください。
  `language` 表をつなぐ必要があります。
starter: |
  SELECT f.title, l.name
  FROM film f
  WHERE f.film_id = 1;
solution: |
  SELECT f.title, l.name
  FROM film f
  JOIN language l ON l.language_id = f.language_id
  WHERE f.film_id = 1;
explain: |
  `JOIN language l ON l.language_id = f.language_id` を `FROM` と `WHERE` の間に入れます。
  `ACADEMY DINOSAUR | English` が 1 行返れば正解です。
  `WHERE` は結合が終わった後の絞り込みなので、`JOIN ... ON` より後ろに書きます。
  `ON` と `WHERE` のどちらに条件を書くかは第 4 節で本題になります。
```

## 結合は直積と選択でできている

内部結合が何をしているのかを、いちど分解しておきます。ここを知っていると、行数が爆発したときに原因が分かります。

関係代数では、結合は 2 つの操作の組み合わせとして説明されます。

1. **直積 (cartesian product)** … 2 つの表の全組み合わせを作る
2. **選択 (selection)** … そのうち条件に合う行だけを残す

直積は SQL では `CROSS JOIN` です。実際に数えてみます。

```sql
SELECT count(*) FROM film CROSS JOIN category;
```

```
 count
-------
 16000
```

`film` が 1000 行、`category` が 16 行なので 16000 行です。足し算ではなく掛け算になります。
`film` の 1 行ごとに `category` の 16 行が並ぶからです。

ここに条件を足すと内部結合と同じ結果になります。

```sql
SELECT count(*) FROM film f CROSS JOIN film_category fc WHERE fc.film_id = f.film_id;  -- 2367
SELECT count(*) FROM film f JOIN film_category fc ON fc.film_id = f.film_id;           -- 2367
```

どちらも 2367 行です。**内部結合は「全組み合わせを作ってから絞り込む」と同じ意味** になります。
ただし PostgreSQL が本当に 2,367,000 通りを作ってから捨てているわけではありません。
意味が同じであることを保証したうえで、速い手順に置き換えて実行します。その中身は第 11 章で見ます。

この分解を知っていると判断できることがあります。
**結合条件を書き忘れたり、条件が効いていなかったりすると、行数が掛け算で増える** ということです。
`film` と `film_category` の直積は 1000 × 2367 で 2,367,000 行あります。
想定の 1000 倍の行が返ってきたら、`ON` を疑ってください。

古いコードでは、表を `FROM` にカンマで並べる書き方をよく見ます。

```sql
SELECT count(*) FROM film f, film_category fc WHERE fc.film_id = f.film_id;  -- 2367
SELECT count(*) FROM film f, film_category fc;                               -- 2367000
```

読めれば十分で、自分では使わないでください。
`WHERE` の結合条件を 1 つ落としても、エラーにならないまま 2,367,000 行の直積になるからです。

```quiz
id: predict-cross-join
type: predict
sql: SELECT count(*) FROM film CROSS JOIN category;
question: |
  `film` は 1000 行、`category` は 16 行です。
  条件を付けずに `CROSS JOIN` すると何行になるでしょうか。
choices: ["1000", "1016", "2367", "16000"]
answer: 3
explain: |
  1000 × 16 で 16000 行です。
  1016 は足し算にした答えで、直積は掛け算になります。
  2367 は `film_category` の行数、つまり実際に対応が付いている組の数です。
  1000 は結合前の `film` の行数で、結合しても行数が変わらないと思ったときの答えです。
```

## 外部結合 — 片側にしかない行を残す

`store` 表には 500 行の店舗がありますが、在庫を持っている店舗は 2 つだけです。
内部結合すると、残りの 498 店舗は結果から消えます。

```sql
SELECT count(*) FROM store s JOIN inventory i ON i.store_id = s.store_id;       -- 4581
SELECT count(*) FROM store s LEFT JOIN inventory i ON i.store_id = s.store_id;  -- 5079
```

差の 498 行が、相手のいない店舗です。
`LEFT JOIN`（**左外部結合**）は、左の表の行を必ず残します。
相手が見つからなかったときは、右の表の列をすべて NULL にして 1 行返します。
`LEFT OUTER JOIN` とも書けますが、`OUTER` は省くのが普通です。

```sql
SELECT s.store_id, i.inventory_id
FROM store s
LEFT JOIN inventory i ON i.store_id = s.store_id
ORDER BY s.store_id, i.inventory_id
LIMIT 6;
```

```
 store_id | inventory_id
----------+--------------
        0 |
        1 |            1
        1 |            2
        1 |            3
        1 |            4
        1 |           16
```

`store_id` が 0 の店舗は在庫を持っていないので、`inventory_id` が空欄（NULL）の行が 1 行だけ出ます。

ここに出てくる NULL は、**「値が入っていない」ではなく「つなぐ相手の行が無かった」** という意味です。
`inventory.inventory_id` は主キーなので、元の表に NULL は 1 つもありません。
この違いは第 7 節の反結合で効いてきます。

向きが 3 つあります。

| 書き方 | 必ず残る側 |
|---|---|
| `LEFT JOIN` | 左（`FROM` に書いた表） |
| `RIGHT JOIN` | 右（`JOIN` に書いた表） |
| `FULL JOIN` | 両側 |

```sql
SELECT count(*) FROM inventory i RIGHT JOIN store s ON i.store_id = s.store_id;  -- 5079
SELECT count(*) FROM store s FULL JOIN inventory i ON i.store_id = s.store_id;   -- 5079
```

`RIGHT JOIN` は左右を入れ替えた `LEFT JOIN` にすぎないので、`LEFT JOIN` に統一してください。
ここで `FULL JOIN` も 5079 行なのは、`inventory.store_id` が NOT NULL で、
しかも `store` への外部キーが付いているからです。相手のいない在庫は 1 行も作れません。

外部キーの列が NULL を許すなら話は別です。`film.original_language_id` は 1000 行すべて NULL で、
`language` から見ると `LEFT JOIN` と `FULL JOIN` は食い違います。

```sql
SELECT count(*) FROM language l LEFT JOIN film f ON f.original_language_id = l.language_id;  -- 6
SELECT count(*) FROM language l FULL JOIN film f ON f.original_language_id = l.language_id;  -- 1006
```

```quiz
id: predict-left-join-rows
type: predict
sql: SELECT count(*) FROM store s LEFT JOIN inventory i ON i.store_id = s.store_id;
question: |
  `store` は 500 行、`inventory` は 4581 行で、在庫を持つ店舗は 2 つだけです。
  `store` を左にして `LEFT JOIN` すると何行返るでしょうか。
choices: ["500", "4581", "5079", "2290500"]
answer: 2
explain: |
  4581 + 498 で 5079 行です。在庫のある 4581 行に、相手のいない 498 店舗が 1 行ずつ加わります。
  4581 は内部結合したときの行数で、498 店舗が消えた状態です。
  500 は「店舗ごとに 1 行」と思ったときの答えですが、在庫が複数あれば店舗は何度も出てきます。
  2290500 は 500 × 4581 の直積で、`ON` が効いていないときの行数です。
```

```quiz
id: outer-join-null-meaning
type: choice
question: |
  `store LEFT JOIN inventory` の結果で `inventory_id` が NULL になっている行があります。
  この NULL は何を表していますか。
choices:
  - その店舗に対応する在庫の行が無かった
  - その在庫の番号がまだ決まっていない
  - その在庫の番号が 0 だった
  - その店舗の行が壊れている
answer: 0
explain: |
  外部結合で相手が見つからなかったとき、右側の列はすべて NULL で埋められます。
  2 番目は違います。`inventory_id` は主キーなので、`inventory` 表の中に NULL の行はありません。
  この NULL は結合の結果として作られたものです。
  3 番目も違います。NULL は 0 でも空文字でもなく、「値が無い」ことそのものを表す印です。
```

## LEFT JOIN を台無しにする WHERE

この章でいちばん重要な落とし穴です。エラーにならず、静かに間違った答えが返ります。

「全店舗を並べて、`film_id` が 1 の作品の在庫を持っているかどうかを見たい」という質問を考えます。
条件を `ON` に書いた場合と `WHERE` に書いた場合を、両方数えてみます。

```sql
-- ON に書く
SELECT count(*)
FROM store s
LEFT JOIN inventory i ON i.store_id = s.store_id AND i.film_id = 1;   -- 506

-- WHERE に書く
SELECT count(*)
FROM store s
LEFT JOIN inventory i ON i.store_id = s.store_id
WHERE i.film_id = 1;                                                  -- 8
```

506 行と 8 行です。同じことを書いたつもりで、結果が 60 倍以上違います。

`ON` は **結合するときの条件** 、`WHERE` は **結合が終わった後の絞り込み** です。処理の順番はこうなります。

1. `ON` の条件で組を作る。合う相手がいない左の行は、右側を NULL で埋めて残す
2. `WHERE` でその結果を絞り込む

`WHERE i.film_id = 1` は 2 番目の段階で効きます。
相手のいなかった 498 店舗は `i.film_id` が NULL なので、`NULL = 1` の判定になります。
これは真でも偽でもなく **不明 (unknown)** で、`WHERE` は不明の行を残しません。
結果、`LEFT JOIN` で残したはずの行が全部落ちます。

```sql
SELECT count(*) FROM store s JOIN inventory i ON i.store_id = s.store_id AND i.film_id = 1;  -- 8
```

内部結合と同じ 8 行です。つまり `LEFT` と書いた意味が消えています。

見分け方は単純です。**`LEFT JOIN` した右側の表の列を `WHERE` に書いたら、まず疑ってください。**
右側を絞りたいなら `ON` に足します。例外は `IS NULL` を書くときだけで、これは意図的に使います（第 7 節）。

```quiz
id: predict-where-kills-outer
type: predict
sql: |
  SELECT count(*)
  FROM store s
  LEFT JOIN inventory i ON i.store_id = s.store_id
  WHERE i.film_id = 1;
question: |
  `store` は 500 行です。`LEFT JOIN` した後に `WHERE i.film_id = 1` を付けると何行返るでしょうか。
  条件を `ON` 側に書いたときは 506 行でした。
choices: ["8", "498", "500", "506"]
answer: 0
explain: |
  8 行です。`film_id` が 1 の在庫は 2 店舗に 8 本あり、それだけが残ります。
  506 は条件を `ON` に書いたときの行数で、498 の空店舗が残った状態です。
  498 は逆に、在庫を持たない店舗だけを数えた数です。
  500 は店舗の総数で、`WHERE` が何も落とさなかった場合の数です。
```

```quiz
id: on-vs-where
type: choice
question: |
  `LEFT JOIN` の右側の表の列に条件を付けたいとき、`ON` に足すのと `WHERE` に足すのでは何が変わりますか。
choices:
  - WHERE に足すと、相手がいなかった左の行も落ちる
  - ON に足すと、条件に合わない右の行が NULL ではなく 0 になる
  - どちらも同じ結果になり、書き方の好みの問題
  - WHERE に足すと、右の表の全行が残る
answer: 0
explain: |
  `WHERE` は結合の後に効くので、右側が NULL の行も判定にかけられて落ちます。実質的に内部結合になります。
  2 番目は違います。合わなかった右側は NULL で埋められ、0 にはなりません。
  3 番目も違います。内部結合では `ON` と `WHERE` の結果は一致しますが、外部結合では一致しません。
  4 番目も違います。`WHERE` は行を増やしません。
```

## 結合条件の書き方

結合条件の書き方には `ON` のほかに `USING` があります。
両方の表で列名が同じときだけ使える短縮形です。

```sql
SELECT count(*) FROM film JOIN film_category USING (film_id);                 -- 2367
SELECT count(*) FROM film f JOIN film_category fc ON fc.film_id = f.film_id;  -- 2367
```

行数は同じですが、`USING` には 1 つ違いがあります。
**結合に使った列を 1 本にまとめて返します。** `SELECT *` すると `film_id` は 1 回しか出ません。
`ON` で書くと両方の表の `film_id` が並んで 2 回出ます。

一方、`NATURAL JOIN` は使ってはいけません。
これは「両方の表にある同じ名前の列をすべて結合条件にする」という書き方です。条件を自分で書きません。

```sql
SELECT count(*) FROM film NATURAL JOIN film_category;  -- 0
```

0 行です。この 2 つの表には `film_id` のほかに `last_update` という列も共通してあり、
`NATURAL JOIN` はそれも結合条件に入れるからです。両方が一致する組はありません。
厄介なのは、これがエラーにならないことです。0 行という答えが静かに返ります。
しかも将来どちらかの表に同じ名前の列が増えると、SQL を 1 文字も変えていないのに結果が変わります。
**結合条件は必ず自分で書いてください。**

同じ表を 2 回つなぐときは、両側を別名で区別します。これを **自己結合** と呼びます。
「ある俳優と同じ作品に出たことのある俳優」は、`film_actor` を自分自身とつないで探します。

```sql
SELECT DISTINCT a2.actor_id, a2.first_name, a2.last_name
FROM film_actor fa1
JOIN film_actor fa2 ON fa2.film_id = fa1.film_id AND fa2.actor_id <> fa1.actor_id
JOIN actor a2 ON a2.actor_id = fa2.actor_id
WHERE fa1.actor_id = 1
ORDER BY a2.actor_id
LIMIT 5;
```

```
 actor_id | first_name | last_name
----------+------------+-----------
        4 | JENNIFER   | DAVIS
        6 | BETTE      | NICHOLSON
        7 | GRACE      | MOSTEL
       10 | CHRISTIAN  | GABLE
       12 | KARL       | BERRY
```

`fa1` と `fa2` は同じ `film_actor` 表です。別名が無いと、どちらの `film_id` の話か書けません。
`fa2.actor_id <> fa1.actor_id` を落とすと、本人が共演者として出てきます。

```quiz
id: using-and-natural
type: multi
question: |
  `ON` ・ `USING` ・ `NATURAL JOIN` について、正しい説明をすべて選んでください。
choices:
  - USING は結合に使った列を 1 本にまとめて返す
  - NATURAL JOIN は同じ名前の列をすべて結合条件にする
  - USING は列名が違う表どうしでも使える
  - ON には等号以外の条件も書ける
answer: [0, 1, 3]
explain: |
  `USING` が使えるのは両方の表で列名が同じときだけなので、3 番目は誤りです。
  列名が違うなら `ON` を使います。
  `NATURAL JOIN` が同名の列をすべて拾うことが、`film NATURAL JOIN film_category` が
  0 行になる原因でした。`last_update` まで条件に入ってしまいます。
  `ON` は等号に限らず、`ON a.x < b.y` のような条件も書けます。
```

## 3 つ以上つなぐ — 多対多と行の増え方

作品とジャンルは **多対多** の関係です。1 本の作品が複数のジャンルに属し、
1 つのジャンルに複数の作品が属します。この関係は `film_category` という中間の表で表現されています。
2 つの表を直接つなぐことはできないので、中間表を挟んで 2 回結合します。

```sql
SELECT f.title, c.name AS category
FROM film f
JOIN film_category fc ON fc.film_id = f.film_id
JOIN category c ON c.category_id = fc.category_id
WHERE f.film_id = 1
ORDER BY c.name;
```

```
      title       | category
------------------+----------
 ACADEMY DINOSAUR | Games
 ACADEMY DINOSAUR | New
 ACADEMY DINOSAUR | Travel
```

`JOIN` は上から順に足していきます。起点の表を `FROM` に置き、そこから枝を伸ばす順に並べると読みやすくなります。
`ON` の条件は、そのすぐ上までに登場した表の列だけを使うようにします。
前後を入れ替えても PostgreSQL は動きますが、読む人が追えなくなります。

ここで 2 つ目の落とし穴です。**結合すると行が増えます。**

```sql
SELECT count(*) FROM film;                                                    -- 1000
SELECT count(*) FROM film f JOIN film_category fc ON fc.film_id = f.film_id;  -- 2367
SELECT count(*) FROM film f JOIN inventory i ON i.film_id = f.film_id;        -- 4581
```

作品は 1000 本なのに、ジャンルをつないだだけで 2367 行になりました。
`ACADEMY DINOSAUR` が 3 行に増えたのと同じことが全作品で起きています。

さらに 1 対多を 2 つつなぐと、増え方は掛け算になります。
`ACADEMY DINOSAUR` はジャンルが 3 つ、在庫が 8 本あります。

```sql
SELECT count(*)
FROM film f
JOIN film_category fc ON fc.film_id = f.film_id
JOIN inventory i ON i.film_id = f.film_id
WHERE f.film_id = 1;   -- 24
```

3 × 8 で 24 行です。作品は 1 本しかないのに 24 行あります。
次章で「在庫の本数を数える」ような集計をすると、この 24 行をそのまま数えて 3 倍の答えが出ます。
**結合した後の行数は、元の表の行数とは別物** だと覚えてください。

```quiz
id: predict-join-rowgrowth
type: predict
sql: SELECT count(*) FROM film f JOIN film_category fc ON fc.film_id = f.film_id;
question: |
  `film` は 1000 行、`film_category` は 2367 行です。
  この 2 つを `film_id` で内部結合すると何行返るでしょうか。
choices: ["1000", "2367", "3367", "16000"]
answer: 1
explain: |
  2367 行です。1 本の作品が複数のジャンルに属するので、作品 1 本が何行にもなります。
  1000 は「結合しても作品の数は変わらない」と思ったときの答えですが、変わります。
  3367 は 1000 + 2367 の足し算です。結合は行を足すのではなく組を作ります。
  16000 は `film` と `category` の直積で、この結合とは別の話です。
```

## 反結合 — 無いものを探す

「一度も在庫を持ったことがない店舗を知りたい」。
こういう **片方にあって、もう片方に無い行** を探す結合を **反結合 (anti join)** と呼びます。
書き方が 3 つあります。

```sql
-- 1. LEFT JOIN して、右側が NULL の行だけ残す
SELECT count(*)
FROM store s
LEFT JOIN inventory i ON i.store_id = s.store_id
WHERE i.inventory_id IS NULL;                                                    -- 498

-- 2. NOT EXISTS
SELECT count(*)
FROM store s
WHERE NOT EXISTS (SELECT 1 FROM inventory i WHERE i.store_id = s.store_id);      -- 498

-- 3. NOT IN
SELECT count(*)
FROM store s
WHERE s.store_id NOT IN (SELECT store_id FROM inventory);                        -- 498
```

3 つとも 498 行です。`( SELECT ... )` は **サブクエリ (subquery)** で、第 5 章で扱います。

1 番目の `IS NULL` は、主キーの `inventory_id` のように
**もともと NULL が入りえない列** に書きます。そうしないと「相手がいなかった行」と
「値が NULL の行」を区別できません。

1 番目が使えるのは、相手の表を 1 つだけつなぐときです。
`customer` から `category` まで多対多をまたいで
「Sci-Fi を一度も借りていない顧客」を探すのに同じ形を当てはめると、顧客 999 人全員が返ります。
1 人が何十件も借りていて、Sci-Fi 以外の貸出の行が必ず残るからです。
表を 2 つ以上たどるなら `NOT EXISTS` です。

3 番目の `NOT IN` は、サブクエリ側に NULL が 1 つでも混じると壊れます。
`film.original_language_id` は 1000 行すべて NULL なので、
「どの作品の原語にもなっていない言語」は 6 言語すべてです。

```sql
SELECT count(*) FROM language l
WHERE l.language_id NOT IN (SELECT original_language_id FROM film);              -- 0

SELECT count(*) FROM language l
WHERE NOT EXISTS (SELECT 1 FROM film f WHERE f.original_language_id = l.language_id);  -- 6
```

`NOT IN` は 0 行、`NOT EXISTS` は 6 行です。正しいのは 6 です。
`x NOT IN (1, 2, NULL)` は `x <> NULL` を含み、これが必ず不明 (unknown) になるので、
全体が真になりません。

**反結合は `NOT EXISTS` で書くのが安全です。**
`NOT IN` が使えるのは、サブクエリ側の列が `NOT NULL` だと確信できるときだけです。

```quiz
id: predict-not-in-null
type: predict
sql: SELECT count(*) FROM language l WHERE l.language_id NOT IN (SELECT original_language_id FROM film);
question: |
  `language` は 6 行あり、`film.original_language_id` は 1000 行すべて NULL です。
  「どの作品の原語にもなっていない言語」を `NOT IN` で数えると何行返るでしょうか。
choices: ["0", "1", "6", "1000"]
answer: 0
explain: |
  0 行です。意味の上では 6 が正しい答えですが、`NOT IN` はサブクエリ側に NULL があると
  1 行も返さなくなります。`x <> NULL` が必ず不明になるからです。
  6 は `NOT EXISTS` で書いたときに返る、正しい答えです。
  1000 は `film` の行数で、数えている表を取り違えたときの答えです。
```

```quiz
id: anti-join-choice
type: choice
question: |
  「A 表にあって B 表に無い行」を探すとき、表を何枚たどっても NULL があっても安全に書けるのはどれですか。
choices:
  - NOT EXISTS のサブクエリで書く
  - NOT IN のサブクエリで書く
  - LEFT JOIN の右側を WHERE で等号比較する
  - NATURAL JOIN で 2 つの表をつなぐ
answer: 0
explain: |
  `NOT EXISTS` は NULL があっても、途中で表を何枚たどっても正しく動きます。
  `LEFT JOIN ... IS NULL` が安全なのは、相手の表を 1 つだけつなぐときまでです。
  `NOT IN` はサブクエリ側に NULL が 1 つでもあると 0 行になります。
  3 番目は第 4 節の落とし穴そのもので、`LEFT JOIN` が内部結合に戻ってしまいます。
  `NATURAL JOIN` は結合条件を自分で書かない書き方で、反結合とは関係ありません。
```

この章はここまでです。迷ったら「起点の表はどれか」「相手がいない行を残したいか」を先に決めてください。
