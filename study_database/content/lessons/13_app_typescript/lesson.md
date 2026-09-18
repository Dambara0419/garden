---
title: TypeScript から使う
summary: アプリからデータベースを呼ぶときだけ壊れるところ — 接続・値の渡し方・型・トランザクション・失敗の扱い
docs:
  - title: 19.3. Connections and Authentication（max_connections）
    url: https://www.postgresql.org/docs/18/runtime-config-connection.html
  - title: Client Connection Defaults（statement_timeout）
    url: https://www.postgresql.org/docs/18/runtime-config-client.html
  - title: SAVEPOINT
    url: https://www.postgresql.org/docs/18/sql-savepoint.html
  - title: Appendix A. PostgreSQL Error Codes
    url: https://www.postgresql.org/docs/18/errcodes-appendix.html
---

ここまでの 13 章（第 0 章から第 12 章まで）で、あなたは psql とこの画面から SQL を書いてきました。
実務で SQL を書く場所は、そのどちらでもありません。アプリケーションのコードの中です。

この章の題材は **この学習アプリ自身のコード** です。
あなたが書いた SQL を受け取って実行し、採点して、結果を画面に返しているのは
`api/src/` にある TypeScript です。全部で 5000 行たらず（実測 4,978 行）しかありません。
ここまでの章で出てきた話 — トランザクション、SAVEPOINT、タイムアウト、エラー —
がコードのどこに現れているかを、実物を開いて確かめます。

扱うのは、**SQL が正しくても壊れるところ** だけです。
接続の持ち方、値の渡し方、返ってきた値の型、トランザクションと接続の対応、
問い合わせの回数、失敗の見分け方、スキーマの変え方。
どれも SQL の教科書には出てこないのに、本番で最初に事故が起きる場所です。

コードは手元にあります。`api/src/db.ts` を開きながら読んでください。

## 接続は使い回す

アプリから最初に困るのは接続です。
PostgreSQL は接続 1 本ごとにサーバ側でプロセスを 1 つ作ります。
つなぐたびに、TCP の接続、認証、プロセスの生成が起きます。**接続の確立は高い** のです。

この環境で実際に測りました。api のコンテナから db のコンテナへ、
「つなぐ → `SELECT 1` → 切る」を 20 回と、「つないだまま `SELECT 1`」を 20 回です。

| やり方 | 1 回あたり（中央値） |
|---|---:|
| 毎回つなぎ直す | 3.04 ms |
| つないだまま使い回す | 0.090 ms |

約 34 倍です（測り直すたびに 30 倍台で上下します）。
しかもこれは同じマシンの中の話で、遅延はほぼありません。
本番のように別のホストにあり、TLS が挟まると差はさらに開きます。

ですからアプリは接続を開いたままにして使い回します。
その入れ物が **コネクションプール (connection pool)** です。
このアプリのプールは `api/src/db.ts` に 1 つだけあります。

```ts
/** アプリ全体で使い回す接続プール。第 13 章で「接続は使い回すもの」として読む場所 */
export const pool = new Pool({
  connectionString,
  max: 10,
  // 学習アプリなので接続待ちで永遠に固まらないようにしておく
  connectionTimeoutMillis: 10_000,
  idleTimeoutMillis: 30_000,
});
```

`max: 10` は **同時に開いておく接続の上限** です。プールが 10 個作られるのではありません。
リクエストが来ると、プールは空いている接続を 1 本貸します。
処理が終わって返されると、その接続は切らずに次の貸し出しに備えます。

10 本すべて貸し出し中のとき、11 本目の要求はどうなるか。**エラーにはならず、待ちます**。
空きが出れば、そこで初めて借りられます。`connectionTimeoutMillis` で決めた時間を待っても
空かなければ、そこで諦めてエラーになります。

```
Error: timeout exceeded when trying to connect
```

このエラーは「データベースが落ちている」ではありません。
**借りた接続を返していない誰かがいる**、または単に同時アクセスが多すぎる、という意味です。
読むべき場所は DB ではなくアプリのコードです。

DB 側にも上限があります。この環境では次のとおりです。

```sql
SELECT current_setting('max_connections')                AS max_connections,
       current_setting('superuser_reserved_connections') AS superuser_reserved,
       current_setting('reserved_connections')           AS reserved;
```

```
 max_connections | superuser_reserved | reserved
-----------------+--------------------+----------
 100             | 3                  | 0
```

予約は 2 つあります。`superuser_reserved_connections` は管理者用、
`reserved_connections` は PostgreSQL 16 で足された別枠です。
この環境では合わせて 3 本なので、普通の接続は 97 本までです。
**本番では両方とも設定されていることがあるので、片方だけ引くと見積もりが外れます。**
api を何台も並べるなら、**台数 × プールの max がこの数を超えないように** 見積もります。
超えた分は接続できずに落ちます。プールの `max` は「大きいほど速い」値ではありません。

```quiz
id: pool-max-meaning
type: choice
question: |
  `new Pool({ max: 10 })` の `10` は何の数ですか。
choices:
  - 同時に開いておく接続の本数の上限
  - 作られるプールの個数
  - 1 本の接続で同時に流せる問い合わせの数
  - 1 秒あたりに受け付ける問い合わせの数
answer: 0
explain: |
  プールが同時に開いておく接続の本数の上限です。プール自体はアプリに 1 つだけ作ります。
  3 番目も違います。1 本の接続に同時に 2 つの問い合わせは流せません。
  だから「同時に処理できるリクエストの数」がおおよそ `max` で決まります。
  11 本目の要求はエラーにならず、空きが出るまで待ちます。
```

```quiz
id: predict-max-connections
type: predict
sql: SELECT current_setting('max_connections');
question: |
  アプリ側のプールは最大 10 本でした。では、この PostgreSQL が受け付けられる接続の本数は
  いくつに設定されているでしょうか。
choices: ["10", "20", "100", "無制限"]
answer: 2
explain: |
  100 です。PostgreSQL の `max_connections` の既定値がそのまま使われています。
  アプリ側の `max: 10` とはまったく別の設定で、こちらは DB 全体の上限です。
  接続は無制限にはできません。1 本ごとにサーバ側でプロセスと作業用のメモリを使うからです。
```

## 値を SQL に混ぜない

次に困るのは、値の渡し方です。
「メールアドレスで顧客を探す」という、どのアプリにもある処理を書いてみます。

```ts
// 危ない書き方
const sql = "SELECT customer_id, email FROM customer WHERE email = '" + input + "'";
const result = await pool.query(sql);
```

`input` が普通のメールアドレスなら動きます。では `' OR '1'='1` と入力されたら、
データベースには何が届くでしょうか。連結した結果をそのまま書き出すと、こうです。

```sql
SELECT count(*) FROM customer WHERE email = '' OR '1'='1';
```

```
 count
-------
   999
```

顧客が全員返りました。`customer` は 999 行なので、**1 行も漏れずに全部です**。
入力された文字列の中のシングルクォートが、こちらが書いたシングルクォートを閉じてしまい、
残りが SQL の一部として読まれました。これが **SQL インジェクション** です。

`SELECT` で済むとは限りません。文の区切りを混ぜられれば `DELETE` も `UPDATE` も書けます。
漏洩と破壊の両方が、この 1 行から起きます。

正しい書き方はこれです。

```ts
// 安全な書き方
const result = await pool.query(
  'SELECT customer_id, email FROM customer WHERE email = $1',
  [input],
);
```

`$1` は **値が入る穴** です。SQL の文と値は別々にサーバへ送られます。
PostgreSQL は先に文だけを読んで構文を決め、そのあとで穴に値をはめます。
ですから値の中に何が入っていても、**もう SQL としては読まれません**。
同じ `' OR '1'='1` を `$1` で渡すと、返る行は 0 です。
「そんなメールアドレスの顧客はいない」という、当たり前の答えになります。

ここが大事なところです。答えは「エスケープする」ではありません。
エスケープは、**書く人が毎回正しく思い出す** ことを前提にした対策です。
1 か所忘れれば穴が開きます。文字列・数値・配列・識別子で規則も違います。
`$1` を使うなら、そもそも思い出す必要がありません。
**値を SQL の文字列に混ぜない** ことが答えです。

同じことは SQL だけでも試せます。`PREPARE` で穴の開いた文に名前を付け、
`EXECUTE` で値を渡します。[Playground](http://localhost:5173/playground) に貼って実行してみてください。

```sql
PREPARE find_customer (text) AS
  SELECT customer_id, email FROM customer WHERE email = $1;
EXECUTE find_customer(''' OR ''1''=''1');
DEALLOCATE find_customer;
```

0 行です。渡した文字列は最後まで値のままでした。
（`DEALLOCATE` を忘れないでください。`PREPARE` した名前は接続に残り、
ロールバックしても消えません。同じ名前で二度 `PREPARE` するとエラーになります。）

このアプリの中では、進捗やメモを書き込むところがすべてこの形です。
`api/src/routes/notes.ts` の章メモの保存はこうなっています。

```ts
await query(
  `INSERT INTO app.notes (lesson_id, body, updated_at)
   VALUES ($1, $2, now())
   ON CONFLICT (lesson_id) DO UPDATE
      SET body = EXCLUDED.body, updated_at = now()`,
  [lessonId, body],
);
```

学習者が書いたメモ本文に何が入っていても、それは `body` 列に入る文字列でしかありません。

落とし穴が 1 つあります。`IN` に配列を渡そうとして `WHERE id IN ($1)` と書くと失敗します。

```
invalid input syntax for type integer: "{"1","2","3"}"
```

`$1` は値 1 つ分の穴なので、配列を渡すと配列そのものが 1 つの値として届きます。
複数の値と照合したいときは `= ANY($1)` と書きます。これなら配列を渡せます。

```quiz
id: predict-injection-rows
type: predict
sql: SELECT count(*) FROM customer WHERE email = '' OR '1'='1';
question: |
  入力欄に `' OR '1'='1` と打たれ、それを連結して組み立てた SQL がこれです。
  `customer` は 999 行あります。この問い合わせは何行返すでしょうか。
choices: ["0", "1", "999", "構文エラーになる"]
answer: 2
explain: |
  999、つまり全顧客です。`email = ''` は誰にも当たりませんが、`OR '1'='1'` が常に真なので、
  すべての行が条件を満たします。構文エラーにはなりません。**正しい SQL として成立してしまう**
  のがこの攻撃のこわいところです。同じ文字列を `$1` で渡せば 0 行になります。
```

```quiz
id: parameterized-facts
type: multi
question: |
  `$1` を使ったパラメータ化クエリについて、正しい説明をすべて選んでください。
choices:
  - 値と SQL の文が別々にサーバへ送られる
  - 値の中にシングルクォートがあっても SQL として解釈されない
  - 文に名前を付けて送れば、解析結果を接続に残して使い回せる
  - 表名や列名も `$1` で差し替えられる
answer: [0, 1, 2]
explain: |
  最初の 3 つが正しい説明です。文と値を分けて送るので、値は構文解析が終わった後の穴に入ります。
  3 番目には条件があります。`pool.query(text, values)` は毎回「名前なし」で送るので、
  同じ文を 5 回投げても `pg_prepared_statements` は 0 行のままです（実測）。
  `pool.query({ name: 'find_customer', text, values })` と名前を付けて初めて接続に残り、
  同じ名前で 6 回目を投げるあたりから使い回しの計画に切り替わります。
  **`$1` を書けば自動で計画が使い回される、ではありません。**
  4 番目だけが違います。`$1` は **値** の位置にしか置けません。
  表名や列名は文の形そのものなので、次の節で別の方法を使います。
```

## 名前は値ではない

前の節の最後に出た話です。`$1` は値の穴なので、表名や列名には使えません。
表名を渡そうとすると、構文エラーになります。

```
SELECT count(*) FROM $1
→ SQLSTATE 42601  syntax error at or near "$1"
```

理由ははっきりしています。PostgreSQL は値をはめる前に文の形を決めます。
どの表のどの列を読むかが決まっていなければ、そもそも計画を立てられません。

やっかいなのは `ORDER BY $1` です。**これはエラーになりません**。
`'title'` を渡しても `'length'` を渡しても、返る並びは変わりません。
`SELECT title FROM film ORDER BY $1 LIMIT 3` に `'title'` を渡しても、
先頭は `ACADEMY DINOSAUR`（題名順の 1 件目）にはならず、ばらばらの 3 件が返ります。

`$1` は「すべての行で同じ 1 つの値」なので、全行が同順位になり、
並べ替えそのものが起きなかったのです。
**エラーが出ないまま、指定した並びが黙って無視される** 型の間違いです。

では、画面から「並べ替えの列」を選ばせたいときはどうするか。
答えは **許可リスト (allowlist)** です。受け取った文字列を検査して通すのではなく、
**あらかじめ用意しておいた安全な文字列に置き換えます**。

```ts
const SORTABLE = { title: 'title', length: 'length', rate: 'rental_rate' } as const;

const column = SORTABLE[req.sort as keyof typeof SORTABLE];
if (column === undefined) throw new Error(`並べ替えできない列です: ${req.sort}`);
// column は必ず上の 3 つのどれか。外から来た文字列そのものではない
const sql = `SELECT title, length FROM film ORDER BY ${column} LIMIT 20`;
```

この形なら、`req.sort` に何が入っていても SQL に混ざりません。
一覧に無ければ弾かれるだけです。

このアプリにも同じ形が 2 か所あります。1 つは第 10 章の接続を作るところです。
分離レベルは `SET SESSION CHARACTERISTICS` の一部なのでパラメータにできません。
`api/src/sessions.ts` はこうしています。

```ts
/**
 * 指定できる分離レベル。
 * SET SESSION CHARACTERISTICS は値をパラメータで渡せないので文字列を組み立てる。
 * 学習者の入力をそのまま埋め込まないよう、この一覧と突き合わせてから使う。
 */
const ISOLATION_LEVELS = [
  'READ UNCOMMITTED',
  'READ COMMITTED',
  'REPEATABLE READ',
  'SERIALIZABLE',
];

function normalizeIsolationLevel(value: string): string | null {
  const normalized = value.trim().toUpperCase().replace(/\s+/g, ' ');
  return ISOLATION_LEVELS.includes(normalized) ? normalized : null;
}
```

もう 1 つは `api/src/runner.ts` のタイムアウトです。`SET statement_timeout` も
値を埋め込むしかないので、形を正規表現で確かめてから組み立てています。

```ts
/** statement_timeout に渡してよい値か。SET は値を埋め込むしかないので形を確かめる */
const TIMEOUT_PATTERN = /^\d+(ms|s|min)?$/;
```

どうしても名前を動的に組み立てるとき（PL/pgSQL の `EXECUTE` など）は、
`format` の `%I` を使うと識別子として正しく引用してくれます。

```sql
SELECT format('%I', 'first name');
```

```
 "first name"
```

空白を含むので引用符が付きました。ただし `%I` がするのは **引用だけ** です。
「その名前を触ってよいか」は判断しません。
存在しない列名を渡せば実行時にエラーになりますし、
見せてはいけない列名を渡されれば、そのまま読めてしまいます。
`%I` は許可リストの代わりにはなりません。両方使います。

```quiz
id: order-by-param
type: choice
question: |
  `SELECT title FROM film ORDER BY $1 LIMIT 3` に `'title'` を渡して実行すると、どうなりますか。
choices:
  - エラーにならず、題名順にもならない
  - 題名順に並ぶ
  - SQLSTATE 42601 の構文エラーになる
  - SQLSTATE 42703 で「そんな列は無い」と言われる
answer: 0
explain: |
  エラーは出ませんが、題名順にもなりません。`$1` は全行に共通の 1 つの値なので、
  全行が同順位になり、並べ替えが起きないからです。
  構文エラーになるのは `FROM $1` のように **文の形** にあたる場所に書いたときです。
  黙って無視される分、`ORDER BY $1` の方が見つけにくい間違いです。
```

```quiz
id: predict-format-ident
type: predict
sql: SELECT format('%I', 'first name');
question: |
  `format` の `%I` は、渡した文字列を識別子（表名や列名）として扱います。
  空白を含む `first name` を渡すと、何が返るでしょうか。
choices: ['"first name"', 'first name', "'first name'", 'first_name']
answer: 0
explain: |
  ダブルクォートで囲まれた `"first name"` が返ります。
  PostgreSQL では、ダブルクォートは文字列ではなく **識別子** の引用符でした（第 0 章）。
  空白のような、そのままでは名前にできない文字が入っているので囲まれます。
  シングルクォートで囲むのは値を引用する `%L` の仕事です。
```

## 返ってきた値をどう受け取るか

`await pool.query(...)` の戻り値には `rows` が入っています。行の配列です。
問題は、**その中の値が何の型になっているか** です。

node-postgres は既定で型を変換します。この環境で実際に確かめた対応はこうです。

| PostgreSQL の型 | JavaScript で受け取る型 |
|---|---|
| `integer` | `number` |
| `bigint` | `string` |
| `numeric` | `string` |
| `double precision` | `number` |
| `timestamptz` | `Date` |
| `date` | `Date` |
| `jsonb` | オブジェクト |
| `text[]` | 配列 |

`bigint` と `numeric` だけ文字列なのが目を引きます。手抜きではありません。
**JavaScript の `number` では正確に表せない** からです。

```sql
SELECT 9007199254740993::bigint AS exact,
       (9007199254740993::bigint)::float8::bigint AS via_double;
```

```
      exact       |    via_double
------------------+------------------
 9007199254740993 | 9007199254740992
```

1 だけ減りました。JavaScript の `number` は倍精度浮動小数点で、
整数を正確に持てるのは 9007199254740991（2 の 53 乗 - 1）までです。
それを超えると、近い値に丸められます。`Number('9007199254740993')` も
`JSON.parse('9007199254740993')` も、同じように 9007199254740992 になります。
**合計金額や連番の ID を `number` に入れた瞬間に、静かに値が変わります。**

もう 1 つは日付です。`timestamptz` は `Date` になります。
`Date` が持っているのは「世界のどの瞬間か」だけで、年月日に直すのは表示のときで、
そのときのタイムゾーンは **動いている環境** が決めます。

`date` 型まで `Date` になるのが特にやっかいです。`date` には時刻がありません。
node-postgres は **api のプロセスのタイムゾーンでの真夜中** として `Date` を作ります。
この api は `TZ: UTC` で動いているので、`2026-07-28` は `2026-07-28T00:00:00Z` になり、
JSON にもその文字列で載ります。それをニューヨークのブラウザが受け取ると、こうなります。

```
new Date('2026-07-28T00:00:00.000Z').toLocaleDateString()
→ 7/27/2026
```

**1 日ずれました。** タイムゾーンの変換が、サーバとブラウザで 2 回起きているからです。
2 回が同じ設定なら気づきません。ずれるのは、利用者が別の国にいるときです。
この環境の支払いデータで数えると、UTC で見た日付と日本時間で見た日付が
食い違う支払いは、51061 件のうち 19248 件あります。4 割近くです。

```sql
SELECT count(*) AS shifted
FROM payment
WHERE (payment_date AT TIME ZONE 'UTC')::date
   <> (payment_date AT TIME ZONE 'Asia/Tokyo')::date;
```

```
 shifted
---------
   19248
```

「昨日の売上」を集計する画面が、誰のブラウザで開いたかによって別の数を出す。
これがこの事故の見え方です。

このアプリの答えは徹底しています。**変換を全部止めて、値は文字列のまま受け取ります**。
`api/src/db.ts` の先頭にその設定があります。

```ts
/**
 * node-postgres の型変換をすべて無効にする。
 *
 * pg は int4 を number に、timestamptz を Date に、jsonb を object に変換する。
 * それをやめて PostgreSQL のテキスト表現をそのまま返させる。理由は 3 つ。
 *   1. bigint や numeric を JSON の number にすると精度が落ちる
 *   2. 日付を Date にするとブラウザのタイムゾーンでずれる
 *   3. 模範解答との比較を文字列一致でやるので、比較前に正規化しておきたい
 *
 * pg が変換を登録しているのは組み込み型（配列型・json 型を含む）だけで、
 * その OID はすべて 10000 未満に収まっている。漏れが出ないよう 0..9999 を
 * まとめて素通しに設定する。mpaa_rating や vector のようなユーザー定義型は
 * もともと変換対象ではないので、この設定をしなくても文字列で返る。
 */
function disableAllTypeParsers(): void {
  for (let oid = 0; oid < 10000; oid++) {
    pg.types.setTypeParser(oid, asString);
  }
}
```

これは学習アプリだからできる選択です。「PostgreSQL が表示する姿をそのまま見せる」ことが
この画面の目的だからです。普通のアプリでは、必要な列だけを必要な型に直します。
そのときも、**`bigint` と `numeric` は文字列のまま運ぶ**、
**日付は文字列か UTC の瞬間として運び、表示の直前にだけタイムゾーンを決める** の 2 つは
そのまま通用します。

行の受け取り方にも決めがあります。このアプリは `rowMode: 'array'` を使い、
行をオブジェクトではなく配列で受け取ります。

```ts
const result = await client.query<CellValue[]>({ text: statement, rowMode: 'array' });
```

理由は、学習者が `SELECT film_id, film_id FROM film` のように同じ名前の列を 2 つ書けるからです。
オブジェクトで受け取ると、後の列が前の列を上書きして 1 列に潰れてしまいます。

```quiz
id: predict-bigint-precision
type: predict
sql: SELECT (9007199254740993::bigint)::float8::bigint;
question: |
  `float8` は JavaScript の `number` と同じ倍精度浮動小数点です。
  `bigint` の 9007199254740993 を `float8` に通してから戻すと、何が返るでしょうか。
choices: ["9007199254740993", "9007199254740992", "9007199254740994", "エラーになる"]
answer: 1
explain: |
  9007199254740992 です。1 小さくなりました。エラーにはなりません。
  倍精度で正確に表せる整数は 9007199254740991 までで、それを超えると近い値に丸められます。
  node-postgres が `bigint` と `numeric` を既定で文字列のまま返すのは、
  この丸めをアプリに持ち込ませないためです。
```

```quiz
id: why-all-strings
type: multi
question: |
  売上を集計して画面に出す普通のアプリを書いています。
  このアプリと同じく「値を文字列のまま運ぶ」ことで防げる事故を、すべて選んでください。
choices:
  - 合計金額を `bigint` で受け取ると、大きい値が 1 ずれる
  - "`date` の列が、見る人のブラウザの時差で 1 日前の日付として表示される"
  - "`numeric(5,2)` の `12.30` が `12.3` として比較され、突き合わせに失敗する"
  - 同じ名前の列を 2 つ選んだとき、後の列が前の列を上書きして消える
answer: [0, 1, 2]
explain: |
  最初の 3 つです。`bigint` を `number` にすると 2 の 53 乗を超えた値が丸められ、
  `date` を `Date` にすると表示のたびにタイムゾーンの変換が入り、
  `numeric` を `number` にすると表記が変わって文字列の突き合わせが壊れます。
  どれも **エラーを出さずに静かに間違う** 型の事故です。
  4 番目だけが違います。列の上書きは型変換ではなく行の受け取り方の問題で、
  防ぐのは `rowMode: 'array'` です。同じ節に出てきますが、別の対策です。
```

## トランザクションは 1 本の接続の上にある

第 7 章で `BEGIN` と `COMMIT` を学びました。アプリから使うときに、1 つだけ知っておくことがあります。
**トランザクションは接続に属します。**

```ts
// 壊れている
await pool.query('BEGIN');
await pool.query('UPDATE lab.stock SET qty = qty - 1 WHERE item = $1', ['A']);
await pool.query('COMMIT');
```

`pool.query` は毎回プールから空いている接続を借ります。
3 つの文が別々の接続に流れるかもしれません。そうなると `BEGIN` した接続は
トランザクションを開いたまま放置され、`UPDATE` は別の接続で単独で確定し、
`COMMIT` はトランザクションの無い接続に届いて警告を出すだけになります。
**エラーにならずに、まとめて成立させるつもりだった処理がばらばらに実行されます。**

正しくは、接続を 1 本借りて、その 1 本に全部投げます。
`api/src/db.ts` にその形があります。

```ts
/** プールから接続を 1 本借りて fn に渡す。終わったら必ず返す */
export async function withClient<T>(fn: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  try {
    return await fn(client);
  } finally {
    client.release();
  }
}
```

`finally` が要です。`fn` の中で例外が飛んでも、`release()` は必ず通ります。
これを忘れると、借りた接続が返らないまま次のリクエストが来ます。
10 回起きればプールは空になり、以降のリクエストは全部
`timeout exceeded when trying to connect` で止まります。
**接続の借りっぱなしは、1 回では気づかず、しばらく経ってからアプリ全体を止めます。**

返すときには片付けも要ります。`release()` は `ROLLBACK` をしてくれません。
`BEGIN` したまま返した接続を次の人が借りると、どうなるか。実際に確かめました。

```
借り直した接続の状態: {"in_tx":true}
前の借り手が作った一時表: {"leak":"t_leak"}
```

**前の人のトランザクションの中から実行が始まります。** 一時表まで見えています。
だから Playground を動かしている `api/src/routes/run.ts` は、返す前に必ず片付けます。

```ts
} finally {
  // 学習者が BEGIN だけ書いて COMMIT を書かなかった場合に
  // トランザクションを開いたまま返さないよう、ここで必ず閉じる。
  await client.query('ROLLBACK').catch(() => undefined);
  await client.query('RESET statement_timeout').catch(() => undefined);
}
```

演習の採点はもう一段踏み込んでいます。`db.ts` の `withRollback` は、
成功しても失敗しても最後に必ず `ROLLBACK` します。
演習画面で `DELETE FROM payment;` と書いても題材データが消えないのは、この関数のおかげです。

その中で `api/src/grader.ts` がしていることが、この章の一番面白いところです。
採点には模範解答と学習者の SQL の両方を流す必要があります。
しかし模範解答が `INSERT` なら、その行が残ったまま学習者の SQL を流すことになり、
結果がずれます。そこで `SAVEPOINT` を使います。

```
BEGIN
  setup.sql があれば実行
  SAVEPOINT s
    模範解答を実行して expected を得る
  ROLLBACK TO SAVEPOINT s        -- 模範解答の副作用だけを消す
    学習者の SQL を実行して actual を得る
  比べる
ROLLBACK                          -- 何を書かれても題材データは元のまま
```

第 7 章で「失敗した場所から立て直す」ために使った `SAVEPOINT` が、
ここでは「実行はしたいが、痕跡は残したくない」ために使われています。

最後に 1 つ注意です。**巻き戻しても連番は戻りません。**
`GENERATED ALWAYS AS IDENTITY` や `serial` が使うシーケンスは、
同時に動く他のトランザクションのために、ロールバックの対象外になっています。
ですから採点の中で模範解答が 1 行 `INSERT` して巻き戻すと、
そのあと学習者が `INSERT` した行の番号は 1 ではなく 2 になります。
「連番に飛びがある」のはバグではありません。

```quiz
id: leaked-connection
type: choice
question: |
  `client.release()` を `finally` に書かず、途中で例外が飛んだために
  接続が返らないことが何度も起きました。アプリはどうなりますか。
choices:
  - プールが空になり、以降のリクエストが接続待ちで止まる
  - 新しい接続が自動的に作られるので何も起きない
  - 次のリクエストでその接続が自動的に返される
  - PostgreSQL 側がエラーを出してアプリが落ちる
answer: 0
explain: |
  プールが空になり、`max` を超える要求は待たされ、やがて
  `timeout exceeded when trying to connect` で落ちるようになります。
  プールは `max` より多く接続を作りません。返されない限り自動では戻りません。
  PostgreSQL 側から見ると接続は生きているので、DB はエラーを出しません。
  **DB のログを見ても何も出ていないのに、アプリだけが詰まる** のがこの障害の見え方です。
```

```quiz
id: begin-then-release
type: choice
question: |
  `BEGIN` を流した接続を、`ROLLBACK` も `COMMIT` もせずに `release()` でプールに返しました。
  次にその接続を借りたリクエストは、どこから実行を始めますか。
choices:
  - 前の借り手が開いたトランザクションの中から
  - 新しいトランザクションの中から
  - autocommit の状態から
  - エラーになって接続が捨てられる
answer: 0
explain: |
  前の借り手が開いたトランザクションの中からです。`release()` は接続をプールに戻すだけで、
  `ROLLBACK` はしません。前の人が作った一時表まで見えます。
  だから `routes/run.ts` は返す前に `ROLLBACK` と `RESET statement_timeout` を投げています。
  借りた状態に戻してから返す、が接続を扱うときの決まりです。
```

## 一覧を出してから 1 件ずつ聞かない

画面に顧客の一覧を出し、それぞれの貸出件数も並べたい。素直に書くとこうなります。

```ts
const customers = await query('SELECT customer_id, first_name FROM customer LIMIT 20');
for (const c of customers) {
  const r = await query('SELECT count(*) FROM rental WHERE customer_id = $1', [c.customer_id]);
  c.rentals = r[0].count;          // 1 件ずつ聞いている
}
```

問い合わせの回数は 1 + 20 で 21 回です。
一覧が 1000 件になれば 1001 回になります。これを **N+1 問題** と呼びます。

遅くなる理由は、DB の仕事の量ではありません。**往復の回数** です。
1 回の問い合わせが 0.06 ms でも、別のホストにある DB なら 1 往復に 1 ms はかかります。
1000 回なら、それだけで 1 秒です。SQL をいくら速くしても縮みません。

直し方は 3 つあります。

1. **結合する。** 1 回で済みます。ただし 1 対多を結合すると親の列が子の件数分だけ重複します（第 3 章）。
2. **まとめて取る。** 一覧の ID を集めて `WHERE customer_id = ANY($1)` で 1 回に聞き、
   TypeScript 側で `Map` に入れて突き合わせます。問い合わせは 2 回で固定です。
3. **DB 側で組み立てる。** `json_agg`（第 4 章）で入れ子のまま返し、アプリはそれを受け取るだけにします。

このアプリはホーム画面で 2 番目を使っています。`api/src/routes/course.ts` のコメントが
そのまま判断の理由になっています。

```ts
// 進捗のテーブルには、消した教材の行が残っていることがある。
// 数え間違えないよう、集計は「今ある教材」を軸にして TypeScript 側で行う。
// （進捗のテーブルはどれも数百行なので、まとめて読んでも十分速い）

const [sectionRows, quizRows, questionRows] = await Promise.all([
  query<SectionRow>(`SELECT lesson_id, section_no::text AS section_no FROM app.section_progress`),
  query<QuizRow>(`SELECT quiz_id, last_correct, ... FROM app.quiz_results`),
  query<QuestionRow>(`SELECT question_id, status::text AS status FROM app.question_progress`),
]);

const readSections = new Set(sectionRows.map((row) => `${row.lesson_id}#${row.section_no}`));
const quizById = new Map(quizRows.map((row) => [row.quiz_id, row]));
```

章は 15 あります。章ごとに進捗を聞けば 45 回になるところを、
**3 回読んで `Map` にしてから、章ごとに数えています**。
しかも 3 回は `Promise.all` で同時に投げているので、待ち時間も 1 回分です。

どれを選ぶかは、行数で決まります。数百行なら全部読んで突き合わせるのがいちばん簡単です。
数十万行あるなら、結合して DB 側で絞ります。
**N+1 だけは、どの規模でも選んではいけません。**

```quiz
id: n-plus-one-count
type: choice
question: |
  一覧を 1 回取り、その 50 件それぞれについて追加の問い合わせを 1 回ずつ出しています。
  データベースへの往復は合計何回になりますか。
choices: ["51 回", "50 回", "2 回", "1 回"]
answer: 0
explain: |
  1 + 50 で 51 回です。この「1 + N」の形が N+1 問題の名前の由来です。
  1 件あたりの SQL がどれほど速くても、往復の回数は減りません。
  ID をまとめて `= ANY($1)` で聞けば 2 回になり、結合すれば 1 回になります。
```

```quiz
id: sql-batch-counts
type: sql
question: |
  顧客 1 番・2 番・3 番の貸出件数を、1 件ずつ聞くのではなく **1 つの文で** 出してください。
  出す列は顧客番号と件数の 2 つです。並び順は問いません。
starter: |
  SELECT
  FROM rental;
solution: |
  SELECT customer_id, count(*)
  FROM rental
  WHERE customer_id IN (1, 2, 3)
  GROUP BY customer_id;
explain: |
  `WHERE customer_id IN (1, 2, 3)` で 3 人分をまとめて取り、`GROUP BY customer_id` で
  顧客ごとに数えます。答えは 66 件・69 件・70 件でした。
  アプリからは `WHERE customer_id = ANY($1)` と書いて ID の配列を 1 つ渡します。
  こうすれば、一覧が何件になっても問い合わせは 1 回のままです。
```

## 失敗を見分ける

アプリは失敗します。**どう失敗したかを見分けて、違う扱いをする** 必要があります。

まず、終わらない問い合わせを止める話からです。
結合条件を書き忘れた SQL は、エラーも出さずに何分でも走ります。
アプリ側から上限を決められます。`api/src/runner.ts` がやっています。

```ts
/** statement_timeout を設定する。トランザクション内なら SET LOCAL を使う */
export async function applyStatementTimeout(
  client: PoolClient,
  value: string,
  scope: 'local' | 'session',
): Promise<void> {
  if (!TIMEOUT_PATTERN.test(value)) {
    throw new Error(`statement_timeout の値が不正です: ${value}`);
  }
  const local = scope === 'local' ? 'LOCAL ' : '';
  await client.query(`SET ${local}statement_timeout = '${value}'`);
}
```

`SET LOCAL` はそのトランザクションの間だけ効きます。採点と演習の実行はこちらです。
Playground は autocommit なので `SET` を使い、返すときに `RESET` します。
プールの接続は使い回されるので、**設定を置いたまま返さない** ことが大事です。

この環境の上限は 5 秒です。超えるとこうなります。

```
ERROR:  canceling statement due to statement timeout
```

メッセージには出ていませんが、このエラーは `57014` というコードを持っています。
これが **SQLSTATE** です。PostgreSQL のエラーはすべて 5 桁のコードを持ちます。
psql で見たいときは `\set VERBOSITY verbose` を先に実行します。
学習アプリの画面は、メッセージとは別に「SQLSTATE 57014 query_canceled」と表示します。
メッセージの文面は設定や版で変わりますが、コードは変わりません。
ですからアプリの分岐は、必ずコードで書きます。

```ts
// やってはいけない
if (err.message.includes('duplicate key')) { ... }
// 正しい
if (err.code === '23505') { ... }
```

node-postgres は PostgreSQL からのエラーを `DatabaseError` として投げ、
そこに `code` が入っています。`api/src/runner.ts` はそれを落とさずに画面まで運びます。

```ts
export function toPgError(err: unknown, statementIndex: number, statementCount: number): PgError {
  if (err instanceof pg.DatabaseError) {
    const error: PgError = { message: err.message };
    if (err.code !== undefined) error.code = err.code;
    if (err.detail !== undefined) error.detail = err.detail;
    if (err.hint !== undefined) error.hint = err.hint;
    ...
```

受け取った側が `web/src/components/ErrorMessage.tsx` です。
ここでコードを日本語に翻訳しています。

```ts
const SQLSTATE_NOTES: Record<string, SqlStateNote> = {
  '42P01': {
    name: 'undefined_table',
    note: 'その名前のテーブル（またはビュー）が見つからない。綴りの間違いか、…',
  },
  '42703': { name: 'undefined_column', … },
  '42601': { name: 'syntax_error', … },
  '23505': { name: 'unique_violation', … },
  '23503': { name: 'foreign_key_violation', … },
  // …（全部で 18 個。57014 もこの下にある）
```

この学習アプリは PostgreSQL のメッセージを **消しません**。
エラーメッセージ自体が学習材料なので、そのまま出したうえでコードの説明を足しています。
普通のアプリでは逆にします。利用者に PostgreSQL のメッセージは見せません。

| SQLSTATE | 意味 | アプリでの扱い |
|---|---|---|
| `23505` | 一意制約違反 | 「そのメールアドレスはもう使われています」と画面に出す |
| `23503` | 外部キー違反 | 「参照している行があるため削除できません」と出す |
| `40001` | 直列化の失敗 | 利用者には見せず、やり直す（第 10 章） |
| `40P01` | デッドロック | 同上 |
| `57014` | タイムアウト | 「時間がかかりすぎました」と出し、ログには SQL を残す |
| `42P01` | 表が無い | 開発者のバグ。500 を返してログに出す |

分ける基準は **利用者の入力で日常的に起きるかどうか** です。
日常的に起きるものは画面のメッセージにします。
起きないはずのものはバグなので、握りつぶさずログに出します。

`40001` と `40P01` の「やり直す」には決まりがあります。
**やり直すのはトランザクションの先頭からです。** 失敗した文だけをもう一度送っても直りません。
どちらのエラーもトランザクションを中断状態にするので、
続きの文は `25P02`（現在のトランザクションは中断されています）で弾かれるだけです。
ですから「やり直す」を実装するときは、`BEGIN` から `COMMIT` までを 1 つの関数にまとめ、
**その関数ごと呼び直せる形** にしておきます。読んだ値も捨てて読み直します。

同じ分岐は SQL の側でも書けます。第 12 章の PL/pgSQL に、まだ出していない書き方が 2 つあります。

- `DO $$ ... $$;` は、**名前を付けずにその場で PL/pgSQL を動かす** 書き方です。
  関数を作るほどでもない処理に使います。中身は関数の本体と同じで、`DECLARE` と `BEGIN ... END` です。
- `BEGIN` ブロックの最後に `EXCEPTION WHEN 条件 THEN` を書くと、**エラーを捕まえられます**。
  条件は `unique_violation` のような名前でも、`SQLSTATE '23505'` というコードでも書けます。
  捕まえるとそのブロックの変更だけが巻き戻り、続きを実行できます
  （PostgreSQL はこれを内部で `SAVEPOINT` を使って実現しています）。

[Playground](http://localhost:5173/playground) に貼って、そのまま試せます。

```sql
CREATE TABLE IF NOT EXISTS lab.member (
    member_id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    email     text NOT NULL UNIQUE
);
INSERT INTO lab.member (email) VALUES ('taro@example.com') ON CONFLICT DO NOTHING;

DO $$
BEGIN
    INSERT INTO lab.member (email) VALUES ('taro@example.com');
EXCEPTION WHEN unique_violation THEN          -- 23505
    RAISE NOTICE 'そのメールアドレスはもう使われています（%）', SQLSTATE;
END;
$$;
```

```
NOTICE: そのメールアドレスはもう使われています（23505）
```

ハンドラの中では `SQLSTATE` に実際のコードが、`SQLERRM` にメッセージが入っています。
エラーを捕まえずにそのまま外へ投げると、トランザクションは中断状態になります（第 7 章）。
**捕まえるか、上位に任せるかを決めるのがアプリの仕事です。**

```quiz
id: sqlstate-handling
type: multi
question: |
  アプリが受け取った SQLSTATE のうち、**利用者向けの日本語メッセージに翻訳して画面に出すのが適切なもの**
  をすべて選んでください。
choices:
  - 23505（一意制約違反）
  - 23503（外部キー違反）
  - 42P01（その表が無い）
  - 42601（構文エラー）
answer: [0, 1]
explain: |
  23505 と 23503 は、利用者の入力の内容によって日常的に起きます。
  「そのメールアドレスはもう使われています」「参照されているので削除できません」と伝えれば、
  利用者は自分で直せます。
  42P01 と 42601 は、アプリが組み立てた SQL が間違っているという意味で、
  利用者には直しようがありません。開発者のバグなのでログに出して直します。
  この分け方が、そのままエラー処理の設計になります。
```

## スキーマの変更を積み上げる

最後は、表の形を変えていく話です。

アプリのコードは Git で積み上がります。誰がいつ何を変えたかが残り、
どの版からでも今の形を作り直せます。データベースは違います。
**データベースが持っているのは「今の形」だけ** です。
誰かが本番で `ALTER TABLE` を打てば、それで形が変わります。記録は残りません。

そこで、スキーマの変更も積み上げる形にします。**マイグレーション (migration)** です。
最小の形は 2 つの部品でできています。

1. 番号の付いた SQL のファイルを、順に当てる
2. **当てた記録を表に残す**

```sql
CREATE TABLE IF NOT EXISTS lab.schema_migrations (
    version    text PRIMARY KEY,
    applied_at timestamptz NOT NULL DEFAULT now()
);
```

当てる側の手順はこうです。

```
ファイルを番号順に並べる
  記録にその version があれば飛ばす
  無ければ
    BEGIN
      その SQL を流す
      INSERT INTO lab.schema_migrations (version) VALUES ('002_add_nickname')
    COMMIT
```

「記録に無ければ当てる」の判断を SQL だけで書くと、こうなります。

```sql
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM lab.schema_migrations WHERE version = '002_add_nickname') THEN
        ALTER TABLE lab.member ADD COLUMN nickname text;
        INSERT INTO lab.schema_migrations (version) VALUES ('002_add_nickname');
    END IF;
END;
$$;
```

これを何度流しても、列が増えるのも記録が増えるのも 1 回だけです。
記録を見ずに `ALTER TABLE lab.member ADD COLUMN nickname text;` だけを流すと、
2 回目は `42701 column "nickname" of relation "member" already exists` で止まります。

記録の表を読めば「この DB にどこまで当たっているか」が分かります。
だから何度実行しても同じ結果になり、新しく作った DB も本番も同じ形に揃います。
PostgreSQL は `ALTER TABLE` や `CREATE TABLE` もトランザクションに入れられるので、
**1 つのマイグレーションを 1 つのトランザクションで当てられます**。
途中で失敗すれば、表の変更も記録も両方消えます。中途半端な形が残りません。

ただし **すべての DDL が入れられるわけではありません**。
`CREATE INDEX CONCURRENTLY`・`DROP INDEX CONCURRENTLY`・`VACUUM`・`ALTER SYSTEM` は
トランザクションの中では実行できず、`25001` で拒否されます。

```
ERROR:  25001: CREATE INDEX CONCURRENTLY cannot run inside a transaction block
```

`CREATE INDEX CONCURRENTLY` は、その表への読み書きを止めずに索引を作る書き方です
（第 12 章の `REFRESH MATERIALIZED VIEW CONCURRENTLY` と同じ考え方です）。
本番で索引を足すときはこれを使うので、**索引を足すマイグレーションだけは
1 つのトランザクションにまとめられません**。
その分は 1 ファイル 1 文に分け、当てた記録の方で進み具合を管理します。

もう 1 つ、当てる瞬間の話があります。
**`ALTER TABLE` はその表に ACCESS EXCLUSIVE ロックを取ります**（第 10 章）。
列を足すだけでも取ります。このロックは他のすべてのロックと衝突するので、
先客がいれば `ALTER TABLE` は待たされます。

こわいのはその先です。待っている `ALTER TABLE` の後ろに並んだ問い合わせは、
**ただの `SELECT` でも全部待たされます**。
長い `SELECT` が 1 本走っているだけで、その表へのアクセスが丸ごと止まります。
ですから本番で当てるときは、先に上限を決めておきます。

```sql
SET lock_timeout = '3s';
ALTER TABLE lab.member ADD COLUMN memo text;
```

3 秒で取れなければ `55P03`（lock_not_available）で諦めます。
止めるより、諦めて後で当て直す方がましだからです。

この学習アプリはそこまでしていません。`db/init/` に置いた SQL を、
初回起動のときに番号順で流すだけです。

```
db/init/00_extensions.sql       拡張を入れる
db/init/10_pagila_schema.sql    Pagila の表を作る
db/init/20_pagila_data.sql.gz   データを入れる
db/init/30_app_schema.sql       app スキーマ（進捗）を作る
```

「番号順に当てる」はありますが、「当てた記録」はありません。
壊れたら `make nuke` でゼロから作り直せる学習環境だから、これで足りています。
**作り直せないデータがある場所では、この形は使えません。**

実務で決めておくことが 3 つあります。

- **一度当てたファイルは編集しない。** 直したいときは新しい番号のファイルを足します。
  編集すると、すでに当たっている DB と、これから作る DB の形が食い違います。
- **戻し方を決めておく。** 戻す SQL を書いておくか、「前に進む修正だけ」と決めるか。
  決めずに本番に出すと、事故のときに選べません。
- **列を消す・名前を変える変更は、一度にやらない。** 古いアプリと新しいアプリが
  同時に動く瞬間が必ずあるからです。「列を足す → 両方に書く → 読み先を移す → 古い列を消す」
  のように段階に分ければ、どの瞬間で止めても壊れません。

```quiz
id: migration-record
type: choice
question: |
  マイグレーションで「当てた version を表に記録する」のは、何のためですか。
choices:
  - すでに当たっている変更を二度当てないため
  - 変更を戻すときに逆の SQL を自動で作るため
  - スキーマの変更を速くするため
  - 表の定義を記録から復元するため
answer: 0
explain: |
  二度当てないためです。記録があるので、何度流しても結果が同じになり、
  新しく作った DB にも本番にも同じ手順で追いつけます。
  2 番目は違います。戻す SQL は自分で書くもので、記録から作られません。
  4 番目も違います。記録にあるのは version と当てた時刻だけで、表の定義は入っていません。
```

これでこのアプリの中身は一通り読めました。
この章で開いたのは `api/src/` の 7 つのファイルと、`web/src/` の 1 つだけです。
そこに出てきた 8 つの話が、そのまま
「データベースを使うアプリが最低限やること」の一覧になっています。

- 接続はプールで使い回し、借りたら必ず返す
- 値は `$1` で渡し、SQL の文字列に混ぜない
- 表名や列名は許可リストで置き換える
- `bigint` と日付は、精度と時差を落とさない形で運ぶ
- トランザクションは 1 本の接続の上で始めて終わらせる
- 一覧のあとに 1 件ずつ聞かない
- 失敗は SQLSTATE で見分ける
- スキーマの変更は記録を残して積み上げる

書いた SQL が正しくても、ここを外すと本番で止まります。
次の章では、動かし始めたあとの運用の話を扱います。
