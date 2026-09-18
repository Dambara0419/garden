---
title: データを変える・トランザクション
summary: INSERT・UPDATE・DELETE でデータを書き換え、トランザクションでまとめて成立させる
docs:
  - title: INSERT
    url: https://www.postgresql.org/docs/18/sql-insert.html
  - title: UPDATE
    url: https://www.postgresql.org/docs/18/sql-update.html
  - title: MERGE
    url: https://www.postgresql.org/docs/18/sql-merge.html
  - title: 3.4. Transactions
    url: https://www.postgresql.org/docs/18/tutorial-transactions.html
---

第 1 章で制約を試すために `INSERT` と `UPDATE` を少しだけ使いました。この章ではそれを正面から扱います。

読む操作と変える操作には決定的な違いがあります。読む操作は、間違えても結果が違うだけです。
変える操作は、間違えると元のデータが無くなります。`WHERE` を 1 行書き忘れただけで、
表の全行が書き換わります。エラーは出ません。静かに成功します。

だからこの章は 2 つのことを同時に扱います。データを変える書き方（`INSERT` / `UPDATE` / `DELETE`）と、
**変えたものを取り消せるようにしておく仕組み** （トランザクション）です。
後者を知らずに前者だけを覚えると、いつか本番のデータを壊します。

練習は `lab.shelf` という自分の表で行います。今月の特設棚に並べる作品の台帳、というつもりの表です。
題材の Pagila を書き換える場面もありますが、この画面での実行はすべて巻き戻るので、元のデータは変わりません。

この章の演習は 8 問あります。節を読み終えるたびに、その節の分が出てきます。
`WHERE` を書き忘れた `UPDATE` を、採点に指摘されて気づく問題も入れてあります。
そこで一度踏んでおいてください。本番で踏むよりずっと安全です。

### この画面では BEGIN / COMMIT / ROLLBACK を書かないこと

ここは先に読んでください。**演習とクイズでは `BEGIN`・`COMMIT`・`ROLLBACK` を自分で書かないでください。**

演習の「実行」も「採点」も、学習アプリが先に `BEGIN` を投げ、あなたの SQL を流し、
最後に `ROLLBACK` する形で動いています。題材データが壊れないのはこのためです。
ここであなたが `COMMIT` や `ROLLBACK` と書くと、アプリが開けていたトランザクションはそこで終わります。
**それより後ろに書いた文は巻き戻らず、本当のデータベースに残ります。**
たとえば演習に `ROLLBACK; CREATE TABLE lab.probe (n int);` と書くと、`lab.probe` は本当に作られたままになります。
しかも画面は「巻き戻しました」と表示するので、残ったことに気づけません。

一方、**`SAVEPOINT` と `ROLLBACK TO SAVEPOINT` は入れ子になるので、この画面でも安全に使えます** （第 7 節）。

`BEGIN` から `COMMIT` までを本当に試したいときは **[Playground](http://localhost:5173/playground)** を使ってください。
そこは巻き戻しません。ただし `BEGIN` から `COMMIT`（または `ROLLBACK`）までを、1 回の実行にまとめて書いてください。
Playground は 1 回の実行が終わるとトランザクションを閉じます。
1 文ずつ区切って、トランザクションを開いたまま様子を見たいときは
**[2 つの接続](http://localhost:5173/sessions)** の画面を使います。こちらは接続を握ったままにするので、
`BEGIN` の状態が実行と実行のあいだも続きます。第 10 章の主役になる画面です。

## 行を足す

表に行を足すのが `INSERT` です。まず練習用の表を作ります。

```sql
CREATE TABLE lab.shelf (
    film_id integer      PRIMARY KEY,
    title   text         NOT NULL,
    price   numeric(4,2) NOT NULL DEFAULT 0.99,
    note    text
);
```

1 行入れるときの形です。列の名前を並べ、`VALUES` にその順番で値を並べます。

```sql
INSERT INTO lab.shelf (film_id, title, price) VALUES (1, 'ACADEMY DINOSAUR', 0.99);
```

```
INSERT 0 1
```

返ってきた `INSERT 0 1` が **コマンドタグ** です。末尾の `1` が「1 行入った」を表します
（`0` は昔の OID の名残で、いつも `0` です）。この数字はこの章でずっと大事になります。

`VALUES` は組をいくつでも並べられます。

```sql
INSERT INTO lab.shelf (film_id, title, price) VALUES
    (2, 'ACE GOLDFINGER',   4.99),
    (3, 'ADAPTATION HOLES', 2.99),
    (4, 'AFFAIR PREJUDICE', 2.99);
```

```
INSERT 0 3
```

書かなかった列には **既定値** が入ります。`price` を省くと `DEFAULT 0.99` が、
`note` を省くと（既定値が無いので）`NULL` が入ります。

```sql
INSERT INTO lab.shelf (film_id, title) VALUES (5, 'AFRICAN EGG');
SELECT * FROM lab.shelf ORDER BY film_id;
```

```
 film_id |      title       | price | note
---------+------------------+-------+------
       1 | ACADEMY DINOSAUR |  0.99 |
       2 | ACE GOLDFINGER   |  4.99 |
       3 | ADAPTATION HOLES |  2.99 |
       4 | AFFAIR PREJUDICE |  2.99 |
       5 | AFRICAN EGG      |  0.99 |
```

`INSERT INTO ... (列名)` の列名の並びは、省かずに必ず書いてください。
省くと表の列の定義順に値を当てはめる意味になり、後で誰かが列を足したときに静かにずれます。

`VALUES` の代わりに `SELECT` も書けます。**問い合わせの結果をそのまま行として入れられます。**

```sql
INSERT INTO lab.shelf (film_id, title, price)
SELECT f.film_id, f.title, f.rental_rate
FROM film f
JOIN language l ON l.language_id = f.language_id
WHERE l.name = 'Japanese';
```

```
INSERT 0 72
```

日本語の作品 72 本が一度に入りました。入る行数は `SELECT` が返す行数とまったく同じです。
`SELECT` の列の並びと `INSERT INTO` の列の並びが対応します。列名は一致しなくて構いません。
対応するのは **位置** です。

```quiz
id: insert-select-rowcount
type: predict
sql: |
  CREATE TABLE lab.quiz_shelf (film_id integer PRIMARY KEY, title text NOT NULL);
  INSERT INTO lab.quiz_shelf (film_id, title)
  SELECT f.film_id, f.title
  FROM film f
  JOIN language l ON l.language_id = f.language_id
  WHERE l.name = 'Japanese';
  SELECT count(*) FROM lab.quiz_shelf;
question: |
  空の表に `INSERT ... SELECT` で日本語の作品を入れました。
  そのあと `count(*)` で数えると何行でしょうか。
choices: ["6", "72", "585", "1000"]
answer: 1
explain: |
  72 行です。`INSERT ... SELECT` で入る行数は、`SELECT` が返す行数とまったく同じになります。
  6 は言語の数、585 は英語の作品の数、1000 は作品全体の数でした。
  入る行数が読めないときは、同じ `SELECT` を単体で実行して数えてから `INSERT` に書き換えてください。
```

```quiz
id: insert-default-column
type: choice
question: |
  `lab.shelf` の `price` は `numeric(4,2) NOT NULL DEFAULT 0.99` です。
  `INSERT INTO lab.shelf (film_id, title) VALUES (7, 'AIRPLANE SIERRA');`
  を実行すると `price` はどうなりますか。
choices:
  - 既定値の 0.99 が入る
  - NULL が入る
  - NOT NULL の列を省いたのでエラーになる
  - 数値型なので 0 が入る
answer: 0
explain: |
  既定値の 0.99 が入ります。`DEFAULT` は「書かなかったときに使う値」です。
  NULL にはなりません。既定値があるので `NOT NULL` にも違反せず、エラーにもなりません。
  逆に、既定値の無い `NOT NULL` の列を省くとエラーになります。
  省いた列に何が入るかは、表の定義（サイドバーで見られます）で決まります。
```

## 変えた行をその場で受け取る

`INSERT` が返すのは `INSERT 0 1` という行数だけです。どんな行が入ったのかは分かりません。
既定値が入る列があると、入れた本人にも値が分かりません。

`RETURNING` を付けると、**変えた行をその場で `SELECT` の結果として受け取れます。**

```sql
INSERT INTO lab.shelf (film_id, title) VALUES (6, 'AGENT TRUMAN')
RETURNING film_id, title, price, note;
```

```
 film_id |    title     | price | note
---------+--------------+-------+------
       6 | AGENT TRUMAN |  0.99 |
```

書かなかった `price` に 0.99 が入ったことが、その場で確認できました。`RETURNING *` なら全列が返ります。

`RETURNING` は `UPDATE` と `DELETE` にも付きます。`DELETE` では **消える直前の行** が返ります。

```sql
DELETE FROM lab.shelf WHERE film_id = 6 RETURNING *;
```

```
 film_id |    title     | price | note
---------+--------------+-------+------
       6 | AGENT TRUMAN |  0.99 |
```

消した行の控えを取るために `DELETE` の前に `SELECT` すると、表を 2 回読むことになります。
`RETURNING` なら 1 回で済み、しかも「消した行そのもの」であることが保証されます。

`UPDATE` では、列名をそのまま書くと **更新後** の値が返ります。

```sql
UPDATE lab.shelf SET note = '店長の推し' WHERE film_id <= 5
RETURNING film_id, title, note;
```

```
 film_id |      title       |    note
---------+------------------+------------
       1 | ACADEMY DINOSAUR | 店長の推し
       2 | ACE GOLDFINGER   | 店長の推し
       3 | ADAPTATION HOLES | 店長の推し
       4 | AFFAIR PREJUDICE | 店長の推し
       5 | AFRICAN EGG      | 店長の推し
```

更新前の値もほしいときは、PostgreSQL 18 から `old.列名` と `new.列名` で書き分けられます。

```sql
UPDATE lab.shelf SET price = price + 0.50 WHERE film_id = 1
RETURNING film_id, old.price AS before_price, new.price AS after_price;
```

```
 film_id | before_price | after_price
---------+--------------+-------------
       1 |         0.99 |        1.49
```

上書きしてしまうと元の値は表から消えます。`old.` を付けておけば、消える前の値を控えられます。

`RETURNING` の結果は **そのまま次の文に渡せます**。第 5 章の `WITH` の中には
`SELECT` だけでなく `DELETE` も書けるので、「消して、別の表に移す」が 1 文になります。

```sql
CREATE TABLE lab.shelf_archive (
    film_id integer      PRIMARY KEY,
    title   text         NOT NULL,
    price   numeric(4,2) NOT NULL
);
UPDATE lab.shelf SET note = '終了' WHERE film_id = 5;

WITH moved AS (
    DELETE FROM lab.shelf WHERE note = '終了' RETURNING film_id, title, price
)
INSERT INTO lab.shelf_archive (film_id, title, price)
SELECT film_id, title, price FROM moved
RETURNING film_id, title, price;
```

```
 film_id |    title    | price
---------+-------------+-------
       5 | AFRICAN EGG |  0.99
```

2 文に分けると、台帳から消えたのに履歴には移っていない状態がありえます。1 文なら、その隙間がありません。
なお `RETURNING` が返す行の並び順は決まっていません。順番がほしいときは `WITH` で受けてから `ORDER BY` を付けます。

```quiz
id: returning-when
type: choice
question: |
  `UPDATE lab.shelf SET price = price + 0.50 WHERE film_id = 1 RETURNING price;`
  が返す `price` は、いつの値ですか。
choices:
  - 更新した後の値
  - 更新する前の値
  - 更新の前と後が 2 行で返る
  - 更新前と更新後の差
answer: 0
explain: |
  更新した後の値です。列名をそのまま書いた `UPDATE ... RETURNING` は、書き換えた結果の行を返します。
  前と後が 2 行に分かれることも、差が返ることもありません。
  更新前の値もほしいときは、PostgreSQL 18 から `RETURNING old.price, new.price` と書き分けられます。
  `DELETE ... RETURNING` は消える直前の値、つまり「消したもの」が返ります。
```

```quiz
id: write-returning
type: sql
question: |
  `film_id` が 1 の作品のレンタル料金（`film` 表の `rental_rate`）を 1.00 上げます。
  上げたあとの値をその場で確かめたいので、`film_id` と新しい料金の 2 列を返すように、
  1 文で書いてください。

  この実行も採点も巻き戻るので、`film` 表は変わりません。
starter: |
  UPDATE film
  SET rental_rate = rental_rate + 1.00
  WHERE film_id = 1;
solution: |
  UPDATE film SET rental_rate = rental_rate + 1.00 WHERE film_id = 1
  RETURNING film_id, rental_rate;
explain: |
  文の末尾に `RETURNING film_id, rental_rate` を足すだけです。答えは `(1, 1.99)` でした。
  元の料金が 0.99 だったことが、返ってきた 1.99 から逆算できます。
  `RETURNING` を付けない `UPDATE` は `UPDATE 1` としか返さないので、
  本当に狙った行を狙った値にできたのかは分かりません。
```

## 行を書き換える、行を消す

`UPDATE` は行の値を書き換えます。`SET` に「列 = 新しい値」を並べ、`WHERE` で対象を絞ります。

```sql
UPDATE lab.shelf SET price = 1.49 WHERE price = 0.99;
```

```
UPDATE 24
```

24 行の値札が 1.49 になりました。`SET` には複数の列を `,` で並べられます。
右辺には今の値を使った式も書けます（`SET price = price + 0.50`）。

`DELETE` は行ごと消します。`SET` が無いだけで、形は同じです。

```sql
DELETE FROM lab.shelf WHERE film_id = 4;
```

```
DELETE 1
```

ここまでは簡単です。問題は `WHERE` を書き忘れたときです。

```sql
UPDATE lab.shelf SET price = 1.49;
```

```
UPDATE 75
```

台帳に残っている 75 行すべてが 1.49 になりました。**エラーは出ません。** `DELETE` も同じです。

```sql
DELETE FROM lab.shelf;
```

```
DELETE 75
```

表が空になりました。これもエラーではありません。
SQL では `WHERE` の無い `UPDATE` と `DELETE` は「全行が対象」という正しい文です。
`WHERE` は **絞り込み** であって、必須ではないからです。

これは実務でいちばん多い事故です。防ぎ方は 3 つあります。

1. **先に同じ `WHERE` で数える。** `SELECT count(*) FROM lab.shelf WHERE price = 0.99;`
   が 24 と出たら、その `WHERE` をそのまま `UPDATE` に貼り付けます。
2. **コマンドタグの行数を必ず読む。** 24 のつもりが `UPDATE 75` と出たら、その時点で気づけます。
3. **`RETURNING` を付ける。** 変わった行が目の前に出るので、違う行が混ざっていれば分かります。

気づいた後に取り消す方法が第 7 節のトランザクションです。上の 2 つの事故も、そうして取り消しました。

```quiz
id: forgot-where
type: predict
sql: |
  CREATE TABLE lab.quiz_price (film_id integer PRIMARY KEY, price numeric(4,2) NOT NULL);
  INSERT INTO lab.quiz_price (film_id, price)
  SELECT film_id, rental_rate FROM film WHERE rating = 'G';
  UPDATE lab.quiz_price SET price = 1.49;
  SELECT count(*) FROM lab.quiz_price WHERE price = 1.49;
question: |
  `rating` が `G` の作品 178 本を入れた表があります。そのうち料金が 0.99 なのは 64 本です。
  「0.99 のものだけ 1.49 にしよう」と考えて、`WHERE` を書き忘れた
  `UPDATE lab.quiz_price SET price = 1.49;` を実行しました。
  そのあと 1.49 の行を数えると何行でしょうか。
choices: ["0", "64", "114", "178"]
answer: 3
explain: |
  178 行、つまり全行です。`WHERE` の無い `UPDATE` は表の全行を対象にします。
  64 は狙っていた行数、114 は巻き添えになった行数です。
  エラーが出ないので、コマンドタグに出た `UPDATE 178` を読まなければ気づけません。
  狙いより桁が大きい行数が出たら、そこで手を止めてください。
```

```quiz
id: safe-update-habits
type: multi
question: |
  `UPDATE` が狙った行だけを変えたことを確かめる方法として、正しいものをすべて選んでください。
choices:
  - 同じ `WHERE` を付けた `SELECT count(*)` を先に実行して、件数を見ておく
  - 実行後に返るコマンドタグ（`UPDATE 26` など）の行数を読む
  - "`RETURNING` を付けて、変わった行そのものを目で見る"
  - エラーが出なければ狙った行だけが変わったということなので、確かめなくてよい
answer: [0, 1, 2]
explain: |
  前の 3 つはどれも有効で、組み合わせて使えます。
  4 番目は誤りです。`WHERE` の無い `UPDATE` も `WHERE` の書き方を間違えた `UPDATE` も、
  SQL としては正しい文なのでエラーになりません。全行が書き換わっても静かに成功します。
  エラーが出ないことは「狙いどおり」の証拠にはならず、行数か `RETURNING` で確かめるしかありません。
```

## 他の表を見ながら書き換える

「台帳の値札を、本部の価格表に合わせ直したい」。新しい値が **別の表** に入っているときの書き方です。

PostgreSQL では `UPDATE` に `FROM` を書けます。`FROM` に並べた表と結合しながら更新できます。

```sql
UPDATE lab.shelf s
SET price = f.rental_rate
FROM film f
WHERE f.film_id = s.film_id
  AND s.price <> f.rental_rate;
```

```
UPDATE 25
```

`WHERE` が 2 つの役目を兼ねているのが読みどころです。`f.film_id = s.film_id` が **結合条件** 、
`s.price <> f.rental_rate` が **絞り込み** です。どちらも同じ `WHERE` に書きます。
更新される表（`lab.shelf`）は `UPDATE` の後ろに、参照するだけの表は `FROM` に書きます。
更新される表を `FROM` にもう一度書いてはいけません。同じ表が 2 つあることになり、結果が狂います。

`DELETE` にも同じ形があり、`FROM` の代わりに `USING` と書きます。

```sql
CREATE TABLE lab.drop_list (film_id integer PRIMARY KEY);
INSERT INTO lab.drop_list VALUES (36), (128), (168);

DELETE FROM lab.shelf s
USING lab.drop_list d
WHERE d.film_id = s.film_id;
```

```
DELETE 3
```

（この 3 行の削除は取り消してあります。台帳はこの後も元のままです。）

ここに静かな落とし穴があります。**`FROM` 側に一致する行が 2 行以上あるとどうなるか** です。

```sql
CREATE TABLE lab.price_list (film_id integer NOT NULL, price numeric(4,2) NOT NULL);
INSERT INTO lab.price_list VALUES (36, 1.99), (36, 3.99);

UPDATE lab.shelf s SET price = p.price FROM lab.price_list p WHERE p.film_id = s.film_id;
SELECT film_id, title, price FROM lab.shelf WHERE film_id = 36;
```

```
UPDATE 1
```

```
 film_id |     title      | price
---------+----------------+-------
      36 | ARGONAUTS TOWN |  1.99
```

エラーになりません。`UPDATE 2` にもなりません。**1 行が 1 回だけ更新され、
1.99 と 3.99 のどちらが使われるかは決まっていません。** ここで返ったのは 1.99 でしたが、
これは保証された動きではなく、たまたまです。

価格表に重複があること自体が誤りなのに、SQL はそれを教えてくれません。
`UPDATE ... FROM` を書く前に、`FROM` 側が対象 1 行につき 1 行に絞れているかを確かめてください。

```sql
SELECT film_id, count(*) FROM lab.price_list GROUP BY film_id HAVING count(*) > 1;
```

この `SELECT` が 1 行でも返すなら、その `UPDATE` の結果は運任せになっています。

```quiz
id: update-from-duplicate
type: choice
question: |
  `UPDATE lab.shelf s SET price = p.price FROM lab.price_list p WHERE p.film_id = s.film_id;`
  を実行しました。`lab.price_list` には `film_id` が 36 の行が 2 行（1.99 と 3.99）入っています。
  `lab.shelf` の `film_id` 36 の行はどうなりますか。
choices:
  - 重複を検出してエラーになる
  - 2 回更新され、最後に処理された値が残る
  - 1 回だけ更新され、どちらの値が入るかは決まっていない
  - 行が 2 行に増える
answer: 2
explain: |
  1 回だけ更新され、どちらが入るかは決まっていません。コマンドタグも `UPDATE 1` です。
  エラーにはならないので、この間違いは結果を見比べるまで気づけません。
  `UPDATE` は同じ行を 1 つの文の中で 2 回書き換えることはなく、行が増えることもありません。
  `FROM` 側が 1 行に絞れているかは、`GROUP BY` と `HAVING count(*) > 1` で先に確かめてください。
```

## 入っていなければ入れ、あれば直す

本部から今月の一覧が届きました。台帳にもう載っている作品は値段を直し、
まだ載っていない作品は新しく足したい。よくある取り込みの処理です。

```sql
CREATE TABLE lab.shelf_import (
    film_id integer      PRIMARY KEY,
    title   text         NOT NULL,
    price   numeric(4,2) NOT NULL
);
INSERT INTO lab.shelf_import VALUES
    ( 36, 'ARGONAUTS TOWN',  1.99),   -- 台帳にある
    (128, 'CATCH AMISTAD',   1.99),   -- 台帳にある
    (  7, 'AIRPLANE SIERRA', 4.99);   -- 台帳に無い
```

素直に `INSERT` すると、すでにある行で主キーがぶつかります。

```sql
INSERT INTO lab.shelf (film_id, title, price)
SELECT film_id, title, price FROM lab.shelf_import;
```

```
ERROR:  duplicate key value violates unique constraint "shelf_pkey"
DETAIL:  Key (film_id)=(36) already exists.
```

3 行のうち 1 行でもぶつかると、**1 行も入りません** 。1 つの文は「全部入るか、1 行も入らないか」になります。
理由は第 7 節で扱います。

`ON CONFLICT` は「ぶつかったときにどうするか」を `INSERT` に書き足す構文です。
まず、ぶつかった行を黙って飛ばす `DO NOTHING`。

```sql
INSERT INTO lab.shelf (film_id, title, price)
SELECT film_id, title, price FROM lab.shelf_import
ON CONFLICT (film_id) DO NOTHING;
```

```
INSERT 0 1
```

入ったのは台帳に無かった 1 行（`film_id` 7）だけです。36 と 128 は飛ばされ、値段は元のままです。

値段も直したいなら `DO UPDATE` です。

```sql
INSERT INTO lab.shelf (film_id, title, price)
SELECT film_id, title, price FROM lab.shelf_import
ON CONFLICT (film_id) DO UPDATE
    SET title = EXCLUDED.title,
        price = EXCLUDED.price
RETURNING film_id, title, price;
```

```
 film_id |      title      | price
---------+-----------------+-------
      36 | ARGONAUTS TOWN  |  1.99
     128 | CATCH AMISTAD   |  1.99
       7 | AIRPLANE SIERRA |  4.99
```

```
INSERT 0 3
```

**`EXCLUDED` は「入れようとして弾かれた行」を指します。** `SET price = EXCLUDED.price` は
「弾かれたほうの値段で上書きする」という意味です。残っている側は表の名前で書きます（`lab.shelf.price`）。
だから `WHERE EXCLUDED.price > lab.shelf.price` を足して「今より高いときだけ上げる」とも書けます。
`ON CONFLICT (film_id)` の括弧の中は、**一意制約か一意インデックスのある列** でなければなりません。

落とし穴は、**1 つの文の中に同じキーの行が 2 つあるとき** です。

```sql
INSERT INTO lab.shelf (film_id, title, price) VALUES (3, 'A', 1.00), (3, 'B', 2.00)
ON CONFLICT (film_id) DO UPDATE SET price = EXCLUDED.price;
```

```
ERROR:  ON CONFLICT DO UPDATE command cannot affect row a second time
HINT:  Ensure that no rows proposed for insertion within the same command have duplicate constrained values.
```

1 つの文が同じ行を 2 回書き換えることはできません。
取り込み元に重複があるなら、`INSERT` の前に `DISTINCT` などで 1 行に絞ってください。

```quiz
id: on-conflict-facts
type: multi
question: |
  `ON CONFLICT` について正しい説明をすべて選んでください。
choices:
  - 括弧に書く列には、一意制約か一意インデックスが必要になる
  - "`EXCLUDED` は、入れようとして弾かれたほうの行を指す"
  - "`DO NOTHING` を付けると、ぶつかった行はエラーにならず飛ばされる"
  - 同じ 1 文の中で、同じキーの行を 2 回 `DO UPDATE` できる
answer: [0, 1, 2]
explain: |
  前の 3 つが正しい説明です。
  4 番目は誤りで、`ON CONFLICT DO UPDATE command cannot affect row a second time` になります。
  1 つの文が同じ行を 2 回書き換えることはできないためです。
  取り込み元に同じキーが 2 行あるなら、`INSERT` に渡す前に 1 行へまとめてください。
```

```quiz
id: do-nothing-result
type: predict
sql: |
  CREATE TABLE lab.quiz_up (k integer PRIMARY KEY, v text NOT NULL);
  INSERT INTO lab.quiz_up VALUES (1, 'a'), (2, 'b');
  INSERT INTO lab.quiz_up VALUES (2, 'B'), (3, 'c')
  ON CONFLICT (k) DO NOTHING;
  SELECT string_agg(v, ',' ORDER BY k) FROM lab.quiz_up;
question: |
  `(1,'a')` と `(2,'b')` が入っている表に、`(2,'B')` と `(3,'c')` を
  `ON CONFLICT (k) DO NOTHING` 付きで入れました。
  そのあと `v` を `k` 順につないだ文字列はどうなるでしょうか。
choices: ["a,b,c", "a,B,c", "a,b", "a,b,B,c"]
answer: 0
explain: |
  `a,b,c` です。`k = 2` はぶつかったので飛ばされ、`b` は `B` に **なりません** 。
  入ったのは `k = 3` の 1 行だけで、コマンドタグは `INSERT 0 1` になります。
  `B` に書き換えたいなら `DO UPDATE SET v = EXCLUDED.v` が必要です。
  `DO NOTHING` は「無ければ入れる」であって、「あれば直す」ではありません。
```

## 一致の有無で書き分ける

`ON CONFLICT` が反応するのは「入れようとしたらぶつかった」ときだけです。
「一覧に載っていない作品は棚から外す」まで一度にやるには足りません。
PostgreSQL 15 から使える `MERGE` がその道具です。

来月の計画が届いたとします。値段が入っていれば取り扱い、空欄なら取り扱い終了の印です。

```sql
CREATE TABLE lab.shelf_plan (
    film_id integer      PRIMARY KEY,
    title   text         NOT NULL,
    price   numeric(4,2)
);
INSERT INTO lab.shelf_plan VALUES
    (36, 'ARGONAUTS TOWN',      2.99),   -- 台帳にある  → 値段を直す
    ( 8, 'AIRPORT POLLOCK',     4.99),   -- 台帳に無い  → 足す
    (47, 'BABY HALL',           NULL),   -- 台帳にある  → 消す
    (99, 'BRINGING HYSTERICAL', NULL);   -- 台帳に無い  → 何もしない
```

```sql
MERGE INTO lab.shelf t
USING lab.shelf_plan s ON t.film_id = s.film_id
WHEN MATCHED AND s.price IS NULL THEN
    DELETE
WHEN MATCHED THEN
    UPDATE SET title = s.title, price = s.price
WHEN NOT MATCHED AND s.price IS NOT NULL THEN
    INSERT (film_id, title, price) VALUES (s.film_id, s.title, s.price);
```

```
MERGE 3
```

`USING` に取り込み元、`ON` に突き合わせの条件を書きます。`ON` で相手が見つかった行には `WHEN MATCHED`、
見つからなかった行には `WHEN NOT MATCHED` の枝が当たります。
枝は **上から順に見て、最初に当てはまったものだけ** が実行されます。
だから `WHEN MATCHED AND s.price IS NULL THEN DELETE` を、条件の無い `WHEN MATCHED` より
**上に** 書く必要があります。順番を逆にすると、終了の行まで更新されてしまいます。
どの枝にも当てはまらなかった行（`film_id` 99）には何も起きません。`MERGE 3` は何かをした行の合計です。

どの行に何をしたのかは `merge_action()` で分かります。
**`MERGE` の `RETURNING` と `merge_action()` は PostgreSQL 17 で入りました。**
15 と 16 では構文エラーになります。

```sql
MERGE INTO lab.shelf t
USING lab.shelf_plan s ON t.film_id = s.film_id
WHEN MATCHED AND s.price IS NULL THEN DELETE
WHEN MATCHED THEN UPDATE SET title = s.title, price = s.price
WHEN NOT MATCHED AND s.price IS NOT NULL THEN
    INSERT (film_id, title, price) VALUES (s.film_id, s.title, s.price)
RETURNING merge_action(), t.film_id, t.title, t.price;
```

```
 merge_action | film_id |      title      | price
--------------+---------+-----------------+-------
 UPDATE       |      36 | ARGONAUTS TOWN  |  2.99
 INSERT       |       8 | AIRPORT POLLOCK |  4.99
 DELETE       |      47 | BABY HALL       |  4.99
```

使い分けはこうです。

| | `ON CONFLICT` | `MERGE` |
|---|---|---|
| 何を見て分岐するか | 一意制約にぶつかったか | `ON` に書いた結合条件で一致したか |
| 一意制約 | 必要 | 不要 |
| できること | 挿入と更新 | 挿入・更新・削除・何もしない |
| 使える版 | 9.5 以降 | 15 以降（`RETURNING` は 17 以降） |

**挿入と更新だけなら `ON CONFLICT`、削除まで含むなら `MERGE`** です。
`ON CONFLICT` のほうが短く書けて、複数の接続が同時に同じ行を入れようとしたときにも安全です（第 10 章）。

```quiz
id: merge-vs-on-conflict
type: choice
question: |
  取り込み元の一覧に無くなった行を、取り込み先から消したいと考えています。
  `ON CONFLICT` ではなく `MERGE` を選ぶ理由として正しいものはどれですか。
choices:
  - "`MERGE` は一致した行を削除できる"
  - "`MERGE` は一意制約が無いと使えない"
  - "`ON CONFLICT` は 1 文で 1 行しか扱えない"
  - "`ON CONFLICT` は PostgreSQL 17 以降で使える"
answer: 0
explain: |
  `MERGE` は `WHEN MATCHED THEN DELETE` を書けるのが決定的な違いです。
  一意制約が要るのは `ON CONFLICT` のほうで、`MERGE` は `ON` の条件で突き合わせるので不要です。
  `ON CONFLICT` も `INSERT ... SELECT` と組み合わせれば 1 文で何行でも扱えます。
  版の条件も逆で、`ON CONFLICT` は 9.5 から使えます。
```

## まとめて成立させる — トランザクション

ここまで何度も「取り消してあります」と書きました。その仕組みがトランザクションです。
**複数の文をひとまとまりにして、全部成立させるか 1 つも成立させないかにする単位** です。
`BEGIN` で始め、`COMMIT` で確定し、`ROLLBACK` で全部無かったことにします。

```sql
BEGIN;
UPDATE lab.shelf SET price = 1.49;   -- WHERE を書き忘れた
ROLLBACK;
```

```
UPDATE 76
```

76 と出た時点で間違いに気づきます。まだ `COMMIT` していないので `ROLLBACK` で取り消せます。
第 3 節の 2 つの事故も、こうして取り消しました。
（第 3 節の 75 行から、第 5 節の取り込みで 1 行増えました。第 6 節の `MERGE` は増減が同じです。）
納得したときだけ `COMMIT` します。この「全部か、無しか」の性質を **原子性 (Atomicity)** と呼びます。

原子性は自分で `BEGIN` を書かないときにも効いています。
PostgreSQL では **1 つの文がそれ自体で 1 つのトランザクション** だからです。
第 5 節で 3 行のうち 1 行が主キーにぶつかったとき、残りの 2 行も入らなかったのはこのためです。

```sql
CREATE TABLE lab.atom (n integer CHECK (n > 0));
INSERT INTO lab.atom VALUES (1), (2), (-1);
```

```
ERROR:  new row for relation "atom" violates check constraint "atom_n_check"
DETAIL:  Failing row contains (-1).
```

```sql
SELECT count(*) FROM lab.atom;
```

```
 count
-------
     0
```

1 と 2 も入っていません。

**`CREATE TABLE` のような DDL もトランザクションに入ります。** `BEGIN` の中で作った表は
`ROLLBACK` すると表ごと消えるので、移行スクリプトを「途中で失敗したら全部戻す」形で書けます。

`COMMIT` が返ってきたら、その内容は電源が落ちても残ります。これが **永続性 (Durability)** です。
既定の `synchronous_commit = on` では、変更が WAL（先行書き込みログ）としてディスクに届いてから
`COMMIT` が返るからです。`off` にすると `COMMIT` が先に返り、
直前の数百ミリ秒分が電源断で失われることがあります。

### 失敗した場所から立て直す

トランザクションの中で 1 つの文がエラーになると、そのトランザクションは **中断状態** になります。
以降は `SELECT` すら通らず、`current transaction is aborted` が返ります。
抜ける方法は `ROLLBACK` しかなく、それまでの成功した作業も全部捨てることになります。

`SAVEPOINT` は、トランザクションの途中に戻り先の印を置く命令です。

```sql
BEGIN;
CREATE TABLE lab.sp_demo (n integer PRIMARY KEY);
INSERT INTO lab.sp_demo VALUES (1);

SAVEPOINT s1;
INSERT INTO lab.sp_demo VALUES (1);   -- 主キーの重複。ここで失敗する
ROLLBACK TO SAVEPOINT s1;             -- ここまで戻る。中断状態も解ける

INSERT INTO lab.sp_demo VALUES (2);
SELECT count(*) FROM lab.sp_demo;
```

```
 count
-------
     2
```

`ROLLBACK TO SAVEPOINT s1` が消すのは、`s1` を置いた後にやったことだけです。
その前に入れた 1 行は残り、中断状態が解けるので続きを実行できます。
`SET note = '特価'` のように元の値が分からなくなる書き換えも、先に印を置いておけば正確に戻せます。

トランザクションが守る 4 つの性質を、頭文字をとって **ACID** と呼びます。
A（原子性）と D（永続性）はこの章のとおり、C（一貫性）は第 1 章の制約が守ります。
残る I（独立性）は「同時に動く他のトランザクションから邪魔されない」性質で、
いちばん事故が多いところです。第 10 章で 2 つの接続を並べて見ます。

```quiz
id: statement-atomicity
type: choice
question: |
  `n integer CHECK (n > 0)` という表に、`INSERT INTO lab.atom VALUES (1), (2), (-1);` を
  1 文で実行しました。3 行目が制約に違反してエラーになります。
  そのあと表には何行入っていますか。`BEGIN` は書いていません。
choices: ["0 行", "2 行", "3 行", "1 行"]
answer: 0
explain: |
  0 行です。1 つの文はそれ自体が 1 つのトランザクションなので、
  途中で失敗すれば、その文がやったことは全部無かったことになります。
  `BEGIN` を書いていなくても原子性は効いています。
  「2 行」は 1 行ずつ `INSERT` を 3 文書いたときの答えで、そのときは 1 と 2 が残ります。
```

```quiz
id: ddl-in-transaction
type: predict
sql: |
  SAVEPOINT s;
  CREATE TABLE lab.quiz_ddl (n integer);
  INSERT INTO lab.quiz_ddl VALUES (1), (2);
  ROLLBACK TO SAVEPOINT s;
  SELECT CASE WHEN to_regclass('lab.quiz_ddl') IS NULL
              THEN '表ごと消えている'
              ELSE '空の表が残っている' END;
question: |
  トランザクションの中で `CREATE TABLE` と `INSERT` をして、そこまでを巻き戻しました。
  表はどうなっているでしょうか。

  確かめに使う `to_regclass` は、その名前の表があればその表を指す値を、
  無ければ `NULL` を返す関数です。
choices: ["表ごと消えている", "空の表が残っている", "2 行入ったまま残っている"]
answer: 0
explain: |
  表ごと消えています。PostgreSQL は `CREATE TABLE` などの DDL もトランザクションで扱うためです。
  多くのデータベースでは `CREATE TABLE` が即座に確定してしまい、空の表が残ります。
  この性質のおかげで、スキーマ変更のスクリプトを「途中で失敗したら全部戻す」形で書けます。
  なおこの例では、この画面で安全に使える `SAVEPOINT` と `ROLLBACK TO` で確かめています。
```

```quiz
id: aborted-transaction
type: choice
question: |
  トランザクションの途中で 1 つの文がエラーになりました。続けて `SELECT` を投げると
  `current transaction is aborted, commands ignored until end of transaction block` と返ります。
  この状態から立て直す方法として正しいのはどれですか。
choices:
  - 手前に置いた `SAVEPOINT` まで `ROLLBACK TO` で戻る
  - 同じ `SELECT` をもう一度投げ直すと、今度は通る
  - "`COMMIT` を投げると、エラーの前までの変更が確定する"
  - "`BEGIN` を投げ直すと、新しいトランザクションとして続く"
answer: 0
explain: |
  中断状態を抜けられるのは、トランザクションを終えるか `ROLLBACK TO SAVEPOINT` で戻るかの 2 つだけです。
  同じ文を投げ直しても同じエラーが返ります。
  `COMMIT` は確定せず `ROLLBACK` として扱われるので、変更は残りません。
  `BEGIN` を投げても中断状態は解けず、同じ `current transaction is aborted` が返ります。
```

```quiz
id: savepoint-rollback-to
type: predict
sql: |
  CREATE TABLE lab.quiz_sp (n integer);
  INSERT INTO lab.quiz_sp VALUES (1), (2), (3);
  SAVEPOINT s;
  DELETE FROM lab.quiz_sp;
  INSERT INTO lab.quiz_sp VALUES (9);
  ROLLBACK TO SAVEPOINT s;
  SELECT count(*) FROM lab.quiz_sp;
question: |
  3 行入れたあとに `SAVEPOINT s` を置き、全行を消して 1 行入れ、`ROLLBACK TO SAVEPOINT s` で戻しました。
  最後に数えると何行でしょうか。
choices: ["0", "1", "3", "4"]
answer: 2
explain: |
  3 行です。`ROLLBACK TO SAVEPOINT s` が取り消すのは `s` を置いた後にやったことだけなので、
  `DELETE` と 1 行の `INSERT` が消え、最初の 3 行が戻ります。
  0 は `DELETE` が残った場合、1 は `INSERT` だけ残った場合、4 は何も取り消されなかった場合の数です。
  `s` より前に入れた 3 行は、`ROLLBACK TO` では消えません。
```
