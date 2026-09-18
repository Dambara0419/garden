---
title: スキーマ設計と正規化
summary: 表をどこで分けるかを、異常・関数従属性・正規形・制約から自分で判断できるようにする
docs:
  - title: 5.5. Constraints
    url: https://www.postgresql.org/docs/18/ddl-constraints.html
  - title: 5.3. Identity Columns
    url: https://www.postgresql.org/docs/18/ddl-identity-columns.html
  - title: 5.4. Generated Columns
    url: https://www.postgresql.org/docs/18/ddl-generated-columns.html
  - title: CREATE TABLE
    url: https://www.postgresql.org/docs/18/sql-createtable.html
---

ここまでの章では、誰かが設計した表を読んで、問い合わせて、書き換えてきました。
この章では立場が変わります。**表を自分で分ける側** に回ります。

「正規化」という言葉は、覚えるものとして紹介されることが多いものです。
このコースでは逆にします。まず、分けなかった表が実際に壊れるところを見ます。
そのあとで、壊れ方に名前を付けていきます。名前を知っていると、
目の前の表を見て「ここは分けたほうがよい」と言えるようになります。それがこの章の目標です。

最後に、あえて分けない判断と、制約が付いていない表をどう扱うかを扱います。
題材の `payment` 表には、この学習環境の中でいちばん面白い落とし穴が仕掛けてあります。

## 1 枚の表に全部入れると何が起きるか

店長が Excel で付けていた貸出の控えを、そのまま 1 枚の表にしたとします。
まず作ってみてください。Playground に貼れば、そのまま残ります。

```sql
CREATE TABLE lab.rental_sheet (
    sheet_no       integer PRIMARY KEY,
    rented_on      date         NOT NULL,
    customer_name  text         NOT NULL,
    customer_email text         NOT NULL,
    customer_city  text         NOT NULL,
    film_title     text         NOT NULL,
    film_rating    text         NOT NULL,
    rental_rate    numeric(4,2) NOT NULL,
    staff_name     text         NOT NULL,
    store_city     text         NOT NULL,
    amount         numeric(5,2) NOT NULL
);

INSERT INTO lab.rental_sheet VALUES
 ( 1,'2026-02-02','MARY SMITH',      'MARY.SMITH@sakilacustomer.org',      'Sasebo',        'ACADEMY DINOSAUR',  'PG',   0.99,'Warner Hudson','Lethbridge',0.99),
 ( 2,'2026-02-03','PATRICIA JOHNSON','PATRICIA.JOHNSON@sakilacustomer.org','San Bernardino','ACADEMY DINOSAUR',  'PG',   0.99,'Lavone Reilly','Woodridge', 0.99),
 ( 3,'2026-02-05','LINDA WILLIAMS',  'LINDA.WILLIAMS@sakilacustomer.org',  'Athenai',       'ZORRO ARK',         'NC-17',4.99,'Warner Hudson','Lethbridge',4.99),
 ( 4,'2026-02-07','MARY SMITHE',     'MARY.SMITH@sakilacustomer.org',      'Sasebo',        'APOLLO TEEN',       'PG-13',2.99,'Warner Hudson','Lethbridge',3.99),
 ( 5,'2026-02-09','KARL SEAL',       'KARL.SEAL@sakilacustomer.org',       'Cape Coral',    'ALABAMA DEVIL',     'PG-13',2.99,'Lavone Reilly','Woodridge', 2.99),
 ( 6,'2026-02-11','MARY SMITH',      'MARY.SMITH@sakilacustomer.org',      'Sasebo',        'BUCKET BROTHERHOOD','PG',   4.99,'Warner Hudson','Lethbridge',4.99),
 ( 7,'2026-02-14','ELEANOR HUNT',    'ELEANOR.HUNT@sakilacustomer.org',    'Saint-Denis',   'ACADEMY DINOSAUR',  'PG',   1.49,'Lavone Reilly','Woodridge', 1.49),
 ( 8,'2026-02-15','PATRICIA JOHNSON','PATRICIA.JOHNSON@sakilacustomer.org','San Bernardino','APOLLO TEEN',       'PG-13',2.99,'Warner Hudson','Lethbridge',2.99),
 ( 9,'2026-02-17','KARL SEAL',       'KARL.SEAL@sakilacustomer.org',       'Cape Coral',    'ACADEMY DINOSAUR',  'PG',   1.49,'Warner Hudson','Lethbridge',1.49),
 (10,'2026-02-18','ELEANOR HUNT',    'ELEANOR.HUNT@sakilacustomer.org',    'Saint-Denis',   'BUCKET BROTHERHOOD','PG',   4.99,'Lavone Reilly','Woodridge', 5.99),
 (11,'2026-02-20','MARY SMITH',      'MARY.SMITH@sakilacustomer.org',      'Sasebo',        'ALABAMA DEVIL',     'PG-13',2.99,'Lavone Reilly','Woodridge', 2.99),
 (12,'2026-02-22','KARL SEAL',       'KARL.SEAL@sakilacustomer.org',       'Cape Coral',    'ZORRO ARK',         'NC-17',4.99,'Warner Hudson','Lethbridge',4.99),
 (13,'2026-02-24','PATRICIA JOHNSON','PATRICIA.JOHNSON@sakilacustomer.org','San Bernardino','ACADEMY DINOSAUR',  'PG',   0.99,'Warner Hudson','Lethbridge',0.99),
 (14,'2026-02-26','ELEANOR HUNT',    'ELEANOR.HUNT@sakilacustomer.org',    'Saint-Denis',   'APOLLO TEEN',       'PG-13',2.99,'Lavone Reilly','Woodridge', 2.99);
```

14 行しかありません。それでも、もう 3 つ壊れています。

### 更新時異常

2 月 12 日に `ACADEMY DINOSAUR` の料金を 0.99 から 1.49 に値上げしました。
この表では、料金は貸出 1 件ごとに書き写されています。
値上げを反映するには、その作品が出てくる行を全部直さなければいけません。1 行でも漏れると食い違います。

```sql
SELECT film_title, count(DISTINCT rental_rate) AS ryokin_no_shurui
FROM lab.rental_sheet
GROUP BY film_title
HAVING count(DISTINCT rental_rate) > 1;
```

```
    film_title    | ryokin_no_shurui
------------------+------------------
 ACADEMY DINOSAUR |                2
```

同じ作品に 2 つの料金が書かれています。**どちらが正しいのかは、この表からは分かりません。**
これが **更新時異常 (update anomaly)** です。1 つの事実が何か所にも書かれていると、
更新は「全部を同時に直す作業」になり、いつか失敗します。

### 挿入時異常

`GRAFFITI LOVE` という作品を新しく仕入れました。料金は 0.99 です。
この表に登録しようとすると、手が止まります。`sheet_no`、`rented_on`、`customer_name` に何を書けばよいのでしょうか。
まだ誰も借りていないからです。

**貸出が発生するまで作品を登録できない。** これが **挿入時異常 (insertion anomaly)** です。
作品という事実が、貸出という事実に人質に取られています。

### 削除時異常

`LINDA WILLIAMS` の貸出（3 番）は記録の誤りだったので消すことになりました。

```sql
DELETE FROM lab.rental_sheet WHERE sheet_no = 3;
```

この 1 行を消すと、彼女のメールアドレスと住んでいる市も一緒に消えます。
この表で彼女が出てくるのはこの行だけだからです。
**消したくなかった事実まで消える。** これが **削除時異常 (deletion anomaly)** です。

3 つとも原因は同じです。**1 つの表に、別々の事実を混ぜて入れた** こと。
「作品の料金」「顧客の連絡先」「担当者の所属店舗」「この日の貸出」は、それぞれ別の事実です。
別々に生まれ、別々に変わり、別々に消えます。だから別々の表に置きます。

```quiz
id: which-anomaly
type: choice
question: |
  上の控えで、まだ 1 度も貸し出されていない作品の料金を登録できません。
  この困りごとの名前はどれですか。
choices: ["更新時異常", "挿入時異常", "削除時異常", "参照整合性違反"]
answer: 1
explain: |
  挿入時異常です。「別の事実が起きるまで、この事実を書けない」という形が挿入時異常です。
  更新時異常は、同じ事実が何行にも書き写されていて直し漏れが起きるもの。
  削除時異常は、1 行消すと消したくなかった事実まで消えるもの。
  参照整合性違反は外部キーが止めるもので、この表にはまだ外部キーがありません。
```

```quiz
id: predict-redundancy-scale
type: predict
sql: SELECT count(*) FROM rental r JOIN inventory i ON i.inventory_id = r.inventory_id WHERE i.film_id = 1;
question: |
  この控えの作り方を、題材の Pagila 全体に広げたとします。
  `ACADEMY DINOSAUR`（`film_id` が 1 の作品）の料金は、何行に書き写されることになるでしょうか。
choices: ["1", "81", "1000", "4581"]
answer: 1
explain: |
  81 行です。この作品は 81 回貸し出されているので、料金を貸出ごとに書き写すと 81 か所に増えます。
  値上げのたびに 81 行を直すことになり、1 行でも漏れれば食い違います。
  1 は分けて持ったときの行数です。1000 は作品の数、4581 は在庫の DVD の枚数で、どちらもこの作品 1 本の話ではありません。
```

## 関数従属性 — どこで切るかの根拠

「別々の事実だから分ける」と書きました。では「別々かどうか」はどう判断するのでしょうか。
その判断に名前を付けたものが **関数従属性 (functional dependency)** です。

定義は 1 行です。**ある列（の組）の値が決まると、別の列の値も 1 つに決まる。**
このとき「左が右を決めている」と言います。上の控えには、次の従属があるはずです。

| 決めるほう | 決まるほう | 業務上の理由 |
|---|---|---|
| `customer_email` | `customer_name`, `customer_city` | メールアドレスは顧客 1 人に 1 つ |
| `film_title` | `film_rating`, `rental_rate` | 作品が決まれば区分と料金が決まる |
| `staff_name` | `store_city` | 担当者は 1 つの店舗に所属する |
| `sheet_no` | すべての列 | 主キーだから |

ここで大事なことが 2 つあります。

**1 つめ。関数従属性はデータから決まるものではありません。業務の決まりごとです。**
「メールアドレスは顧客 1 人に 1 つ」と決めたのは店であって、データベースではありません。
データはその決まりが守られているかを確かめるのに使えますが、決まりそのものを教えてはくれません。

**2 つめ。向きがあります。** `film_title` が `rental_rate` を決めますが、逆は成り立ちません。
料金が 2.99 の作品は何本もあるからです。

違反は数えれば見つかります。「左が同じなのに右が 2 種類ある」組を探します。

```sql
SELECT customer_email, count(DISTINCT customer_name) AS namae_no_shurui
FROM lab.rental_sheet
GROUP BY customer_email
HAVING count(DISTINCT customer_name) > 1;
```

```
        customer_email         | namae_no_shurui
-------------------------------+-----------------
 MARY.SMITH@sakilacustomer.org |               2
```

同じメールアドレスに `MARY SMITH` と `MARY SMITHE` の 2 つの名前が書かれています。
4 番の行が打ち間違いです。名前を 1 か所にしか書いていなければ、この間違いは起きようがありませんでした。

落とし穴を 1 つ。**違反が 0 件でも、従属が成り立つ証明にはなりません。**
第 1 章で見た「今たまたま重複が無い」と同じ話です。成り立たせたいなら、数えるのではなく制約で宣言します。

切る場所の判断は、これで 1 行になります。
**決めるほうの列が候補キーでない従属を見つけたら、そこが切り口です。**
`customer_email` は `rental_sheet` の候補キーではありません（同じ人が何度も借りるので重複します）。
それなのに `customer_name` を決めています。だから顧客の表を切り出します。

```quiz
id: fd-direction
type: choice
question: |
  上の控えについて、関数従属性として成り立つものはどれですか。
choices:
  - film_title が rental_rate を決める
  - rental_rate が film_title を決める
  - customer_city が customer_email を決める
  - amount が rental_rate を決める
answer: 0
explain: |
  作品が決まれば料金が決まります。逆は成り立ちません。2.99 の作品は `APOLLO TEEN` も `ALABAMA DEVIL` もあるからです。
  市も同じで、`Sasebo` に住む顧客が 2 人いればメールアドレスは決まりません。
  `amount` は延滞料が乗ることがあり（10 番の行が 5.99 です）、料金と 1 対 1 ではありません。
```

```quiz
id: sql-fd-check
type: sql
question: |
  「市の名前が決まれば国も決まる」は成り立ちそうに見えます。題材の `city` 表で確かめてください。
  市の名前ごとにまとめ、その名前に何種類の `country_id` が結び付いているかを数えて、
  2 種類以上あるものだけを残す SQL を書いてください。出す列は市の名前と種類数の 2 列です。
starter: |
  SELECT
  FROM city
  GROUP BY city;
solution: SELECT city, count(DISTINCT country_id) FROM city GROUP BY city HAVING count(DISTINCT country_id) > 1;
explain: |
  `SELECT city, count(DISTINCT country_id) FROM city GROUP BY city HAVING count(DISTINCT country_id) > 1;` です。
  返るのは `London` の 1 行でした。`city_id` の 312 番が United Kingdom、313 番が Canada の London です。
  市の名前は国を決めません。住所の表が市の名前ではなく `city_id` を持っているのは、このためです。
  「決まりそうに見える」従属を、確かめずに設計の前提にすると、こういう場所で崩れます。
```

## 第 1 正規形から BCNF まで — 何を禁止しているか

正規形は、ここまでの「混ぜてはいけない」を段階的に厳しくしたものです。
暗記は要りません。**何を禁止しているかを 1 行で言えれば十分です。**

| 正規形 | 禁止していること |
|---|---|
| 第 1 正規形 (1NF) | 1 つのマスに複数の値を詰めること |
| 第 2 正規形 (2NF) | 候補キーの一部だけで決まる列を、同じ表に置くこと |
| 第 3 正規形 (3NF) | キーでない列が、別のキーでない列を決めること |
| ボイス・コッド正規形 (BCNF) | 候補キーでない列が、何かを決めること |

上から順に厳しくなります。BCNF を満たす表は 3NF も 2NF も 1NF も満たしています。

### 1NF — 1 つのマスに 1 つの値

`lab.rental_sheet` はどのマスにも値が 1 つなので 1NF を満たしています。
PostgreSQL は配列型があるので、マスに複数の値を入れることもできます。

```sql
SELECT title, special_features FROM film WHERE film_id = 1;
```

```
      title       |            special_features
------------------+----------------------------------------
 ACADEMY DINOSAUR | {"Deleted Scenes","Behind the Scenes"}
```

`film.special_features` は `text[]` 型で、1 つのマスに 2 つの値が入っています。
古典的な教科書の定義では、これを 1NF 違反と呼びます。
現在は「配列という 1 つの値が入っているだけだ」と見る立場もあり、議論の分かれるところです。
呼び名で悩まず、この 1 行で判断してください。
**その値を条件にして探したり、1 つずつ数えたりするなら、別の表にします。**

### 2NF — 候補キーが複数列のときだけ問題になる

2NF が禁じるのは「候補キーの **一部** だけで決まる列」です。
見るのは主キーではなく **候補キー** で、この違いが実務で効きます。
**主キーが 1 列でも、別に複合の候補キーがあれば 2NF 違反は起きます。**

`lab.rental_sheet` がまさにそれです。主キーは `sheet_no` の 1 列ですが、
「同じ人が同じ日に同じ作品を 2 回は借りない」と決めているなら
`(rented_on, customer_email, film_title)` も候補キーです。この組から見ると
`film_rating` は `film_title` だけで決まります。キーの一部だけで決まる列が、同じ表にいます。

### 3NF — 推移的従属

`lab.rental_sheet` でいちばん分かりやすい違反はここです。

```
sheet_no  →  staff_name  →  store_city
```

`sheet_no` は主キーなので `store_city` を決めますが、それは `staff_name` 経由です。
`staff_name` はキーではありません。**キーでない列が、別のキーでない列を決めている。**
これを **推移的従属 (transitive dependency)** と呼び、3NF が禁止しています。
困るのは担当者の異動です。その人が出てくる行を全部直すことになります。

### BCNF — 3NF の取りこぼしをふさぐ

BCNF は **候補キーでないものが何かを決めているなら、すべて違反** とします。
3NF を満たすのに BCNF を満たさない表は、候補キーが重なり合っているときだけ現れます。
**まず 3NF を目指してください。** 多くの設計は、3NF にした時点で BCNF も満たしています。

### 分けた結果

控えを 3NF まで分けると、こうなります。

```sql
CREATE TABLE lab.sheet_customer (
    email text PRIMARY KEY,
    name  text NOT NULL,
    city  text NOT NULL
);

CREATE TABLE lab.sheet_film (
    title       text         PRIMARY KEY,
    rating      text         NOT NULL,
    rental_rate numeric(4,2) NOT NULL
);

CREATE TABLE lab.sheet_staff (
    staff_name text PRIMARY KEY,
    store_city text NOT NULL
);

CREATE TABLE lab.sheet_rental (
    sheet_no       integer      PRIMARY KEY,
    rented_on      date         NOT NULL,
    customer_email text         NOT NULL REFERENCES lab.sheet_customer (email),
    film_title     text         NOT NULL REFERENCES lab.sheet_film (title),
    staff_name     text         NOT NULL REFERENCES lab.sheet_staff (staff_name),
    amount         numeric(5,2) NOT NULL
);
```

料金は 1 行にしかないので値上げは 1 回の `UPDATE` で済みます。
貸出が無くても作品を登録でき、貸出を消しても顧客は残ります。3 つの異常が全部消えました。

主キーにメールアドレスや氏名を選んでいるのが気になった人は、その勘が正しいです。
**ここは暫定です。** 題材の `staff` 表には `Armand Orn` という同姓同名が 2 人（`staff_id` は 370 と 1437）いるので、
氏名を主キーにすると片方を登録できません。主キーの選び方は第 5 節で扱います。

```quiz
id: multi-which-normal-forms
type: multi
question: |
  `lab.rental_sheet`（主キーは `sheet_no`）と正規形について、正しい説明をすべて選んでください。
choices:
  - 1 つのマスに値が 1 つしか入っていないので 1NF は満たしている
  - staff_name が store_city を決めているので 3NF を満たしていない
  - 候補キーがすべて 1 列の表なら 2NF 違反は起きえない
  - 同じ料金の作品が複数あるので 1NF を満たしていない
answer: [0, 1, 2]
explain: |
  最初の 3 つが正しい説明です。2NF が禁じるのは「候補キーの一部だけで決まる列」なので、
  候補キーがどれも 1 列なら「一部」が存在せず、違反のしようがありません。
  ここで見るのは主キーではなく候補キーです。`lab.rental_sheet` は主キーこそ 1 列ですが、
  `(rented_on, customer_email, film_title)` という複合の候補キーもあるので 2NF 違反は現に起きています。
  最後は違います。1NF が見るのは 1 つのマスに入っている値の数だけです。
```

```quiz
id: bcnf-forbids
type: choice
question: |
  BCNF が禁止していることを 1 行で言うと、どれになりますか。
choices:
  - 候補キーでない列が、何かを決めていること
  - 1 つのマスに複数の値が入っていること
  - 表に候補キーが 2 つ以上あること
  - 外部キーの参照先が存在しないこと
answer: 0
explain: |
  BCNF は「決めるほうは必ず候補キーであること」を求めます。裏返すと、選んだ文になります。
  1 つめの選択肢と紛らわしいのが 1NF で、そちらはマスの中身の数の話です。
  候補キーが 2 つ以上あること自体は問題ありません。それが重なり合っているときに、
  3NF は通るのに BCNF は通らない、という形が現れます。
  参照先の存在は外部キー制約の担当で、正規形とは別の話です。
```

## 多対多は中間表で表す

分けかたには、正規形の話だけでは出てこない典型がもう 1 つあります。**多対多** です。

1 本の作品には何人もの俳優が出ます。1 人の俳優は何本もの作品に出ます。
これをどう表にするか、素直な案は 2 つとも失敗します。

- `film` に `actor1`, `actor2`, `actor3` … と列を並べる。何列用意すればよいか決まりません。
  「3 人目の俳優」を探すのに 3 列目を見る、という問い合わせも書けたものではありません。
- `actor` に `film_id` を 1 つ持たせる。1 人が 1 本にしか出られなくなります。

答えは、**対応そのものを表にする** ことです。Pagila の `film_actor` がそれです。

```sql
SELECT conname, contype, pg_get_constraintdef(oid) AS teigi
FROM pg_constraint
WHERE conrelid = 'film_actor'::regclass AND contype IN ('p','f')
ORDER BY contype, conname;
```

```
         conname          | contype |                                 teigi
--------------------------+---------+----------------------------------------------------------------------
 film_actor_actor_id_fkey | f       | FOREIGN KEY (actor_id) REFERENCES actor(actor_id) ON UPDATE CASCADE ON DELETE RESTRICT
 film_actor_film_id_fkey  | f       | FOREIGN KEY (film_id) REFERENCES film(film_id) ON UPDATE CASCADE ON DELETE RESTRICT
 film_actor_pkey          | p       | PRIMARY KEY (actor_id, film_id)
```

中間表の形は毎回同じです。**両側への外部キーを持ち、その 2 列の組を主キーにする。**
組が主キーなので「同じ俳優を同じ作品に 2 回登録する」ことができません。
これは中間表を作るときにいちばん忘れられる制約です。

この形なら人数に上限がありません。実際に数えてみます。

```sql
SELECT count(*) AS taio_gyo, count(DISTINCT film_id) AS sakuhin, count(DISTINCT actor_id) AS haiyu
FROM film_actor;

SELECT max(ninzu) AS saidai, min(ninzu) AS saisho, round(avg(ninzu), 2) AS heikin
FROM (SELECT count(*) AS ninzu FROM film_actor GROUP BY film_id) s;
```

```
 taio_gyo | sakuhin | haiyu
----------+---------+-------
     5462 |     997 |   200

 saidai | saisho | heikin
--------+--------+--------
     15 |      1 |   5.48
```

1 本あたり平均 5.48 人、最大 15 人です。
そして作品は 1000 本あるのに `film_actor` に出てくるのは 997 本です。
俳優が 1 人も登録されていない作品が 3 本あります。中間表は「0 人」も自然に表せます。

### ER 図で見る

表のつながりを絵にしたものを **ER 図 (entity-relationship diagram)** と呼びます。
この学習アプリは mermaid の記法で描いた図をそのまま表示します。

まだ表に落とす前の、業務の理解だけを描いた図はこうなります。

```mermaid
erDiagram
    film }o--o{ actor : "出演する"
```

両端が「0 個以上」なので、これがそのまま多対多です。**概念の図では多対多を 1 本の線で描けます。**

ところが表に落とすと、この 1 本の線を保つ列の置き方がありません。中間表を挟んだ 2 本の線になります。

```mermaid
erDiagram
    film      ||--o{ film_actor : "出演する"
    actor     ||--o{ film_actor : "出演する"
    film      ||--o{ inventory  : "在庫になる"
    language  ||--o{ film       : "使われる"

    film {
        int  film_id PK
        text title
        int  language_id FK
    }
    actor {
        int  actor_id PK
        text first_name
        text last_name
    }
    film_actor {
        int actor_id PK, FK
        int film_id  PK, FK
    }
    inventory {
        int inventory_id PK
        int film_id FK
        int store_id FK
    }
    language {
        int  language_id PK
        text name
    }
```

線の両端の記号が対応の数を表します。`||` は「ちょうど 1」、`o{` は「0 個以上」です。
`film ||--o{ film_actor` は「1 本の作品に対して `film_actor` の行が 0 行以上ある」と読みます。
この図に `film` と `actor` を直接つなぐ線が無いことを確かめてください。
**表に落とした図では、中間表を通らない直接の線は引けません。** 多対多を設計に落とすとは、この置き換えのことです。

```quiz
id: predict-films-without-actor
type: predict
sql: SELECT count(*) FROM film f WHERE NOT EXISTS (SELECT 1 FROM film_actor fa WHERE fa.film_id = f.film_id);
question: |
  作品は 1000 本、`film_actor` に出てくる作品は 997 本でした。
  俳優が 1 人も登録されていない作品は何本でしょうか。
choices: ["0", "3", "997", "1000"]
answer: 1
explain: |
  3 本です。1000 から 997 を引いた数がそのまま答えになります。
  もし `film` に `actor1` 列を持たせる設計にしていたら、この 3 本は `actor1` が NULL の行になり、
  「まだ入力していない」のか「本当に出演者がいない」のかを区別できませんでした。
  中間表なら、行が無いことがそのまま「0 人」を意味します。
```

```quiz
id: junction-pk
type: choice
question: |
  `lab` に作品と俳優の対応を入れる中間表を作ります。主キーをどう決めるのが適切ですか。
choices:
  - (film_id, actor_id) の 2 列の組を主キーにする
  - film_id だけを主キーにする
  - 意味のない連番の列を 1 つ足し、それだけを主キーにする
  - 主キーは付けず、2 本の外部キーだけを付ける
answer: 0
explain: |
  2 列の組です。これで「同じ組み合わせを 2 回登録する」ことが防げます。
  `film_id` だけでは 1 本の作品に 1 人しか登録できません。
  連番だけを主キーにすると行は一意になりますが、同じ組み合わせが何行でも入ってしまいます。
  主キーを付けないと、まったく同じ行が 2 つできて片方だけを消せなくなります。
```

## 主キーの選び方 — 自然キーと代理キー

主キーには 2 つの選び方があります。

- **自然キー (natural key)** … 業務上すでにある値を使う。メールアドレス、ISBN、社員番号。
- **代理キー (surrogate key)** … 意味を持たない番号を振る。`customer_id` や `film_id` がこれです。

自然キーの利点は、余分な列が要らないことと、外部キーを見ただけで意味が分かることです。
欠点は 2 つあり、どちらも実務では重くのしかかります。**変わること** と **重複すること** です。

重複の実例が題材データにあります。俳優の名前です。

```sql
SELECT first_name, last_name, count(*) AS ninzu
FROM actor
GROUP BY first_name, last_name
HAVING count(*) > 1;
```

```
 first_name | last_name | ninzu
------------+-----------+-------
 SUSAN      | DAVIS     |     2
```

`SUSAN DAVIS` が 2 人います。`actor_id` は 101 番と 110 番です。別人です。

```sql
SELECT actor_id, count(*) AS shutsuen
FROM film_actor
WHERE actor_id IN (101, 110)
GROUP BY actor_id
ORDER BY actor_id;
```

```
 actor_id | shutsuen
----------+----------
      101 |       33
      110 |       21
```

33 本と 21 本です。もし名前を主キーにしていたら、この 2 人は登録の時点で衝突していました。
名前で集計すれば、54 本に出た 1 人の大スターがいることになります。
第 3 節で `lab.sheet_staff` の主キーを `staff_name` にしたのが暫定だったのは、この理由です。

### IDENTITY と SERIAL

代理キーの番号は PostgreSQL に振らせます。書き方が 2 つあります。

```sql
-- 古い書き方
CREATE TABLE lab.old_style (id serial PRIMARY KEY, name text NOT NULL);

-- 標準 SQL の書き方。PostgreSQL では新しく作る表はこちらを使う
CREATE TABLE lab.new_style (id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY, name text NOT NULL);
```

`serial` は型ではありません。「整数の列を作り、シーケンスを作り、既定値に `nextval` を入れる」という
3 つの手続きの略記です。`GENERATED ALWAYS AS IDENTITY` は標準 SQL にある本物の指定で、
列とシーケンスの結び付きが強くなります。**新しく設計するなら IDENTITY を選びます。**
題材の Pagila は `serial` 由来の書き方ですが、古い設計をそのまま保っているだけで、真似する理由はありません。

`ALWAYS` にすると、値を自分で入れることを PostgreSQL が拒みます。

```sql
CREATE TABLE lab.member (
    member_id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    card_no   text NOT NULL UNIQUE,
    name      text NOT NULL
);

INSERT INTO lab.member (card_no, name) VALUES ('A-001', 'MARY SMITH');
INSERT INTO lab.member (member_id, card_no, name) VALUES (99, 'A-002', 'KARL SEAL');
```

```
ERROR:  cannot insert a non-DEFAULT value into column "member_id"
DETAIL:  Column "member_id" is an identity column defined as GENERATED ALWAYS.
HINT:  Use OVERRIDING SYSTEM VALUE to override.
```

どうしても入れたいときは `OVERRIDING SYSTEM VALUE` を書きます。移行作業でしか使わない指定です。

最後に、いちばん誤解されやすい点を書いておきます。
**代理キーを付けても重複は防げません。** 上の `lab.member` で `card_no` に `UNIQUE` を付けたのは、
そのためです。これを忘れると、同じ会員証番号の会員が 2 人できます。
行としては別物なので、主キーは何も言いません。
**代理キーは行を指すための道具であって、業務上の一意性は自然キー側に別途宣言します。**

```quiz
id: predict-actor-name-count
type: predict
sql: SELECT count(*) FROM (SELECT DISTINCT first_name, last_name FROM actor) s;
question: |
  `actor` 表には 200 行あります。姓と名の組を重複を除いて数えると、いくつになるでしょうか。
choices: ["198", "199", "200", "5462"]
answer: 1
explain: |
  199 です。`SUSAN DAVIS` が 2 人いるので、名前で数えると 1 人分が消えます。
  名前を主キーにする設計では、この 2 人目をそもそも登録できません。
  200 だと思った人は、実務で「氏名は重複しない」と仮定するのがいかに危ういかを覚えておいてください。
  5462 は `film_actor` の行数で、俳優の数ではありません。
```

```quiz
id: surrogate-does-not-dedupe
type: choice
question: |
  `lab.member` を `member_id` の IDENTITY だけを主キーにして作り、`card_no` には何も付けませんでした。
  同じ `card_no` の行を 2 つ入れるとどうなりますか。
choices:
  - 2 行とも入る。主キーの値が違うので重複とみなされない
  - 2 行目でエラーになる。主キーが重複を防ぐ
  - 2 行目が 1 行目を上書きする
answer: 0
explain: |
  2 行とも入ります。主キーが見ているのは `member_id` だけで、`card_no` は見ていないからです。
  代理キーは行を指すための番号であって、業務上の一意性とは無関係です。
  `card_no` の重複を止めたいなら `UNIQUE` を明示的に付けます。
  上書きは `ON CONFLICT` を書いたときの動きで、何もしなければ起きません。
```

## 制約で設計を守る

「どう分けるか」を決めただけでは守られません。
**宣言して初めて、データベースが守ります。** 使える制約は 6 つです。

| 制約 | 禁じること |
|---|---|
| `NOT NULL` | その列を空にすること |
| `UNIQUE` | 同じ値が 2 行に現れること |
| `PRIMARY KEY` | `NOT NULL` と `UNIQUE` の両方。行を 1 つに決める |
| `CHECK` | その行の値そのものがおかしいこと |
| `FOREIGN KEY` | 参照先に無い値を書くこと、参照されている行を消すこと |
| `EXCLUDE` | 2 つの行のあいだで、ある関係が成り立ってしまうこと |

他の 5 つはこれまでの章で見てきました。`EXCLUDE` だけが初めて出てきます。
「同じ部屋の予約期間が重なってはいけない」のような、**行と行の関係** を禁じる制約です。

```sql
CREATE TABLE lab.booking (
    id   integer  GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    span daterange NOT NULL,
    EXCLUDE USING gist (span WITH &&)
);

INSERT INTO lab.booking (span) VALUES (daterange('2026-03-01','2026-03-05'));
INSERT INTO lab.booking (span) VALUES (daterange('2026-03-04','2026-03-08'));
```

```
ERROR:  conflicting key value violates exclusion constraint "booking_span_excl"
DETAIL:  Key (span)=([2026-03-04,2026-03-08)) conflicts with existing key (span)=([2026-03-01,2026-03-05)).
```

`daterange` は日付の範囲を 1 つの値として持つ型で、`daterange('2026-03-01','2026-03-05')` は
3 月 1 日から 5 日の手前までを表します。`&&` は「重なる」という演算子です。
`UNIQUE` が `=` で衝突を見るのに対し、`EXCLUDE` は演算子を自分で選べます。

ただし `UNIQUE` を `EXCLUDE USING btree (col WITH =)` に置き換えてはいけません。
**排他制約は外部キーの参照先にできず**、その列を参照していた外部キーが作れなくなります。
部屋ごとに分けるなら `EXCLUDE USING gist (room WITH =, span WITH &&)` ですが、
テキスト列を GiST 索引に入れるには `btree_gist` 拡張が要ります
（この環境では `CREATE EXTENSION btree_gist;` で入り、入れたままになります）。

```quiz
id: multi-which-constraint-stops
type: multi
question: |
  `lab.member` を次の 4 列で作りました。

  | 列 | 定義 |
  |---|---|
  | `member_id` | `integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY` |
  | `card_no` | `text NOT NULL UNIQUE` |
  | `name` | `text NOT NULL` |
  | `age` | `integer CHECK (age >= 0)` |

  すでに `('A-001', 'MARY SMITH', 30)` が入っています。
  次の `INSERT` のうち、エラーで止まるものをすべて選んでください。
choices:
  - (card_no, name, age) に ('A-001', 'KARL SEAL', 40)
  - (card_no, name, age) に ('A-002', 'KARL SEAL', -1)
  - (card_no, name) に ('A-003', 'LINDA WILLIAMS')
  - (member_id, card_no, name) に (2, 'A-004', 'ELEANOR HUNT')
answer: [0, 1, 3]
explain: |
  1 番目は `card_no` の `UNIQUE` 違反、2 番目は `CHECK (age >= 0)` 違反、
  4 番目は `GENERATED ALWAYS` の列に値を入れようとしたことによるエラーです。
  3 番目だけが通ります。`age` を省いても `NULL` が入るだけで、この列には `NOT NULL` が付いていません。
  そして `CHECK` は `NULL` を違反とみなしません。`NULL >= 0` の結果は真でも偽でもなく不明で、
  `CHECK` が拒むのは結果が偽になったときだけだからです。
```

```quiz
id: exclude-vs-unique
type: choice
question: |
  ある列に `UNIQUE` が付いています。これを `EXCLUDE USING btree (col WITH =)` に書き換えると、
  何が起きますか。
choices:
  - その列を参照している外部キーが作れなくなる
  - 重複が止まらなくなる
  - NULL が入れられなくなる
  - 何も変わらない。まったく同じ意味になる
answer: 0
explain: |
  重複を止める働きは同じですが、**排他制約は外部キーの参照先にできません。**
  参照しようとすると `there is no unique constraint matching given keys` で断られます。
  外部キーが要る列には `UNIQUE` か `PRIMARY KEY` を使ってください。
  NULL の扱いも変わりません。`EXCLUDE` は「同じもの」ではなく「もっと広い道具」です。
```

## ON DELETE と ON UPDATE — 参照先が消えたらどうするか

外部キーには「参照先の行が消えたら／変わったらどうするか」を書けます。選択肢は 5 つです。

| 指定 | 動き | 選ぶ場面 |
|---|---|---|
| `NO ACTION` | 参照されていたら断る。既定値 | 迷ったらこれ |
| `RESTRICT` | 参照されていたら断る | 検査を絶対に遅らせたくないとき |
| `CASCADE` | 親を消したら子も消す | 子が親の一部で、親なしでは意味を持たないとき |
| `SET NULL` | 参照をほどいて NULL にする | 子が親なしでも意味を持つとき |
| `SET DEFAULT` | 参照先をその列の既定値に付け替える | 「未分類」のような受け皿の行があるとき |

`SET DEFAULT` には落とし穴があります。**既定値が指す行が実在しないと、その場で外部キー違反になります。**
受け皿の行（`id = 0` の「未分類」など）を先に作っておいてください。

`NO ACTION` と `RESTRICT` は、断るという結果は同じです。違うのは検査のタイミングです。
`NO ACTION` は `DEFERRABLE INITIALLY DEFERRED` を付けると、**トランザクションの最後** まで遅らせられます。
文の境界を越えるので、親を先に消してから子を消す順で書けます。
`RESTRICT` は `DEFERRABLE` を付けても必ずその場で断ります。

**`CASCADE` は慎重に選びます。** 「顧客を消したら貸出履歴も消える」は、たいてい望んだ動きではありません。
売上の集計が静かに変わります。題材の設定を見てみます。

```sql
SELECT conrelid::regclass AS hyo, conname, confdeltype
FROM pg_constraint
WHERE contype = 'f' AND connamespace = 'public'::regnamespace
  AND confdeltype <> 'r'
  AND conrelid NOT IN (SELECT inhrelid FROM pg_inherits WHERE inhparent = 'payment'::regclass)
ORDER BY hyo;
```

```
       hyo       |           conname           | confdeltype
-----------------+-----------------------------+-------------
 film_embedding  | film_embedding_film_id_fkey | c
 staff           | staff_store_id_fkey         | a
```

`confdeltype` の 1 文字は、`r` が `RESTRICT`、`c` が `CASCADE`、`a` が `NO ACTION`、
`n` が `SET NULL`、`d` が `SET DEFAULT` です。
`public` の外部キーは（`payment` の子表を除いて）19 本、うち 17 本が `RESTRICT` でした。
`CASCADE` は `film_embedding` の 1 本だけです。作品説明のベクトルは作品の付属物で、
作品が消えたら残っていても意味がありません。これが `CASCADE` の典型です。

PostgreSQL 18 では `NOT NULL` も `pg_constraint` に行を持つ（`contype` が `n`）ので、
制約を数えるときは必ず `contype` で絞ってください。

```quiz
id: predict-restrict-count
type: predict
sql: |
  SELECT count(*) FROM pg_constraint
  WHERE contype = 'f' AND connamespace = 'public'::regnamespace
    AND confdeltype = 'r'
    AND conrelid NOT IN (SELECT inhrelid FROM pg_inherits WHERE inhparent = 'payment'::regclass);
question: |
  `public` スキーマの外部キーは（`payment` の子表を除いて）19 本ありました。
  そのうち `ON DELETE RESTRICT` が指定されているものは何本でしょうか。
choices: ["0", "1", "17", "19"]
answer: 2
explain: |
  17 本です。残りの 2 本は `film_embedding` の `CASCADE` と `staff` の `NO ACTION` でした。
  19 と答えたくなりますが、`confdeltype` が全部同じということはありません。
  設計を引き継いだら、本数ではなく「どれがどれか」を 1 本ずつ見てください。
  `CASCADE` が 1 本混ざっているだけで、`DELETE` 1 文の影響範囲が変わります。
```

```quiz
id: on-delete-choice
type: choice
question: |
  貸出を入れる表から顧客の表へ外部キーを張ります。
  顧客が退会して `customer` の行を消したとき、過去の貸出記録は残ってほしいのですが、
  誰の貸出だったかが分からなくなるのも困ります。この場合に最初に検討すべき指定はどれですか。
choices:
  - ON DELETE RESTRICT（または NO ACTION）にして、顧客の行を消せなくする
  - ON DELETE CASCADE にして、貸出記録も一緒に消す
  - ON DELETE SET NULL にして、顧客の参照だけ外す
  - ON DELETE SET DEFAULT にして、「退会済み」の顧客に付け替える
answer: 0
explain: |
  記録を残したいなら、まず消せないようにするのが素直です。
  退会は「行を消す」ではなく「退会した印を付ける」で表すほうが、たいていの業務に合います。
  `CASCADE` は貸出記録ごと消えるので、売上の集計が静かに変わります。
  `SET NULL` は記録こそ残りますが、誰の貸出か分からなくなるという困りごとがそのまま残ります。
  `SET DEFAULT` も同じで、全員が 1 人の「退会済み」に潰れてしまい、区別が付きません。
```

## あえて分けない — 非正規化と生成列

ここまで「分ける」「宣言する」と書いてきました。ここからは、その逆を選ぶ話をします。

正規化した設計をあえて崩すことを **非正規化 (denormalization)** と呼びます。
正当化できるのは、次のどちらかがはっきりしているときだけです。

- 読み取りが書き込みより圧倒的に多い
- 毎回の集計が重く、その重さが実際に問題になっている

そして、崩した瞬間に引き受けるものがあります。**整合性を自分で守る責任** です。
データベースはもう守ってくれません。「作品ごとの出演者数」を `film` に列として持てば、
`film_actor` を書き換えるすべての経路がその列を直さなければいけません。1 つでも忘れれば食い違います。

PostgreSQL には、その責任をデータベースに戻す道具があります。**生成列 (generated column)** です。
式から自動で決まる列で、自分で書き込むことができません。題材にも 1 つあります。

```sql
SELECT attname, attgenerated, pg_get_expr(d.adbin, d.adrelid) AS shiki
FROM pg_attribute a
JOIN pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum
WHERE a.attrelid = 'film'::regclass AND a.attname = 'length_hours';
```

```
   attname    | attgenerated |                shiki
--------------+--------------+--------------------------------------
 length_hours | v            | round(((length)::numeric / 60.0), 2)
```

`attgenerated` が `v` は **仮想生成列** です。値は保存されず、読むたびに計算されます。
PostgreSQL 18 で追加された形で、`GENERATED ALWAYS AS (式)` と書いたときの既定がこれになります。
末尾に `STORED` を付けると保存され、読み出しが速くなるかわりに場所を使います。
どちらもズレようがありません。元の列を書き換えれば、生成列は必ず追随します。

```sql
INSERT INTO film (title, language_id, length_hours) VALUES ('X', 1, 1.00);
```

```
ERROR:  cannot insert a non-DEFAULT value into column "length_hours"
DETAIL:  Column "length_hours" is a generated column.
```

エラーで止まるので、この文は題材データに 1 行も書き込みません。そのまま実行して構いません。

生成列で書けない計算（別の表を数える、など）は、トリガーで同じことができます。
題材の `film.fulltext` がその例で、更新のたびにトリガーが作り直しています。トリガーは第 12 章で扱います。
どの道具も使えず、アプリケーション側で二重に書くことを選ぶなら、
**ズレを検出する問い合わせを、非正規化と同時に書いてください。** あとから書かれたためしがありません。

```quiz
id: denormalize-tradeoff
type: choice
question: |
  集計が重いので、`film` 表に「出演者数」の列を足して保存することにしました。
  この判断で新しく引き受けることになるのはどれですか。
choices:
  - film_actor を書き換えるすべての経路で、その列も直す責任
  - film 表に主キーを付け直す作業
  - film と actor のあいだに外部キーを張る責任
  - 出演者数が 0 の作品を表から消す作業
answer: 0
explain: |
  導出した値を保存すると、元のデータが変わるたびに自分で追いかける責任が生まれます。
  1 か所でも忘れれば、表の中に矛盾した 2 つの事実が同居します。
  生成列やトリガーを使えば、その責任をデータベースに戻せます。
  他の選択肢は、この判断とは関係がありません。主キーも外部キーもそのままですし、
  出演者が 0 人の作品を消す理由もありません（実際に 3 本あります）。
```

```quiz
id: predict-generated-column
type: predict
sql: SELECT length_hours FROM film WHERE film_id = 1;
question: |
  `film.length_hours` は `round(length::numeric / 60.0, 2)` の仮想生成列です。
  `film_id` が 1 の作品は `length` が 86 です。`length_hours` には何が入っているでしょうか。
choices: ["1.43", "86.00", "NULL", "0.00"]
answer: 0
explain: |
  1.43 です。86 を 60 で割って小数第 2 位に丸めた値が、読むたびに計算されて返ります。
  仮想生成列は値を保存しないので、`length` を書き換えれば次に読んだ瞬間から新しい値になります。
  NULL を選んだ人は、保存していない列は空だと考えたのだと思います。
  保存していないのは値であって、式は表の定義に残っているので、読むときに必ず計算されます。
```

## あえて守らせない — 制約が無い表とどう付き合うか

制約を付けない、という選択もあります。題材の `payment` がそうなっています。

```sql
SELECT count(*) FROM pg_constraint WHERE conrelid = 'payment'::regclass AND contype = 'f';
```

```
 count
-------
     0
```

`payment` は `rental_id`・`customer_id`・`staff_id` を持っていますが、外部キーは 1 本もありません。
ところが `payment` は月ごとに分割された表です。子表のほうを数えると、様子が違います。

```sql
SELECT count(*) AS kobyo_no_gaibu_key
FROM pg_constraint
WHERE contype = 'f'
  AND conrelid IN (SELECT inhrelid FROM pg_inherits WHERE inhparent = 'payment'::regclass);
```

```
 kobyo_no_gaibu_key
--------------------
                 18
```

18 本あります。55 個ある子表のうち、2022 年 1 月から 6 月までの 6 個だけが、
それぞれ 3 本（`rental_id`・`customer_id`・`staff_id`）の外部キーを持っています。残りの 49 個には 1 本もありません。

結果はこうなります。まったく同じ内容の `INSERT` が、日付だけで通ったり止まったりします。
先に通るほうを見ます。**これは実際に 1 行書き込んでしまうので、必ずトランザクションで囲んで巻き戻してください。**
3 文をまとめて実行します。

```sql
BEGIN;
INSERT INTO payment (payment_id, customer_id, staff_id, rental_id, amount, payment_date)
VALUES (999999, 1, 1, 999999999, 1.00, '2026-01-15');
ROLLBACK;
```

```
INSERT 0 1
```

`rental_id` の 999999999 番は存在しません。それでも 2026 年 1 月の行として通りました。
日付を 2022 年 1 月に変えるだけで、結果が変わります。
こちらはエラーで止まるので 1 行も書き込まれません。そのまま実行して構いません。

```sql
INSERT INTO payment (payment_id, customer_id, staff_id, rental_id, amount, payment_date)
VALUES (999998, 1, 1, 999999999, 1.00, '2022-01-15');
```

```
ERROR:  insert or update on table "payment_p2022_01" violates foreign key constraint "payment_p2022_01_rental_id_fkey"
DETAIL:  Key (rental_id)=(999999999) is not present in table "rental".
```

ここから持って帰ってほしいことが 2 つあります。

**1 つめ。制約はまだらに存在しえます。** 「この表には外部キーがある」ではなく
「この表のこの部分には」が正しい言い方です。分割された表は、子表ごとに制約を持てるからです。
設計を引き継いだときは、親だけでなく子まで見てください。

**2 つめ。守られていない参照は、自分で検査するしかありません。**

```sql
SELECT count(*) AS oya_no_nai_shiharai
FROM payment p
WHERE NOT EXISTS (SELECT 1 FROM rental r WHERE r.rental_id = p.rental_id);
```

```
 oya_no_nai_shiharai
---------------------
                   0
```

今は 0 件です。**0 件であることと、0 件であり続けることは別です。**
明日どこかのアプリケーションが壊れた値を書いても、データベースは止めません。

### 分割された表と外部キー

`payment` に外部キーが無いのは、分割された表に外部キーを付けられない時代の設計を引き継いでいるからです。
**分割された表に外部キーを付けられるのは PostgreSQL 11 から、分割された表を参照する側は 12 からです。**
この環境は 18 なので、どちらもできます。

```sql
BEGIN;
ALTER TABLE payment ADD CONSTRAINT payment_rental_id_fkey
    FOREIGN KEY (rental_id) REFERENCES rental (rental_id);
ROLLBACK;
```

`ALTER TABLE` が通ります。51,061 行すべてを照合したうえで通っているので、
このデータには壊れた参照が 1 件も無いことも同時に分かります。

逆向きにも張れますが、条件が付きます。**参照する列に分割キーを含めなければいけません。**
`payment` の主キーは `(payment_date, payment_id)` なので、`payment_id` だけは参照できません。

```sql
CREATE TABLE lab.refund (id integer PRIMARY KEY, payment_id integer REFERENCES payment (payment_id));
```

```
ERROR:  there is no unique constraint matching given keys for referenced table "payment"
```

`payment_date` を一緒に持てば張れます。

```sql
CREATE TABLE lab.refund (
    id           integer PRIMARY KEY,
    payment_date timestamptz NOT NULL,
    payment_id   integer     NOT NULL,
    FOREIGN KEY (payment_date, payment_id) REFERENCES payment (payment_date, payment_id)
);
```

分割された表の一意制約には、分割に使った列を必ず含めなければならない、という決まりがあるためです。
**分割するという判断は、参照の張り方まで縛ります。** 分割の話は第 14 章で扱います。

この章の演習は 11 問です。節ごとの振り返りとして出てきます。
解き終えたら、`lab` に作った表は `make reset-data` で片付けられます。

```quiz
id: predict-payment-partition-fk
type: predict
sql: SELECT count(*) FROM pg_constraint WHERE contype = 'f' AND conrelid IN (SELECT inhrelid FROM pg_inherits WHERE inhparent = 'payment'::regclass);
question: |
  `payment` 表そのものには外部キー制約が 0 本でした。
  では、月ごとに分割された 55 個の子表には、合わせて何本の外部キー制約があるでしょうか。
choices: ["0", "18", "55", "165"]
answer: 1
explain: |
  18 本です。2022 年 1 月から 6 月までの 6 個の子表だけが、3 本ずつ外部キーを持っています。
  0 と答えたくなるのが自然ですが、制約は子表ごとに付けられるので、まだらになりえます。
  165 は 55 個すべてが 3 本ずつ持っていた場合の数で、実際はそうなっていません。
  引き継いだデータベースで「外部キーがあるか」を調べるときは、親だけを見ると間違えます。
```

```quiz
id: unprotected-reference
type: choice
question: |
  引き継いだ表に外部キーがありませんでした。数えたところ、参照先に無い値を持つ行は 0 件でした。
  この結果から言えることはどれですか。
choices:
  - 今この瞬間は壊れていない。明日も壊れていない保証は何も無い
  - 参照整合性は保たれているので、外部キーを付ける必要は無い
  - 外部キーが無くても PostgreSQL が裏で検査している
  - 0 件だったので、この列は他の表を参照していない
answer: 0
explain: |
  数えて 0 件だったのは、今そうなっているという事実だけです。
  外部キーが無ければ、次に誰かが壊れた値を書いたときにデータベースは止めません。
  第 2 節の「違反が 0 件でも従属の証明にはならない」とまったく同じ形の話です。
  PostgreSQL が裏で検査することはありません。宣言していないものは検査されません。
```
