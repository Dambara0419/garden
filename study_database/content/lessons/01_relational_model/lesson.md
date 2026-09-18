---
title: リレーショナルモデルと表
summary: 表・キー・外部キー・型・NULL という、データベースの骨組みをそろえる
docs:
  - title: 2.3. Creating a New Table
    url: https://www.postgresql.org/docs/18/tutorial-table.html
  - title: 5.1. Table Basics
    url: https://www.postgresql.org/docs/18/ddl-basics.html
  - title: 5.5. Constraints
    url: https://www.postgresql.org/docs/18/ddl-constraints.html
  - title: 9.2. Comparison Functions and Operators
    url: https://www.postgresql.org/docs/18/functions-comparison.html
---

第 0 章で「データベースは表の集まりです」と書きました。この章では、その 1 文を分解します。

表とは何を決めたものなのか。1 行をどうやって 1 つに指すのか。表と表はどうつながるのか。
列に型があると何が起きるのか。そして「値が無い」をどう表すのか。
この 5 つが、この先どの章にも出てくる骨組みです。

最後の節では自分で表を作ります。作った表にわざと違反する行を入れて、
PostgreSQL がどう止めてくれるのかを確かめます。

## 表は「行の集合」です

「データを表で持つ」と言ったとき、具体的に何を決めているのでしょうか。
決めているのは 2 つだけです。どんな列を並べるか、それぞれの列にどんな型の値を入れるか。

リレーショナルデータベースの表は、数学の **関係 (relation)** という考えをそのまま持ち込んだものです。
用語の対応はこうなっています。理論の本を読むときに必要になるので、ここで並べておきます。

| 理論の言葉 | このコースでの言い方 | `city` 表での例 |
|---|---|---|
| 関係 (relation) | 表 | `city` |
| 属性 (attribute) | 列 | `city_id` / `city` / `country_id` |
| 定義域 (domain) | 型 | `integer` / `text` |
| タプル (tuple) | 行 | `(1, 'A Corua (La Corua)', 87)` |

実際に見てみます。

```sql
SELECT city_id, city, country_id FROM city LIMIT 5;
```

```
 city_id |        city        | country_id
---------+--------------------+------------
       1 | A Corua (La Corua) |         87
       2 | Abha               |         82
       3 | Abu Dhabi          |        101
       4 | Acua               |         60
       5 | Adana              |         97
```

ここから大事な性質が 2 つ出てきます。

**1 つめ。集合には順序がありません。** ですから表の行にも順序はありません。
上の結果が `city_id` の順に並んでいるのは、たまたまそう返っただけです。
PostgreSQL は `ORDER BY` を書かないかぎり、どの順で返すかを一切約束しません。
並び順がほしければ、取り出すときに指定します。

```sql
SELECT city_id, city FROM city ORDER BY city LIMIT 5;
```

```
 city_id |        city
---------+--------------------
       2 | Abha
       3 | Abu Dhabi
       1 | A Corua (La Corua)
       4 | Acua
       5 | Adana
```

同じ 5 行ではありません。`city_id` の 1 番から 5 番ではなく、名前の順で先頭 5 件です。

ここが最初の落とし穴です。`ORDER BY` を書かずに何度か実行すると、
毎回同じ順で返ってくるので「大丈夫そうだ」と思ってしまいます。
しかし行を 1 つ更新しただけで順序は変わります。この章の最後の節で、実際に変わるところを見せます。
**順序に意味があるなら必ず `ORDER BY` を書く。** これは例外のない規則です。

**2 つめ。集合なら同じ要素は 2 つ入りません。** ところが SQL の表は同じ行を 2 つ持てます。

```sql
SELECT rating FROM film LIMIT 6;
```

```
 rating
--------
 NC-17
 R
 PG-13
 G
 PG-13
 G
```

`PG-13` の行も `G` の行も 2 つあります。理論の関係とは違い、SQL の表は重複を許します。
だから「この行とあの行は別の行だ」と言える仕組みを、自分で表に付ける必要があります。
それが次の節のキーです。

```quiz
id: rows-have-no-order
type: choice
question: |
  `SELECT city_id, city FROM city LIMIT 5;` を 10 回実行したら、10 回とも同じ 5 行が同じ順で返りました。
  この結果から言えることはどれですか。
choices:
  - 今回はたまたまそうなっただけで、次も同じとはかぎらない
  - 表の行は物理的に city_id 順に並んでいるので、この先も同じ順で返る
  - LIMIT を付けたときだけ順序が保証される
answer: 0
explain: |
  何回同じ結果が出ても、順序は保証されていません。
  2 番目が違うのは、行の並びが固定ではないからです。行を更新すると位置が変わりますし、
  PostgreSQL が読み方（実行計画）を変えれば返る順も変わります。
  3 番目も違います。`LIMIT` は「何行で打ち切るか」を決めるだけで、どの行を残すかは順序次第です。
  順序の無い集合から `ORDER BY` 無しで 5 行取ると、どの 5 行が来るかも決まりません。
```

```quiz
id: duplicate-rows
type: choice
question: |
  理論上の関係 (relation) は集合なので、まったく同じタプルを 2 つ含みません。
  SQL の表ではどうなっていますか。
choices:
  - まったく同じ内容の行を 2 つ持てる
  - まったく同じ内容の行は PostgreSQL が自動で 1 つにまとめる
  - まったく同じ内容の行を入れようとするとエラーになる
answer: 0
explain: |
  SQL の表は重複を許します。理論の関係とはここが違います。
  自動でまとめることも、エラーで止めることもしません。制約を付けていなければ黙って 2 行入ります。
  困るのは消すときです。同じ行が 2 つあると「片方だけ消す」と指定する手段がありません。
  だから次の節の主キーが要ります。
```

## 行を 1 つに決める

「顧客 1 番の住所を直しておいて」と頼まれたとします。
`UPDATE` で直すには、まずその 1 行を指せなければいけません。行を 1 つに指す仕組みがキーです。

**候補キー (candidate key)** は、「その値が決まれば行が 1 つに決まる」列の組で、
そこからどの列を取り除いても一意でなくなるもの、つまり余分な列を含まないものです。
1 つの表に候補キーが複数あることは珍しくありません。

候補キーかどうかは数えれば分かります。行数と、重複を除いた値の数が同じなら一意です。
`count(DISTINCT 列)` が「重複を除いて数える」書き方です。

```sql
SELECT count(*)                  AS gyo_su,
       count(DISTINCT customer_id) AS id_shurui,
       count(DISTINCT email)       AS email_shurui,
       count(DISTINCT uuid)        AS uuid_shurui
FROM customer;
```

```
 gyo_su | id_shurui | email_shurui | uuid_shurui
--------+-----------+--------------+-------------
    999 |       999 |          999 |         999
```

999 行に対して 3 つとも 999 種類です。`customer_id` も `email` も `uuid` も、
今のデータでは行を一意に決めています。どれも候補キーになりえます。

**主キー (primary key)** は、候補キーのうち「この表ではこれを使う」と決めて宣言したものです。
`customer` 表では `customer_id` が主キーです。宣言すると PostgreSQL が重複と NULL を禁止します。

ここに落とし穴があります。**「今たまたま重複が無い」ことと「重複しないと保証されている」ことは別です。**
どの列が本当に守られているかは、一意性のインデックスを見れば分かります。

```sql
SELECT indexname, indexdef
FROM pg_indexes
WHERE schemaname = 'public' AND tablename = 'customer'
ORDER BY indexname;
```

```
     indexname     |                                    indexdef
-------------------+--------------------------------------------------------------------------------
 customer_pkey     | CREATE UNIQUE INDEX customer_pkey ON public.customer USING btree (customer_id)
 customer_uuid_key | CREATE UNIQUE INDEX customer_uuid_key ON public.customer USING btree (uuid)
 idx_fk_address_id | CREATE INDEX idx_fk_address_id ON public.customer USING btree (address_id)
 idx_fk_store_id   | CREATE INDEX idx_fk_store_id ON public.customer USING btree (store_id)
 idx_last_name     | CREATE INDEX idx_last_name ON public.customer USING btree (last_name)
```

`UNIQUE` と付いているのは `customer_id` と `uuid` だけです。`email` を守るものはありません。
つまり、同じメールアドレスの顧客が 2 人登録されても PostgreSQL は止めません。
「メールアドレスで顧客を特定する」コードを書くと、いつか壊れます。
数えて一意だったことは、設計上の保証にはなりません。

主キーは 1 列とはかぎりません。作品と俳優の対応を入れる `film_actor` 表を数えてみます。

```sql
SELECT count(*)                            AS gyo_su,
       count(DISTINCT film_id)             AS film_shurui,
       count(DISTINCT (actor_id, film_id)) AS kumi_shurui
FROM film_actor;
```

```
 gyo_su | film_shurui | kumi_shurui
--------+-------------+-------------
   5462 |         997 |        5462
```

`film_id` だけでは 997 種類しかなく、5462 行を区別できません。
`(actor_id, film_id)` の組にして初めて 5462 種類になり、行が 1 つに決まります。
このような主キーを **複合主キー** と呼びます。括弧でくくると 2 列を 1 つの値として数えられます。

```quiz
id: predict-distinct-email
type: predict
sql: SELECT count(DISTINCT email) FROM customer;
question: |
  `customer` 表は 999 行あります。`email` に重複があるかどうかを、数えて確かめます。
  この SQL は何を返すでしょうか。
choices: ["999", "998", "990", "1"]
answer: 0
explain: |
  999 です。行数と同じなので、重複しているメールアドレスは 1 件もありません。
  もし 998 なら、どこか 2 行が同じメールアドレスを持っていることになります。
  ただしこれは「今このデータでは重複が無い」という観測でしかありません。
  `email` には一意性のインデックスが無いので、明日重複が入っても PostgreSQL は止めません。
```

```quiz
id: count-distinct-title
type: sql
question: |
  `film` 表の `title` が候補キーになりうるか、つまり同じ題名の作品が無いかを確かめたいです。
  行数と、重複を除いた題名の数を、1 行に並べて出す SQL を書いてください。
starter: |
  SELECT
  FROM film;
solution: SELECT count(*), count(DISTINCT title) FROM film;
explain: |
  `SELECT count(*), count(DISTINCT title) FROM film;` です。答えは 1000 と 1000 でした。
  同じ数なので、今のデータに同じ題名の作品はありません。`title` は候補キーになりえます。
  それでも主キーに選ぶのは考えものです。題名は後から直したくなりますし、
  続編で同じ題名が出てくる可能性もあります。主キーには変わらない値を選びます。
```

## 表と表をつなぐ

`customer` 表に国名の列はありません。では「顧客 1 番はどの国の人か」はどう調べるのでしょうか。
答えは、表を順にたどることです。`customer` は住所の番号を、`address` は市の番号を、
`city` は国の番号を持っています。

```sql
SELECT customer_id, first_name, last_name, address_id FROM customer WHERE customer_id = 1;
SELECT address_id, address, city_id FROM address WHERE address_id = 5;
SELECT city_id, city, country_id FROM city WHERE city_id = 463;
SELECT country_id, country FROM country WHERE country_id = 50;
```

```
 customer_id | first_name | last_name | address_id
-------------+------------+-----------+------------
           1 | MARY       | SMITH     |          5

 address_id |    address     | city_id
------------+----------------+---------
          5 | 1913 Hanoi Way |     463

 city_id |  city  | country_id
---------+--------+------------
     463 | Sasebo |         50

 country_id | country
------------+---------
         50 | Japan
```

顧客 1 番は Sasebo、つまり Japan の人でした。
4 回に分けて書きましたが、第 3 章ではこれを 1 文で書けるようになります。

この「`customer.address_id` は `address.address_id` を指している」という約束を
表に宣言したものが **外部キー (foreign key)** です。宣言を見てみます。

```sql
SELECT conname, pg_get_constraintdef(oid) AS teigi
FROM pg_constraint
WHERE conrelid = 'customer'::regclass AND contype = 'f';
```

```
         conname          |                                    teigi
--------------------------+----------------------------------------------------------------------------------------------
 customer_address_id_fkey | FOREIGN KEY (address_id) REFERENCES address(address_id) ON UPDATE CASCADE ON DELETE RESTRICT
 customer_store_id_fkey   | FOREIGN KEY (store_id) REFERENCES store(store_id) ON UPDATE CASCADE ON DELETE RESTRICT
```

外部キーが守るものを **参照整合性 (referential integrity)** と呼びます。守る内容は 2 つです。

**1 つめ。参照先に無い値は入れられません。** 存在しない国を指す市を作ろうとすると止まります。

```sql
INSERT INTO city (city, country_id) VALUES ('Nowhere', 9999);
```

```
ERROR:  insert or update on table "city" violates foreign key constraint "city_country_id_fkey"
DETAIL:  Key (country_id)=(9999) is not present in table "country".
```

**2 つめ。参照されている行は消せません。** 日本 (`country_id` = 50) を消そうとすると止まります。

```sql
DELETE FROM country WHERE country_id = 50;
```

```
ERROR:  update or delete on table "country" violates RESTRICT setting of foreign key constraint "city_country_id_fkey" on table "city"
DETAIL:  Key (country_id)=(50) is referenced from table "city".
```

この 2 つがあるおかげで、「どこの市かも分からない住所」や「存在しない顧客の貸出記録」が
データベースの中に生まれません。`ON DELETE RESTRICT` は「参照されているなら削除を断る」という指定です。
`ON UPDATE CASCADE` は「参照先の値が変わったら、こちらも追いかけて変える」という指定です。

落とし穴があります。**外部キーが付いていない参照もあります。**
`payment` 表は `rental_id` を持っていますが、`rental` への外部キー制約はありません
（`payment` が月ごとに分割された表だからです。第 14 章で扱います）。
制約が無い列については、PostgreSQL は何も守ってくれません。
どの参照が守られているかは、上のように `pg_constraint` を見て確かめます。

```quiz
id: fk-what-it-prevents
type: multi
question: |
  `city.country_id` が `country.country_id` への外部キーになっています。
  このとき PostgreSQL がエラーで止めるものをすべて選んでください。
choices:
  - country に存在しない country_id を持つ市を追加する
  - city から参照されている国を country から削除する
  - 同じ名前の市を city に 2 行追加する
  - city の country_id を NULL にする
answer: [0, 1]
explain: |
  外部キーが守るのは「参照先に無い値を入れない」と「参照されている行を消させない」の 2 つです。
  3 番目は外部キーとは無関係です。市の名前の重複を止めたいなら `UNIQUE` を別に付けます。
  4 番目も外部キーは止めません。外部キーの列が NULL のときは「どこも参照していない」と扱われ、
  照合そのものが行われないからです。ここは `NOT NULL` が担当します。実際 `city.country_id` には
  `NOT NULL` が付いているので、そちらのエラーで止まります。
```

```quiz
id: fk-delete-error
type: choice
question: |
  `DELETE FROM country WHERE country_id = 50;` を実行すると、
  `violates RESTRICT setting of foreign key constraint` というエラーで止まります。
  このとき `country` と `city` はどうなっていますか。
choices:
  - どちらも変わっていない。文全体が取り消される
  - country の行だけ消え、city には country_id = 50 の行が残る
  - country の行が消え、city の該当行の country_id が NULL になる
answer: 0
explain: |
  エラーになった文は、何も変えずに丸ごと取り消されます。「途中まで消えた」状態にはなりません。
  2 番目の状態こそ外部キーが防ごうとしているものです。存在しない国を指す市が残ると、
  その市の国名を引けなくなります。
  3 番目は `ON DELETE SET NULL` を指定したときの動きです。この外部キーは `RESTRICT` なので、
  そもそも削除を断ります。
```

## 型があるということ

列の型は「その列に入れてよい値の集合」と「その値に使える演算」の両方を決めます。
型があると何が良いのでしょうか。**間違いが、遅くではなく早く分かることです。**

`film_id` は `integer` です。そこに文字列を比べようとすると、実行した瞬間に止まります。

```sql
SELECT * FROM film WHERE film_id = 'abc';
```

```
ERROR:  invalid input syntax for type integer: "abc"
LINE 1: SELECT * FROM film WHERE film_id = 'abc';
                                           ^
```

エラーは親切です。困るのは、型が合ってしまって静かに違う意味になるときです。

```sql
SELECT '9' > '100' AS moji_no_hikaku, 9 > 100 AS suchi_no_hikaku;
```

```
 moji_no_hikaku | suchi_no_hikaku
----------------+-----------------
 t              | f
```

`9 > 100` は偽です。ところが `'9' > '100'` は真になります。
文字列として比べると、1 文字目の `9` と `1` を見た時点で `9` の方が大きいと決まるからです。
数値を `text` の列に入れてしまうと、並べ替えも範囲の絞り込みもこの規則で動きます。
エラーは出ません。ただ答えが違うだけです。
`film.length` が `smallint`、`film.rental_rate` が `numeric(4,2)` になっているのは、
こういう事故を型の段階で止めるためです。

PostgreSQL に特有の落とし穴も 1 つ挙げておきます。**引用符の使い分けです。**
シングルクォートは文字列、ダブルクォートは列や表の名前を表します。
そして引用しない名前は、すべて小文字に畳まれます。

```sql
SELECT count(*) FROM FILM;     -- 動く。FILM は film に畳まれる
SELECT count(*) FROM "FILM";   -- 動かない
```

```
ERROR:  relation "FILM" does not exist
LINE 1: SELECT count(*) FROM "FILM";
                             ^
```

`"FILM"` は「大文字の FILM という名前の表」を指すので、見つかりません。
他のデータベースから移ってくると、ここでよく詰まります。
迷ったら、表名も列名も引用符を付けずに小文字で書いてください。

```quiz
id: predict-text-vs-number
type: predict
sql: SELECT '9' > '100' AS kekka;
question: |
  `'9'` と `'100'` は、引用符で囲まれているので文字列です。
  PostgreSQL は真を `t`、偽を `f` と表示します。この SQL は何を返すでしょうか。
choices: ["t", "f"]
answer: 0
explain: |
  `t`、つまり真です。文字列は 1 文字ずつ先頭から比べます。`'9'` と `'1'` を比べた時点で
  `'9'` の方が大きいと決まり、残りの `00` は見ません。
  引用符を外して `9 > 100` と書けば数値として比べるので `f` になります。
  数値を `text` の列に入れると、並べ替えがこの規則で行われます。エラーは出ず、順序だけが狂います。
```

```quiz
id: identifier-case
type: choice
question: |
  `SELECT * FROM "Film";` はエラーになり、`SELECT * FROM Film;` は動きます。なぜですか。
choices:
  - 引用しない名前は小文字に畳まれるが、二重引用符で囲むとその綴りのまま扱われるから
  - 二重引用符の中は文字列として扱われ、表名にならないから
  - PostgreSQL では表名に大文字を使えないから
answer: 0
explain: |
  引用しない `Film` は `film` に畳まれるので見つかります。`"Film"` は綴りをそのまま指すので、
  `Film` という名前の表を探しに行き、見つからずに止まります。
  2 番目は違います。文字列はシングルクォートで、`'Film'` と書きます。
  3 番目も違います。大文字を含む名前の表も作れますが、以後いつも二重引用符が必要になるので、
  普通は小文字だけで名前を付けます。
```

## NULL は「値が無い」ということ

「まだ返ってきていない DVD」の返却日には、何を入れておけばよいでしょうか。
`0` でも空文字でもありません。**値がまだ無い**のです。これを表すのが `NULL` です。

`NULL` と空文字は別物です。`address` 表の `address2` 列がちょうど両方を含んでいます。

```sql
SELECT address_id, address2 IS NULL AS null_ka, length(address2) AS moji_su
FROM address
ORDER BY address_id
LIMIT 6;
```

```
 address_id | null_ka | moji_su
------------+---------+---------
          1 | t       |
          2 | t       |
          3 | t       |
          4 | t       |
          5 | f       |       0
          6 | f       |       0
```

1 番から 4 番は `NULL` で、文字数も `NULL` です。長さを聞くこと自体ができません。
5 番と 6 番は空文字で、文字数は 0 です。こちらは「値はある。中身が空なだけ」です。
1003 行のうち `NULL` は 4 行、空文字は 999 行あります。
画面ではどちらも空白に見えるので、`IS NULL` で聞かないと区別できません。

ここから **3 値論理** の話になります。SQL の条件は真と偽の 2 つではなく、
真・偽・**不明 (unknown)** の 3 つの値を取ります。`NULL` が混じった比較はすべて不明になります。

```sql
SELECT count(*) FROM rental WHERE return_date IS NULL;
SELECT count(*) FROM rental WHERE return_date = NULL;
```

```
 count          IS NULL と書いたとき
-------
   241

 count          = NULL と書いたとき
-------
     0
```

`= NULL` が 0 件なのは、まさにこの規則のためです。
「値が分からないもの」と「値が分からないもの」が等しいかどうかは、分かりません。
結果は真でも偽でもなく不明になり、`WHERE` は不明の行を通しません。
だから `NULL` かどうかを調べるには専用の `IS NULL` を使います。`= NULL` はエラーにならず、
黙って 0 件を返します。静かに間違う典型です。

`count` にも同じ話があります。

```sql
SELECT count(*) AS zentai, count(return_date) AS henkyaku_zumi FROM rental;
```

```
 zentai | henkyaku_zumi
--------+---------------
  51805 |         51564
```

`count(*)` は行を数えます。`count(列)` はその列が `NULL` でない行だけを数えます。
差の 241 が、まだ返ってきていない貸出です。
`count(*)` のつもりで `count(列)` と書くと、`NULL` の行が黙って消えます。

最後に、この先で必ず一度はやられるものを触りだけ紹介します。`NOT IN` と `NULL` の組み合わせです。

```sql
SELECT count(*) FROM country WHERE country_id NOT IN (1, 2);
SELECT count(*) FROM country WHERE country_id NOT IN (1, 2, NULL);
```

```
 count          NOT IN (1, 2)
-------
   107

 count          NOT IN (1, 2, NULL)
-------
     0
```

`country` は 109 行なので、1 番と 2 番を除けば 107 行です。
ところが候補に `NULL` を 1 つ足すだけで 0 件になります。
`NOT IN` は「どれとも等しくない」を順に確かめる書き方で、`NULL` との比較が不明になった時点で
全体が不明になり、どの行も通らなくなるためです。第 5 章でくわしく扱います。
ここでは「`NULL` が混じると `NOT IN` は空になる」とだけ覚えてください。

```quiz
id: predict-equals-null
type: predict
sql: SELECT count(*) FROM rental WHERE return_date = NULL;
question: |
  `rental` 表は 51805 行あり、そのうち 241 行は `return_date` が `NULL` です。
  まだ返ってきていない貸出を数えるつもりで `= NULL` と書いてしまいました。何行返るでしょうか。
choices: ["241", "0", "51564", "51805"]
answer: 1
explain: |
  0 行です。`return_date = NULL` は真にも偽にもならず不明になり、`WHERE` はどの行も通しません。
  241 は `IS NULL` と正しく書いたときの答えです。この間違いはエラーにならないのが厄介で、
  「未返却は 0 件です」という報告が出来上がってしまいます。
  51564 は返却済みの数、51805 は全体の行数です。
```

```quiz
id: null-vs-empty
type: multi
question: |
  `address2` 列について、正しい説明をすべて選んでください。
  この列は 1003 行のうち 4 行が `NULL`、999 行が空文字です。
choices:
  - NULL の行では length(address2) も NULL になる
  - 空文字の行では length(address2) が 0 になる
  - WHERE address2 = '' は 999 行に一致する
  - WHERE address2 = '' は NULL の 4 行にも一致する
answer: [0, 1, 2]
explain: |
  `NULL` は「値が無い」ので、長さを聞いても答えは出ず `NULL` が返ります。
  空文字は値がある状態なので、長さは 0 です。
  4 番目だけが誤りです。`NULL = ''` は偽ではなく不明になるため、`WHERE` を通りません。
  `NULL` の 4 行を取り出したいときは `IS NULL` を使います。
```

## 自分で表を作る

ここまでは出来上がった表を読んできました。最後に自分で作ります。
PostgreSQL 公式チュートリアルに出てくる `cities` と `weather` に相当する表を、`lab` スキーマに作ります。
公式ドキュメントを読み始めるとき、同じ表が手元にあると話が早いからです。

```sql
CREATE TABLE lab.cities (
    name       text    PRIMARY KEY,
    country    text    NOT NULL,
    population integer NOT NULL CHECK (population >= 0)
);

CREATE TABLE lab.weather (
    city     text    NOT NULL REFERENCES lab.cities (name),
    taken_on date    NOT NULL,
    temp_lo  integer NOT NULL,
    temp_hi  integer NOT NULL,
    prcp     real,
    PRIMARY KEY (city, taken_on),
    CHECK (temp_lo <= temp_hi)
);
```

この 2 つの `CREATE TABLE` に、この章で扱った制約が全部入っています。

| 制約 | 書いた場所 | 何を禁じるか |
|---|---|---|
| `NOT NULL` | `country`, `city`, `taken_on`, `temp_lo`, `temp_hi` | その列を空にすること |
| `PRIMARY KEY` | `cities.name`, `weather` の `(city, taken_on)` | 重複と NULL。行を 1 つに決める |
| `REFERENCES` | `weather.city` | `lab.cities` にいない都市を書くこと |
| `CHECK` | `population >= 0`, `temp_lo <= temp_hi` | 値そのものがおかしいこと |

`prcp`（降水量）にだけ何も付いていません。これは意図したものです。
`0` は「降らなかった」、`NULL` は「測っていない」を表します。前の節の区別がここで効きます。
データを入れてみます。

```sql
INSERT INTO lab.cities (name, country, population) VALUES
    ('Kyoto',         'Japan',         1448000),
    ('San Francisco', 'United States',  808000);

INSERT INTO lab.weather (city, taken_on, temp_lo, temp_hi, prcp) VALUES
    ('Kyoto',         '2026-07-01', 24, 33, 12.5),
    ('Kyoto',         '2026-07-02', 25, 31, 0),
    ('San Francisco', '2026-07-01', 12, 19, NULL);
```

では、わざと違反してみます。エラーメッセージは学習材料です。1 つずつ読んでください。

```sql
INSERT INTO lab.weather (city, taken_on, temp_lo, temp_hi) VALUES ('Osaka', '2026-07-01', 25, 32);
```

```
ERROR:  insert or update on table "weather" violates foreign key constraint "weather_city_fkey"
DETAIL:  Key (city)=(Osaka) is not present in table "cities".
```

```sql
INSERT INTO lab.weather (city, taken_on, temp_lo, temp_hi) VALUES ('Kyoto', '2026-07-03', 35, 20);
```

```
ERROR:  new row for relation "weather" violates check constraint "weather_check"
DETAIL:  Failing row contains (Kyoto, 2026-07-03, 35, 20, null).
```

```sql
INSERT INTO lab.weather (city, taken_on, temp_lo, temp_hi) VALUES ('Kyoto', '2026-07-01', 20, 30);
```

```
ERROR:  duplicate key value violates unique constraint "weather_pkey"
DETAIL:  Key (city, taken_on)=(Kyoto, 2026-07-01) already exists.
```

```sql
INSERT INTO lab.weather (city, taken_on, temp_hi) VALUES ('Kyoto', '2026-07-05', 30);
```

```
ERROR:  null value in column "temp_lo" of relation "weather" violates not-null constraint
DETAIL:  Failing row contains (Kyoto, 2026-07-05, null, 30, null).
```

どのエラーも、どの制約が、どの行の、どの値で止めたかを書いています。
制約を書いておけば、おかしなデータはアプリケーションの外側、データベースの入口で止まります。
アプリケーションが 3 つあっても、止まる場所は 1 か所です。

最後に、第 1 節の宿題を回収します。「行に順序は無い」を実際に見ます。

```sql
SELECT city, taken_on, temp_hi FROM lab.weather;
```

```
     city      |  taken_on  | temp_hi
---------------+------------+---------
 Kyoto         | 2026-07-01 |      33
 Kyoto         | 2026-07-02 |      31
 San Francisco | 2026-07-01 |      19
```

ここで 1 行だけ更新して、もう一度まったく同じ SELECT を実行します。

```sql
UPDATE lab.weather SET temp_hi = 34 WHERE city = 'Kyoto' AND taken_on = '2026-07-01';
SELECT city, taken_on, temp_hi FROM lab.weather;
```

```
     city      |  taken_on  | temp_hi
---------------+------------+---------
 Kyoto         | 2026-07-02 |      31
 San Francisco | 2026-07-01 |      19
 Kyoto         | 2026-07-01 |      34
```

`UPDATE` した行が最後に移りました。PostgreSQL は行を書き換えるとき、
元の場所を残したまま新しい内容を別の場所に書くためです（第 10 章で扱います）。
`ORDER BY` を書いていないので、PostgreSQL はこの新しい並びで返して構いません。
**表示の順序が要るなら `ORDER BY` を書く。** この章でいちばん覚えて帰ってほしい規則です。

以上で骨組みがそろいました。節ごとの演習を 9 問すべて解いたら、第 2 章に進んでください。

```quiz
id: which-constraint-stops-it
type: choice
question: |
  上の `lab.weather` に `('Kyoto', '2026-07-02', 26, 30, NULL)` を入れようとすると止まります。
  止めているのはどの制約ですか。
choices:
  - PRIMARY KEY (city, taken_on)
  - REFERENCES lab.cities (name)
  - CHECK (temp_lo <= temp_hi)
  - temp_lo の NOT NULL
answer: 0
explain: |
  `('Kyoto', '2026-07-02')` の組はすでに入っているので、主キーの重複で止まります。
  `Kyoto` は `lab.cities` にいるので外部キーは通ります。
  26 は 30 以下なので `CHECK` も通ります。`temp_lo` にも 26 が入っているので `NOT NULL` も通ります。
  `prcp` が `NULL` なのは問題ありません。この列には制約を付けていないからです。
```
