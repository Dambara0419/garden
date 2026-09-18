---
title: データ型と PostgreSQL 固有機能
summary: 値に合った型を選び、範囲型・配列・JSONB・全文検索という PostgreSQL の道具を使う
docs:
  - title: 8.1. Numeric Types
    url: https://www.postgresql.org/docs/18/datatype-numeric.html
  - title: 8.14. JSON Types
    url: https://www.postgresql.org/docs/18/datatype-json.html
  - title: 8.17. Range Types
    url: https://www.postgresql.org/docs/18/rangetypes.html
  - title: 12. Full Text Search
    url: https://www.postgresql.org/docs/18/textsearch.html
---

表の設計でいちばん最初に決めるのは、列の型です。型は「入れてよい値」と「使える演算」の両方を決めます。
ここを間違えると、エラーは出ないのに数字が合わない、という直しにくい不具合になります。

前半の 4 つの節では、値に合った型を選びます。数値と UUID、日付と時刻、期間、
そして「取りうる値が決まっている列」の順です。
後半の 3 つの節は、1 つの列に構造を入れる道具です。配列、JSONB、全文検索を扱います。
どれも「表を分けるべきか、1 列に収めるべきか」の判断が要るので、使いどころも一緒に書きます。

配列も JSON も ENUM も、今では他のデータベースにあります。PostgreSQL が違うのは、
それぞれに専用の演算子と索引がそろっていて、実際に検索の道具として使えるところです。
範囲型と `EXCLUDE` 制約に至っては、他のデータベースではまず見かけません。

この章で出てくる SQL は **[Playground](http://localhost:5173/playground)** で試せます。
演習画面と違って実行した結果が残るので、自分で表を作る実験はこちらでしてください。
作る場所は `lab` スキーマです。

## 近い型で済ませない — numeric と uuid

型は「近ければよい」ものではありません。金額を `double precision`（浮動小数点）で持つと、
合計が合わなくなります。`payment.amount` は `numeric(5,2)` です。両方の型で足して比べてください。

```sql
SELECT sum(amount) AS numeric_no_goukei,
       sum(amount::double precision) AS float_no_goukei
FROM payment;
```

```
 numeric_no_goukei |  float_no_goukei
-------------------+-------------------
         170962.39 | 170962.3899999787
```

同じ 51061 行を足しただけで、小数第 2 位から下がずれました。
原因は足し算ではなく、値の持ち方にあります。

```sql
SELECT 0.1::float8 + 0.2::float8 = 0.3::float8 AS hitoshii;
```

```
 hitoshii
----------
 f
```

浮動小数点は値を 2 進数の小数で持ちます。10 進数の `0.1` は 2 進数では循環小数になり、
どこかで打ち切るしかありません。その誤差が積み上がり、等号すら成り立たなくなります。
`numeric` は 10 進数のまま桁を持つので、この誤差が起きません。

| 型 | 大きさ | 使うところ |
|---|---|---|
| `integer` | 4 バイト、約 ±21 億 | 個数、番号、主キー |
| `bigint` | 8 バイト、約 ±922 京 | 21 億を超える主キー、バイト数 |
| `numeric(p, s)` | 可変。桁が増えるほど大きい | **金額、割合、誤差が許されない数** |
| `double precision` | 8 バイト | 座標、測定値、統計 |

`integer` の上限は本当に上限です。超えると静かに壊れるのではなく止まります。

```sql
SELECT 2147483647::integer + 1;
```

```
ERROR:  integer out of range
```

主キーが 21 億に届きそうな表では `bigint` にします。

### UUID は `uuid` 型で持つ

文字列で持ちがちな値の代表が UUID です。PostgreSQL には専用の `uuid` 型があります。
`customer.uuid` がそれです。同じ値を 2 つの型で持たせて、大きさを測ってみます。

```sql
CREATE TABLE lab.szchk (u uuid, t text);
INSERT INTO lab.szchk
VALUES ('019faa23-3a86-7f23-86c4-ef6274588090', '019faa23-3a86-7f23-86c4-ef6274588090');

SELECT pg_column_size(u) AS uuid_gata, pg_column_size(t) AS text_gata FROM lab.szchk;
```

```
 uuid_gata | text_gata
-----------+-----------
        16 |        37
```

表に入った状態で 16 バイトと 37 バイトです。UUID の形をしていない値を入れた時点で
止まってくれるという利点もあります。

PostgreSQL 18 には `uuidv7()` が組み込みで入りました。`customer.uuid` の既定値がこれです。
v7 の UUID は先頭にミリ秒の時刻を埋め込んであるので、生成した順に値が大きくなります。
索引に追記するとき新しい値がいつも右端に入るので、索引が散らからずに済みます（第 11 章）。
時刻を隠したいときは、ランダムな `uuidv4()` を使ってください。

```sql
SELECT uuid, uuid_extract_version(uuid) AS ver,
       uuid_extract_timestamp(uuid) AS jikoku, create_date
FROM customer WHERE customer_id = 1;
```

```
                 uuid                 | ver |           jikoku           | create_date
--------------------------------------+-----+----------------------------+-------------
 019faa23-3a86-7f23-86c4-ef6274588090 |   7 | 2026-07-28 19:11:03.302+00 | 2022-05-20
```

取り出せた時刻は 2026-07-28 ですが、この顧客の登録日は 2022-05-20 です。
題材データを作ったときの時刻が入っているだけです。
**UUID の時刻を業務上の日時として使わないでください。**

```quiz
id: float-equality
type: predict
sql: SELECT 0.1::float8 + 0.2::float8 = 0.3::float8 AS kekka;
question: |
  `double precision`（`float8`）で `0.1 + 0.2` を計算し、`0.3` と等しいか比べます。
  PostgreSQL は真を `t`、偽を `f` と表示します。どちらが返るでしょうか。
choices: ["t", "f", "NULL", "エラーになる"]
answer: 1
explain: |
  `f` です。2 進数では `0.1` も `0.2` も `0.3` も循環小数になり、打ち切った誤差が残ります。
  その誤差は足し算だけでなく等号にも効くので、「合計が一致するはず」の突き合わせが静かに失敗します。
  キャストを外して `0.1 + 0.2 = 0.3` と書くと、PostgreSQL は両辺を `numeric` として扱うので `t` になります。
  金額や割合を `double precision` で持ってはいけない理由がこれです。
```

```quiz
id: uuid-column-type
type: choice
question: |
  新しい表に UUID を保存する列を作ります。どの型を選びますか。
choices:
  - uuid
  - text
  - character(36)
  - varchar(36)
answer: 0
explain: |
  `uuid` です。16 バイトで済み、UUID の形をしていない値は入れた時点で止まります。
  `text` は同じ値が 37 バイトになり、大文字小文字やハイフンの違う書き方も通ってしまいます。
  `character(36)` は第 2 章で見た空白埋めの問題まで抱えます。
  `varchar(36)` は長さは守りますが、中身が UUID かどうかは見てくれません。
```

## 日付と時刻 — timestamptz を既定にする

時刻の型は 3 つあります。この違いが分からないまま表を作ると、後から直すのが非常に大変です。

| 型 | 何を持つか |
|---|---|
| `date` | 日付だけ。4 バイト |
| `timestamp`（`timestamp without time zone`） | 日付と時刻。**どこの時刻かは持たない** |
| `timestamptz`（`timestamp with time zone`） | 世界のある一瞬。8 バイト |

名前に反して、`timestamptz` はタイムゾーンを保存しません。値は常に UTC の一瞬として保存され、
**表示するときに接続のタイムゾーンへ変換されます**。
この DB の `TimeZone` は `UTC` です。Pagila の `rental_date` や `payment_date` は
すべて `timestamptz` です。接続のタイムゾーンを変えると、同じ行の見え方が変わります。

```sql
SET TIME ZONE 'Asia/Tokyo';
SELECT rental_date FROM rental WHERE rental_id = 1;
RESET TIME ZONE;
```

```
      rental_date
------------------------
 2022-05-25 06:53:30+09
```

UTC で見ると `2022-05-24 21:53:30+00` です。同じ一瞬を別の言い方で表示しているだけです。
Playground の接続は使い回されるので、`RESET TIME ZONE` を忘れると次の SQL にも効きます。

### 危ないのは「日付で絞る」とき

タイムゾーンが変わると、比較の相手も変わります。ここが事故の起きる場所です。

```sql
SELECT count(*) AS utc_no_1nichi
FROM rental
WHERE rental_date >= timestamptz '2026-07-28 00:00:00+00'
  AND rental_date <  timestamptz '2026-07-29 00:00:00+00';
```

```
 utc_no_1nichi
---------------
            20
```

同じ「7 月 28 日」を日本時間で数えると 25 件です。オフセットを `+09` に変えるだけで結果が変わります。
**「いつの 1 日か」を決めずに日付で絞ることはできません。**
日本時間の日付が必要なら、`AT TIME ZONE` で変換してから日付にします。

```sql
SELECT (rental_date AT TIME ZONE 'Asia/Tokyo')::date AS nihon_no_hi, count(*)
FROM rental
WHERE rental_date >= timestamptz '2026-07-26 00:00:00+09'
  AND rental_date <  timestamptz '2026-07-29 00:00:00+09'
GROUP BY 1 ORDER BY 1;
```

```
 nihon_no_hi | count
-------------+-------
 2026-07-26  |    21
 2026-07-27  |    30
 2026-07-28  |    25
```

`timestamptz AT TIME ZONE 'ゾーン'` は、そのゾーンの壁掛け時計の値（`timestamp`）を返します。
逆に `timestamp AT TIME ZONE 'ゾーン'` は `timestamptz` を返します。同じ書き方で向きが逆になります。

**迷ったら `timestamptz` です。** 起きた時刻を記録する列はすべてこれにしてください。
`timestamp` が正しいのは「どこの時刻でもない日時」だけです。「全店で朝 9 時に開店する」の
9 時は店ごとに違う一瞬を指すので、これは `timestamp` です。時刻が要らないものは `date` です。

```quiz
id: predict-timezone-window
type: predict
sql: |
  SELECT count(*) FROM rental
  WHERE rental_date >= timestamptz '2026-07-28 00:00:00+09'
    AND rental_date <  timestamptz '2026-07-29 00:00:00+09';
question: |
  7 月 28 日の貸出を数えます。UTC の 1 日で区切ると 20 件でした。
  区切りを日本時間（`+09`）に変えると何件になるでしょうか。
choices: ["20", "25", "29", "変わらない"]
answer: 1
explain: |
  25 件です。日本時間の 1 日は UTC より 9 時間早く始まり、9 時間早く終わります。
  保存されている値は変わっていないのに、切り取る窓がずれたぶんだけ件数が変わりました。
  「変わらない」が正しくなるのは、列が `timestamp` で時差を持っていないときだけです。
  日次の集計を出すときは、必ず「どこの 1 日か」を先に決めてください。
```

```quiz
id: timestamptz-nature
type: choice
question: |
  `timestamptz` の列に `'2026-07-28 09:00:00+09'` を入れました。何が保存されますか。
choices:
  - 世界のある一瞬。表示するときに接続のタイムゾーンへ変換される
  - 入力した文字列と `+09` というタイムゾーンの両方
  - "`09:00:00` という時刻。タイムゾーンは無視される"
answer: 0
explain: |
  保存されるのは一瞬を表す 8 バイトの値だけで、`+09` は保存されません。
  入力のオフセットは「その一瞬がどれか」を決めるために使われ、そこで役目を終えます。
  だから表示はいつも接続のタイムゾーン（この環境では UTC）になります。
  タイムゾーンそのものを覚えておきたいなら、`text` の列を別に持つしかありません。
```

## 期間を 1 つの値にする — 範囲型

時刻どうしを引くと、長さを表す `interval` 型になります。

```sql
SELECT return_date - rental_date AS nagasa FROM rental WHERE rental_id = 1;
```

```
     nagasa
----------------
 1 day 23:11:00
```

`interval` が持つのは長さだけです。「いつからいつまで」を扱いたいなら、始まりと終わりを
2 列に分けるか、**範囲型** で 1 つの値にします。`int4range`、`daterange`、`tstzrange` などがあります。

```sql
SELECT int4range(1, 5) AS han, lower(int4range(1, 5)) AS hajime,
       upper(int4range(1, 5)) AS owari, int4range(1, 5) @> 5 AS itsutsu_wo_fukumu;
```

```
  han  | hajime | owari | itsutsu_wo_fukumu
-------+--------+-------+-------------------
 [1,5) |      1 |     5 | f
```

表示の `[1,5)` に意味があります。`[` は「その値を含む」、`)` は「その値を含まない」です。
既定では **下は含み、上は含まない**。だから `5` は入っていません。
この決め方のおかげで、`[1,5)` と `[5,9)` を隙間も重なりも無く並べられます。

範囲型の主役は `&&`（重なる）です。

```sql
SELECT int4range(1, 5) && int4range(4, 9) AS kasanaru,
       int4range(1, 5) && int4range(5, 9) AS kasanaranai;
```

```
 kasanaru | kasanaranai
----------+-------------
 t        | f
```

比較演算子で同じことを書くと `a.hajime < b.owari AND b.hajime < a.owari` の 2 つが要り、
どちらかが NULL のときの扱いも自分で考えることになります。範囲型なら上端を NULL にすると
「終わりが無い」という意味になり、そのまま計算できます。

```sql
SELECT count(*) AS kashidashichu
FROM rental
WHERE tstzrange(rental_date, return_date) @> timestamptz '2026-07-01 12:00:00+00';
```

```
 kashidashichu
---------------
           314
```

`return_date` が NULL の貸出は `tstzrange(rental_date, NULL)` になり、上端が無い範囲として
「今も外に出ている」を正しく表します。この 314 行のうち 183 行がそれです。
`return_date > ...` と比較演算子で書いていたら、その 183 行は NULL との比較が不明になり、
黙って落ちて 131 行になっていました。

第 8 章で `daterange` に `EXCLUDE USING gist (span WITH &&)` を付け、重なる 2 行を
DB に拒ませました。時刻まで含む予約なら、同じ制約を `tstzrange` の列に付けます。
**期間を 2 列に分けずに 1 列で持つと、重なりの判定も重なりの禁止も 1 つの演算子で書けます。**

```quiz
id: predict-range-upper
type: predict
sql: SELECT int4range(1, 5) @> 5 AS kekka;
question: |
  `int4range(1, 5)` に `5` は含まれているでしょうか。PostgreSQL は真を `t`、偽を `f` と表示します。
choices: ["t", "f"]
answer: 1
explain: |
  `f` です。範囲型の既定は「下を含み、上を含まない」で、表示も `[1,5)` となります。
  含めたいときは `int4range(1, 5, '[]')` と第 3 引数で境界を指定します。
  この決め方のおかげで、`[1,5)` と `[5,9)` をつなげても `5` が二重に数えられません。
  予約や期間を扱うときは、この「上は含まない」に合わせて終了時刻を入れると事故が減ります。
```

## 取りうる値を型で縛る — ENUM とドメイン

「評価は G、PG、PG-13、R、NC-17 のどれか」のように、入る値が決まっている列があります。
`text` にすると `pg-13` や `PG13` が混ざります。**ENUM 型** を使うと、その 5 つ以外を入れられなくなります。

`film.rating` がそれです。型の名前は `mpaa_rating` で、次のように作られています。

```sql
SELECT enumlabel, enumsortorder FROM pg_enum e
JOIN pg_type t ON t.oid = e.enumtypid
WHERE t.typname = 'mpaa_rating' ORDER BY enumsortorder;
```

```
 enumlabel | enumsortorder
-----------+---------------
 G         |             1
 PG        |             2
 PG-13     |             3
 R         |             4
 NC-17     |             5
```

ENUM の大事な性質は、**比較がこの定義順で行われる**ことです。アルファベット順ではありません。

```sql
SELECT count(*) FROM film WHERE rating < 'PG-13';
```

```
 count
-------
   372
```

372 は `G`（178 本）と `PG`（194 本）の合計です。列が `text` だったら、`NC-17` も `PG-13` より
前に来るので 582 本になっていました。並べ替えも同じで、`ORDER BY rating` が定義順になります。

弱点もあります。値を増やすときに型そのものを変えなければなりません。

```sql
CREATE TYPE lab.shipping_state AS ENUM ('preparing', 'shipped', 'delivered');
ALTER TYPE lab.shipping_state ADD VALUE 'returned' AFTER 'delivered';
```

追加はできますが、**並びの途中に入れた値を後から消したり並べ替えたりはできません**。
すでにその値を使っている行があるかもしれないからです。
値が今後も増え続けるもの（商品カテゴリ、ステータス、通貨コードなど）は、ENUM ではなく
別の表にして外部キーでつなぐ方が長持ちします。ENUM が向くのは、曜日・月・血液型のように
世の中の都合で増えたり減ったりしない集合だけです。

同じ「値を縛る」道具に **ドメイン** もあります。`film.release_year` の型 `year` がそれです。

```sql
SELECT 1899::year;
```

```
ERROR:  value for domain year violates check constraint "year_check"
```

`year` は `integer` に `CHECK (VALUE >= 1901 AND VALUE <= 2155)` を付けた型です。
ENUM が「この一覧のどれか」を縛るのに対し、ドメインは「この条件を満たす値」を縛ります。
なお `boolean` の列も、NULL を許すと真・偽・不明の 3 通りになります。
`staff.active` のように 2 通りしか無いと決まっている列には `NOT NULL` を付けてください。

```quiz
id: predict-enum-order
type: predict
sql: SELECT count(*) FROM film WHERE rating < 'PG-13';
question: |
  `rating` は `mpaa_rating` という ENUM 型で、`G, PG, PG-13, R, NC-17` の順に定義されています。
  本数は G 178、PG 194、PG-13 223、R 195、NC-17 210 です。
  `rating < 'PG-13'` は何本に一致するでしょうか。
choices: ["178", "372", "582", "777"]
answer: 1
explain: |
  372 本、つまり G と PG の合計です。ENUM の比較は定義した順で行われます。
  582 はアルファベット順で比べたときの答えです（G, NC-17, PG が `PG-13` より前に来ます）。
  列を `text` で作っていたら、この 582 の方が返っていました。
  178 は G だけ、777 は `PG-13` 以外すべての本数です。
```

```quiz
id: enum-tradeoffs
type: multi
question: |
  ENUM 型について正しい説明をすべて選んでください。
choices:
  - 比較や並べ替えは、定義したラベルの順で行われる
  - 定義に無い値を入れようとするとエラーになる
  - ALTER TYPE ... ADD VALUE で後からラベルを足せる
  - 途中のラベルを後から削除できる
answer: [0, 1, 2]
explain: |
  4 番目だけが誤りです。ENUM のラベルは足せますが、削除も並べ替えもできません。
  すでにその値を使っている行があるかもしれないからです。
  消したくなる可能性がある分類は、最初から別の表にして外部キーでつないでください。
  1 番目が ENUM を使ういちばんの理由で、2 番目が `text` に対する利点です。
```

## 1 つの列に複数の値を入れる — 配列

`film.special_features` は `text[]` 型です。作品ごとの特典映像が 1 列に入っています。

```sql
SELECT title, special_features FROM film ORDER BY film_id LIMIT 3;
```

```
      title       |            special_features
------------------+----------------------------------------
 ACADEMY DINOSAUR | {"Deleted Scenes","Behind the Scenes"}
 ACE GOLDFINGER   | {Trailers,"Deleted Scenes"}
 ADAPTATION HOLES | {Trailers,"Deleted Scenes"}
```

配列の中を探すには `= ANY(配列)` か `@>`（含む）を使います。

```sql
SELECT count(*) AS trailers_ari FROM film WHERE 'Trailers' = ANY(special_features);
SELECT count(*) AS ryohou FROM film
WHERE special_features @> ARRAY['Trailers', 'Deleted Scenes'];
```

```
 trailers_ari
--------------
          535

 ryohou
--------
    240
```

`= ANY` は「どれか 1 つと等しい」、`@>` は「指定した要素をすべて含む」です。

配列を行に開くのが `unnest` です。集約と組み合わせると、種類ごとの集計ができます。

```sql
SELECT tokuten, count(*) AS honsu
FROM film, unnest(special_features) AS tokuten
GROUP BY tokuten ORDER BY honsu DESC;
```

```
      tokuten      | honsu
-------------------+-------
 Commentaries      |   539
 Behind the Scenes |   538
 Trailers          |   535
 Deleted Scenes    |   503
```

`FROM film, unnest(...)` は第 5 章の LATERAL と同じ動きです。1000 行の `film` が 2115 行に増えています。

### 落とし穴 — 添字は 1 から、空の配列は消える

**SQL の配列の添字は 1 始まりです。** そして範囲外の添字はエラーになりません。

```sql
SELECT (ARRAY['a','b','c'])[0] AS zero, (ARRAY['a','b','c'])[1] AS ichi;
```

```
 zero | ichi
------+------
      | a
```

`[0]` は NULL を返して黙って通ります。プログラミング言語の癖で `[0]` と書くと、
エラーも出ずに全行 NULL の列ができあがります。

もう 1 つ、`FROM film, unnest(special_features)` は **配列が NULL か空の行を黙って落とします**。
展開した結果が 0 行なら、内部結合と同じでその行ごと消えるからです。
`film` には該当する行が無いので今回は差が出ませんが、自分のデータでは件数が合わなくなります。
落としたくないときは `LEFT JOIN LATERAL unnest(special_features) AS t ON true` と書きます。

### 配列にするか、表を分けるか

- **配列でよい**: 要素そのものに意味が無く、順序と集合だけが要る。
  他の表から参照されない。`special_features` がこれです。
- **表を分ける**: 要素に付随する情報がある（追加日、担当者など）。
  要素を外部キーで参照したい。要素ごとに数を数えることが多い。

配列に入れた値は外部キーで守れません。`Trailerss` と打ち間違えた行があっても DB は何も言いません。

```quiz
id: predict-array-index-zero
type: predict
sql: SELECT (ARRAY['a','b','c'])[0] AS kekka;
question: |
  3 要素の配列の `[0]` 番目を取り出しました。何が返るでしょうか。
choices: ["a", "b", "NULL", "エラーになる"]
answer: 2
explain: |
  NULL です。SQL の配列は 1 始まりなので、`[0]` はどの要素も指しません。
  そして範囲外の添字はエラーにならず、黙って NULL を返します。
  `a` がほしいなら `[1]` と書きます。
  0 始まりの言語から来た人が、全行 NULL の列を作ってしまう典型的な場所です。
```

## 形の決まらないデータ — JSON と JSONB

「アプリから届くログの中身が版ごとに変わる」のように、列をあらかじめ決められない
データがあります。ここで使うのが JSON です。型は 2 つあり、**選ぶのは `jsonb` です**。

```sql
SELECT '{"b":1,"a":2,"a":3}'::json  AS json_gata,
       '{"b":1,"a":2,"a":3}'::jsonb AS jsonb_gata;
```

```
      json_gata      |    jsonb_gata
---------------------+------------------
 {"b":1,"a":2,"a":3} | {"a": 3, "b": 1}
```

`json` は受け取った文字列をそのまま保存します。空白も、キーの順も、重複したキーも残ります。
読むたびに解析し直すので遅く、**列そのものには索引を張れません**。
`CREATE INDEX ON t (j)` も `USING gin (j)` も `data type json has no default operator class` で止まります
（`CREATE INDEX ON t ((j ->> 'a'))` のような式索引なら張れますが、書いた式でしか効きません）。
`jsonb` は解析済みの形で保存します。キーは並べ替えられ、重複は後勝ちで 1 つになります。
そのぶん書き込みは少し重く、読み出しが速く、**列に GIN 索引を張れます**。

### 取り出す演算子

| 書き方 | 意味 | 返る型 |
|---|---|---|
| `->` | キーまたは添字で取り出す | `jsonb` |
| `->>` | 同じものを文字列で取り出す | `text` |
| `@>` | 右の JSON を含むか | `boolean` |
| `?` | そのキーを持つか | `boolean` |

```sql
SELECT '{"device": {"os": "iOS"}}'::jsonb -> 'device'         AS yajirushi,
       '{"device": {"os": "iOS"}}'::jsonb -> 'device' ->> 'os' AS os;
```

```
   yajirushi   | os
---------------+-----
 {"os": "iOS"} | iOS
```

`->` は JSON のまま返すので続けてつなげられます。値がほしい最後だけ `->>` にします。
`->>` の結果は `text` なので、数として使うなら `::numeric` が要ります。

絞り込みには `@>` を使います。入れ子でもそのまま書けます。

```sql
SELECT '{"type":"rental","device":{"os":"iOS"}}'::jsonb @> '{"device":{"os":"iOS"}}'::jsonb AS fukumu,
       '{"type":"rental"}'::jsonb ? 'device' AS kagi_ari;
```

```
 fukumu | kagi_ari
--------+----------
 t      | f
```

無いキーを `->>` で取ると、エラーではなく NULL が返ります。
`WHERE payload ->> 'os' = 'iOS'` はキーが無い行を黙って落とすので、数え漏らしの原因になります。
別扱いしたいときは `coalesce(payload ->> 'os', 'unknown')` と書いてください。

**列にできるものは列にしてください。** 全行が必ず持つ項目、検索や集計の軸になる項目、
外部キーでつなぎたい項目を JSONB に入れてはいけません。中には型も NOT NULL も外部キーも
効かないからです。よくある折衷は「決まっている項目は列、残りを `extra jsonb`」です。

```quiz
id: json-vs-jsonb
type: multi
question: |
  `jsonb` が `json` と違う点を、すべて選んでください。
choices:
  - キーの並び順や空白が保存されない
  - 保存できる中身が JSON の一部に制限される
  - 重複したキーは 1 つにまとめられる
  - 列に GIN 索引を張って検索できる
answer: [0, 2, 3]
explain: |
  2 番目だけが誤りです。`jsonb` も JSON として正しいものはすべて保存できます。
  違うのは保存の形で、`jsonb` は解析済みの構造として持ちます。
  そのため入力の見た目（空白・キーの順・重複）は失われ、代わりに検索が速くなります。
  `json` の列そのものには索引を張れないので、検索する予定があるなら `jsonb` 一択です。
```

## 文章を探す — 全文検索とあいまい検索

`WHERE description ILIKE '%drama%'` の弱点は 2 つです。語の変化形に当たらないことと、
btree 索引では絞り込めないことです。索引を効かせるには後半の `pg_trgm` が要ります。

専用の型が 2 つあります。文章を語に分解して語幹に直した `tsvector` と、
探したい語の条件を表す `tsquery` です。`film.fulltext` が `tsvector` で、
`title` と `description` から作られています。

```sql
SELECT fulltext FROM film WHERE film_id = 1;
```

```
 'academi':1 'battl':15 'canadian':20 'dinosaur':2 'drama':5 'epic':4 'feminist':8
 'mad':11 'must':14 'rocki':21 'scientist':12 'teacher':17
```

元の説明文はこれです。

```
A Epic Drama of a Feminist And a Mad Scientist who must Battle a Teacher in The Canadian Rockies
```

`a` や `of` は落ち、`Rockies` は `rocki` に、`Academy` は `academi` に直りました。
これが **語幹化 (stemming)** です。数字は語の位置。照合には `@@` を使います。

```sql
SELECT count(*) AS zenbun FROM film WHERE fulltext @@ to_tsquery('english', 'dramas');
SELECT count(*) AS ilike  FROM film WHERE description ILIKE '%dramas%';
```

```
 zenbun
--------
    106

 ilike
-------
     0
```

`dramas` でも `drama` を含む 106 本が見つかります。検索語も同じ規則で語幹に直るからです。
語の単位なので拾いすぎもありません。`ILIKE '%car%'` は `SCARFACE` や `CAROL` まで拾いますが、
`to_tsquery('english', 'cars')` が当たるのは `Car` と `Cars` だけです。

`to_tsquery` は `&`・`|`・`!` を書ける代わりに、壊れた書き方だとエラーになります。
利用者の入力をそのまま渡すなら、空白を `&` でつなぐ `plainto_tsquery` です。

```sql
SELECT count(*) FROM film WHERE fulltext @@ plainto_tsquery('english', 'a mad scientist');
```

```
 count
-------
    97
```

`title` や `description` を書き換えると、トリガーが `fulltext` も直します（第 12 章）。

### 打ち間違いに強くする — pg_trgm

語の単位で照合するので、`DINSAUR` のような打ち間違いには当たりません。
そこで使うのが `pg_trgm` 拡張です。文字列を 3 文字ずつの断片（トライグラム）に分け、
断片の重なり具合で近さを測ります。

```sql
SELECT show_trgm('cat') AS dampen,
       similarity('ACADEMY DINOSAUR', 'ACADEMI DINOSAR') AS chikasa;
```

```
         dampen          |  chikasa
-------------------------+-----------
 {"  c"," ca","at ",cat} | 0.5714286
```

`similarity` は 0 から 1 を返します。`%` は「`similarity` がしきい値（既定 0.3）以上」の短縮形です。

```sql
SELECT title, similarity(title, 'ACADEMI DINOSAR') AS chikasa
FROM film WHERE title % 'ACADEMI DINOSAR' ORDER BY chikasa DESC;
```

```
      title       |  chikasa
------------------+-----------
 ACADEMY DINOSAUR | 0.5714286
```

**文章の中身を探すなら全文検索、名前の打ち間違いを拾うなら `pg_trgm`。**
検索窓が 1 つなら、両方を `OR` でつなぐのが実務的な答えです。

```quiz
id: predict-stemming
type: predict
sql: SELECT count(*) FROM film WHERE fulltext @@ to_tsquery('english', 'dramas');
question: |
  説明文に `drama` を含む作品は 106 本あります。
  複数形の `dramas` で全文検索すると何本見つかるでしょうか。
choices: ["0", "106", "212", "エラーになる"]
answer: 1
explain: |
  106 本です。`tsvector` を作るときも `tsquery` を作るときも同じ語幹化が行われ、
  `dramas` は `drama` に直ってから照合されます。
  `0` は `description ILIKE '%dramas%'` と書いたときの答えで、これが全文検索を使う理由です。
  エラーにはなりません。`to_tsquery` がエラーになるのは `&` や `|` の書き方が壊れているときです。
```

```quiz
id: trgm-search-sql
type: sql
question: |
  利用者が検索窓に `DINSAUR` と打ち込みました。`pg_trgm` の `%` 演算子を使って、
  題名がこれに近い作品の `title` を出す SQL を書いてください。
starter: |
  SELECT title
  FROM film;
solution: SELECT title FROM film WHERE title % 'DINSAUR';
explain: |
  `SELECT title FROM film WHERE title % 'DINSAUR';` です。
  `CENTER DINOSAUR` と `ACADEMY DINOSAUR` の 2 本が返ります。
  `%` は「`similarity` がしきい値（既定 0.3）以上」という意味なので、
  近い順に並べたいなら `ORDER BY similarity(title, 'DINSAUR') DESC` を足してください。
  `LIKE '%DINSAUR%'` では 1 本も出ません。
```
