---
title: 同時実行制御と MVCC
summary: 2 つの接続を並べて動かし、MVCC・分離レベル・行ロック・デッドロックを目で見て確かめる
docs:
  - title: 13.1. Introduction（同時実行制御の考え方）
    url: https://www.postgresql.org/docs/18/mvcc-intro.html
  - title: 13.2. Transaction Isolation
    url: https://www.postgresql.org/docs/18/transaction-iso.html
  - title: 13.3. Explicit Locking
    url: https://www.postgresql.org/docs/18/explicit-locking.html
  - title: 53.13. pg_locks
    url: https://www.postgresql.org/docs/18/view-pg-locks.html
---

ここまでの章では、SQL を 1 つずつ、あなた 1 人で実行してきました。実際のシステムは違います。
何十人もの店員とアプリが、同じ表の同じ行を、同じ瞬間に触ります。

この章の問いはひとつです。**同じ行を 2 人が同時に触ったとき、何が起きるのか。**

読むだけでは身に付かない章です。この学習環境には
[2 つの接続](http://localhost:5173/sessions) という画面があります。
左右に別々の接続が 1 本ずつ開いていて、片方でトランザクションを開いたまま、
もう片方から同じ行を触れます。相手を待って止まっている様子まで画面に出ます。
この章では 7 つの実験をします。全部その画面で手を動かしてください。

まず、実験に使う表を 2 つ作ります。
[Playground](http://localhost:5173/playground) で次を 1 回だけ実行してください。
Playground の実行は巻き戻らないので、作った表はそのまま残ります。

```sql
-- 在庫の本数。実験 1 から 7 まで使います
DROP TABLE IF EXISTS lab.stock;
CREATE TABLE lab.stock (
    film_id integer PRIMARY KEY,
    on_hand integer NOT NULL
);
INSERT INTO lab.stock (film_id, on_hand) VALUES (1, 10), (2, 10);

-- 順番待ちの仕事。実験 6 で使います
DROP TABLE IF EXISTS lab.job;
CREATE TABLE lab.job (
    job_id  integer PRIMARY KEY,
    payload text    NOT NULL,
    status  text    NOT NULL DEFAULT 'queued'
);
INSERT INTO lab.job (job_id, payload) VALUES
    (1, '督促メール 1 通目'), (2, '督促メール 2 通目'), (3, '売上日報'), (4, '在庫の棚卸し');
```

2 つの接続の画面では、`BEGIN` を書かなければ 1 文ごとにその場で確定します。
実験の手順に `BEGIN;` と書いてあるところは飛ばさないでください。

画面の上には「シナリオ」の選択もあります。選ぶと手順が 1 つずつエディタに入り、
ボタン 1 つで実行できます。中身はこの章の実験 3・実験 5・実験 7 とほぼ同じで、
題材が `film` 表になっているものです。打ち込むのが面倒になったら使ってください。

## 2 人が同じ行を触ると起きること

レジが 2 台あります。どちらの店員も、DVD を 1 本貸し出すたびに同じことをします。
今の在庫を読み、1 を引いた数を書き戻す。アプリのコードで書けば 2 行です。
これが、同時に走ると壊れます。

**実験 1: 更新が消える。** [2 つの接続](http://localhost:5173/sessions) を開いて、上から順に実行してください。

1. **A** で `BEGIN;`
2. **B** で `BEGIN;`
3. **A** で `SELECT on_hand FROM lab.stock WHERE film_id = 1;` … `10` が返ります
4. **B** で `SELECT on_hand FROM lab.stock WHERE film_id = 1;` … こちらも `10` です
5. **A** で `UPDATE lab.stock SET on_hand = 9 WHERE film_id = 1;`
6. **A** で `COMMIT;`
7. **B** で `UPDATE lab.stock SET on_hand = 9 WHERE film_id = 1;`
8. **B** で `COMMIT;`
9. どちらでもよいので `SELECT on_hand FROM lab.stock WHERE film_id = 1;`

2 本貸し出したのに、在庫は `9` です。`8` ではありません。

A の更新が B に上書きされて消えました。これを **失われる更新 (lost update)** と呼びます。
エラーは 1 つも出ていません。ここが怖いところです。数が合わないと気付くのは、
たいてい棚卸しの日です。

原因は「読む」と「書く」の間に隙間があることです。B は自分が読んだ `10` を信じて `9` を書きました。
その間に世界が変わっていたことを、B は知りません。

一番安い直し方は、読まずに書くことです。

```sql
UPDATE lab.stock SET on_hand = on_hand - 1 WHERE film_id = 1;
```

`on_hand - 1` の `on_hand` は、**その UPDATE が実行される瞬間** の値です。
試すなら、まず `UPDATE lab.stock SET on_hand = 10;` で在庫を 10 に戻してください。
そのうえで同じ手順を、5 番と 7 番だけこの文に変えてやり直すと、結果は `8` になります。
B の UPDATE は A のコミットを待たされ、待ち終わってから最新の値を読み直すからです。

1 文にまとめられる処理は、必ず 1 文にしてください。
とはいえ、いつも 1 文にできるとは限りません。
「在庫があるか確かめて、あれば貸出票を作って、在庫を減らす」のように、
複数の表にまたがる処理は 1 文にできません。そのための道具がこの章の残りです。

```quiz
id: lost-update
type: choice
question: |
  実験 1 で、2 本貸し出したのに在庫が `9` になりました。原因はどれですか。
choices:
  - B が読んだ後に A がコミットしたので、B は古い値をもとに書いた
  - B の UPDATE が A のコミットより先に実行された
  - A のコミットが失敗して巻き戻った
  - PostgreSQL が 2 つの UPDATE をまとめて 1 回にした
answer: 0
explain: |
  B は手順 4 で `10` を読み、その値をもとに `9` を書きました。
  読んでから書くまでの間に A が `9` にしていたことを、B は知りません。
  2 番目は違います。B の UPDATE は A のコミットの後です（A の行ロックを待つので、そうなるしかありません）。
  3 番目も違います。A の COMMIT は成功しています。成功した更新が上書きされたことが問題です。
  PostgreSQL は更新をまとめたりしません。書かれたとおりに 2 回書いています。
```

## 行は上書きされない — MVCC

実験 1 の 4 番で、B は A が更新中の行を読めました。待たされもしませんでした。
なぜ読めたのか。ここが PostgreSQL の心臓部です。

**実験 2: 書いている最中の行を読む。**

1. **B** で `UPDATE lab.stock SET on_hand = 10;`（実験 1 で減った分を戻します。2 行とも同じ文で書き直すので、
   このあと出てくる `xmin` は 2 行とも同じ番号になります）
2. **A** で `BEGIN;`
3. **A** で `UPDATE lab.stock SET on_hand = on_hand - 1 WHERE film_id = 1;`（まだコミットしません）
4. **B** で `SELECT xmin, xmax, * FROM lab.stock ORDER BY film_id;`

B の結果はこうなります（番号は実行するたびに変わります）。

```
 xmin | xmax | film_id | on_hand
------+------+---------+---------
 2026 | 2028 |       1 |      10
 2026 |    0 |       2 |      10
```

待たされずに、すぐ返ってきます。しかも値は更新前の `10` のままです。

5. **A** で `COMMIT;`
6. **B** でもう一度 `SELECT xmin, xmax, * FROM lab.stock ORDER BY film_id;`

```
 xmin | xmax | film_id | on_hand
------+------+---------+---------
 2028 |    0 |       1 |       9
 2026 |    0 |       2 |      10
```

`xmin` と `xmax` は、どの表にも隠れている **システム列** です。`SELECT *` には出てきませんが、
名前を書けば取り出せます。意味はこうです。

| 列 | 意味 |
|---|---|
| `xmin` | この版を **作った** トランザクションの番号 |
| `xmax` | この版を **消した** トランザクションの番号。`0` なら、まだ誰にも消されていない |

この 2 つは調査のための手がかりであって、業務の値ではありません。番号は使い回されますし、
`VACUUM` が古い行を凍結すると `xmin` は書き換わります（第 14 章）。
「何回に分けて取り込んだか」のような情報を後から知りたいなら、自分で列を持ってください。

PostgreSQL は `UPDATE` のとき、行を上書きしません。古い版の `xmax` に自分の番号を書き込み、
新しい版を別の場所に書きます。これが **MVCC (Multi-Version Concurrency Control)**、
日本語では多版型同時実行制御です。1 つの行に複数の版が同時に存在します。

そのおかげで、読む側は「自分に見える版」を選ぶだけで済みます。
手順 4 の時点で、film_id 1 には版が 2 つありました。
`xmax = 2028` の古い版（値 10）と、まだコミットされていない新しい版（値 9）です。
B は「2028 番はまだ終わっていない」と判断し、古い版を読みました。

ここから、この章でいちばん大事な 1 行が出てきます。

**読み取りは書き込みを待たず、書き込みは読み取りを待ちません。**

読むためのロックが要らないからです。長い集計を流している間も、更新は普通に走ります。
逆もそうです。ロックで読み書きを調停する仕組みの DB とは、ここが決定的に違います。
他の DB の常識でチューニングすると、PostgreSQL では的を外します。

ただし、この 1 行が当てはまるのは行の読み書きだけです。**表の定義を変える文は別です。**
`ALTER TABLE` は表全体のロックを取るので、読み取りだけの接続にも待たされます。
`BEGIN;` して `SELECT` を 1 回しただけの接続を開いたまま放っておくと、
別の接続からの `ALTER TABLE lab.stock ADD COLUMN memo text;` は待ちに入り、
`lock_timeout` を設定してあれば `ERROR: canceling statement due to lock timeout` で落ちます。
長い `SELECT` がマイグレーションを止め、その後ろに他の問い合わせが全部並ぶ、
という事故はここから起きます。

代償もあります。消したはずの古い版がディスクに残り続けることです。
これを片付けるのが `VACUUM` で、第 14 章の主題になります。
そして、片付けを邪魔するのが長いトランザクションです（この章の最後の節）。

```quiz
id: mvcc-ctid
type: predict
sql: |
  CREATE TEMP TABLE mvcc_demo (n integer);
  INSERT INTO mvcc_demo VALUES (1);
  UPDATE mvcc_demo SET n = 2;
  SELECT ctid::text FROM mvcc_demo;
question: |
  `ctid` は「その行の版がファイルのどこに置かれているか」を表すシステム列です。
  `(0,1)` は 0 ページ目の 1 番目という意味になります。
  1 行だけ入れて、すぐ更新しました。この行の `ctid` は何になりますか。
choices: ["(0,1)", "(0,2)", "(1,1)", "NULL"]
answer: 1
explain: |
  `(0,2)` です。更新前の版が 1 番目、更新後の版が 2 番目に置かれています。
  `(0,1)` は「同じ場所を書き換える」と考えたときの答えですが、PostgreSQL は上書きしません。
  古い版はその場に残り、新しい版が後ろに追加されます。見える行は 1 行のままです。
  この置き去りにされた古い版を回収するのが `VACUUM` です。
```

```quiz
id: xmax-meaning
type: choice
question: |
  ある行を読んだら `xmax` が `0` ではない値でした。この行について確実に言えることはどれですか。
choices:
  - 誰かがこの版に印を付けた。消したか、行ロックで押さえたかのどちらか
  - この行はすでに消えていて、次に読むときには返ってこない
  - この行には主キーが無く、代わりに内部の番号が入っている
  - この行は 2 回以上更新されていて、その回数が入っている
answer: 0
explain: |
  `xmax` は「この版を消した、または行ロックで押さえたトランザクションの番号」です。
  どちらで付いた印なのかは、`xmax` の値だけでは区別できません。
  消した側がまだコミットしていなければ、あなたには古い版が見えたままです。
  実験 2 の手順 4 がその状態でした。だから「もう消えている」とは言い切れません。
  更新の回数も主キーの有無も、`xmax` とは関係ありません。
```

## 分離レベル — スナップショットをいつ取るか

読む側は「自分に見える版」を選ぶ、と書きました。その判断のもとになるのが
**スナップショット** です。「この瞬間までにコミットされた結果」を写し取ったもので、
これをいつ取り直すかを決めるのが **分離レベル (isolation level)** です。

**実験 3: 同じ問い合わせが 2 回違う答えを返す。**

1. **B** で `UPDATE lab.stock SET on_hand = 10;`（実験の前に戻しておきます）
2. **A** で `BEGIN;`
3. **A** で `SELECT on_hand FROM lab.stock WHERE film_id = 1;` … `10`
4. **B** で `UPDATE lab.stock SET on_hand = on_hand - 1 WHERE film_id = 1;`（B は `BEGIN` していないので、この 1 文で確定します）
5. **A** で `SELECT on_hand FROM lab.stock WHERE film_id = 1;` … `9`
6. **A** で `COMMIT;`

A は同じトランザクションの中で同じ問い合わせを 2 回しました。答えが変わりました。
既定の分離レベル **READ COMMITTED** は、**文を実行するたびに** スナップショットを取り直すからです。

同じ手順を、2 番だけ `BEGIN ISOLATION LEVEL REPEATABLE READ;` に変えてやり直してください
（画面の分離レベル選択から「この分離レベルで BEGIN」を押しても同じです）。
今度は 5 番も `10` のままです。**REPEATABLE READ** は、
トランザクションの最初の文でスナップショットを取り、最後までそれを使い続けます。

PostgreSQL で使える分離レベルは 3 つです。

| レベル | スナップショットを取り直すのは |
|---|---|
| `READ COMMITTED`（既定） | 文ごと |
| `REPEATABLE READ` | トランザクションの最初の文で 1 回だけ |
| `SERIALIZABLE` | 同上。加えて、順番に実行したのと同じ結果になるかを監視する |

指定のしかたは 3 通りあります。

```sql
BEGIN ISOLATION LEVEL REPEATABLE READ;          -- このトランザクションだけ
SET TRANSACTION ISOLATION LEVEL REPEATABLE READ;-- BEGIN の直後に書く。同じ意味
SET default_transaction_isolation = 'repeatable read';  -- この接続が以後始めるもの全部
```

3 番目が変えるのは「これから始めるトランザクションの既定値」です。
**すでに始まっているトランザクションの分離レベルは、これでは変わりません。**
今の値を読むには `SHOW 設定名;` か `current_setting('設定名')` を使います。
`current_setting` は関数なので、問い合わせの中で他の列と並べて書けます。
設定の名前は `default_transaction_isolation`、いま動いているトランザクションの実際のレベルは
`transaction_isolation` です。この 2 つは食い違うことがあります。

2 番目には強い制約があります。**そのトランザクションで 1 つでも問い合わせを実行した後では使えません。**

```
ERROR:  SET TRANSACTION ISOLATION LEVEL must be called before any query
```

演習の画面はトランザクションの中で採点しているので、そこでもこのエラーになります。
演習で分離レベルを触るときは 3 番目の `default_transaction_isolation` を使ってください。

最後に、標準 SQL にある 4 つ目のレベルの話をします。`READ UNCOMMITTED` です。
PostgreSQL はこの名前を受け付けますが、**動きは `READ COMMITTED` と同じ** です。
コミットされていない他人の変更が見えること（ダーティリード）は、PostgreSQL では起こりません。
MVCC の作りからして、他人の未コミットの版を選ぶ理由がないからです。

```quiz
id: read-uncommitted
type: predict
sql: |
  SET LOCAL default_transaction_isolation = 'read uncommitted';
  SELECT current_setting('default_transaction_isolation');
question: |
  PostgreSQL に `READ UNCOMMITTED` を指定しました。設定値を読み直すと何が返りますか。
choices: ["read uncommitted", "read committed", "エラーになって何も返らない", "serializable"]
answer: 0
explain: |
  指定はそのまま受け付けられ、書いたとおりの文字列が返ります。
  受け付けはするが、実際の動きは `READ COMMITTED` と同じ、というのが PostgreSQL の答えです。
  設定値を見て「ダーティリードが起きる設定になっている」と早合点しないでください。
  他の DB から移ってきた設定ファイルにこの値が残っていることがあります。害はありませんが、
  意図が伝わらないので `read committed` と書き直すのが親切です。
```

```quiz
id: snapshot-timing
type: choice
question: |
  `REPEATABLE READ` のトランザクション A が `SELECT` を実行した後、
  別の接続 B が同じ行を更新してコミットしました。A がもう一度同じ `SELECT` をすると何が返りますか。
choices:
  - 更新前の値。A は最初に取ったスナップショットを見続ける
  - 更新後の値。B がコミットして最新の行が見えるようになる
  - B のコミットを待たされてから、更新後の値が返る
  - エラーになる。スナップショットが古いと読み取りも拒まれる
answer: 0
explain: |
  更新前の値です。`REPEATABLE READ` はトランザクションの最初の文でスナップショットを固定します。
  2 番目は `READ COMMITTED` の動きです。3 番目も違います。読み取りは書き込みを待ちません。
  ただし、A がこの行を **更新** しようとすると話は変わります。そのときはエラー（40001）になります。
  次の節で扱います。
```

## 4 つの異常と、どのレベルが防ぐか

同時実行で起きる困りごとには名前が付いています。4 つ覚えてください。

| 名前 | 何が起きるか |
|---|---|
| ダーティリード | 他人がまだコミットしていない変更が見えてしまう |
| 反復不能読み取り | 同じ 1 行を 2 回読むと違う値が返る |
| ファントムリード | 同じ条件で 2 回数えると行数が違う（他人が行を足した・消した） |
| 直列化異常 | 1 つずつ順番に実行したのでは絶対に起こらない結果になる |

PostgreSQL 18 で、どのレベルが何を防ぐかは次のとおりです。

| 異常 | READ COMMITTED | REPEATABLE READ | SERIALIZABLE |
|---|:--:|:--:|:--:|
| ダーティリード | 起きない | 起きない | 起きない |
| 反復不能読み取り | **起きる** | 起きない | 起きない |
| ファントムリード | **起きる** | 起きない | 起きない |
| 直列化異常 | **起きる** | **起きる** | 起きない |

標準 SQL では `REPEATABLE READ` でファントムリードが許されています。
PostgreSQL では起きません。スナップショットが 1 つに固定されるので、
他人が足した行がそもそも見えないからです。実験 3 を `REPEATABLE READ` でやり直したついでに、
A のトランザクションの中で `SELECT count(*) FROM lab.stock;` を 2 回実行し、
その合間に B から `INSERT INTO lab.stock VALUES (3, 7);` を入れてみてください。A の数は変わりません。
確かめ終わったら `DELETE FROM lab.stock WHERE film_id = 3;` で片付けてください。
この先の実験は 2 行のまま進みます。

残るのが直列化異常です。**実験 4** で起こします。

1. **B** で `DELETE FROM lab.stock WHERE film_id > 2; UPDATE lab.stock SET on_hand = 10;`（2 行・各 10 本に戻します）
2. **A** で `BEGIN ISOLATION LEVEL SERIALIZABLE;`
3. **B** で `BEGIN ISOLATION LEVEL SERIALIZABLE;`
4. **A** で `SELECT sum(on_hand) FROM lab.stock;` … `20`
5. **B** で `SELECT sum(on_hand) FROM lab.stock;` … `20`
6. **A** で `UPDATE lab.stock SET on_hand = on_hand - 5 WHERE film_id = 1;`
7. **B** で `UPDATE lab.stock SET on_hand = on_hand - 5 WHERE film_id = 2;`
8. **A** で `COMMIT;` … 通ります
9. **B** で `COMMIT;` … 失敗します

```
ERROR:  could not serialize access due to read/write dependencies among transactions
DETAIL:  Reason code: Canceled on identification as a pivot, during commit attempt.
HINT:  The transaction might succeed if retried.
SQLSTATE: 40001
```

「合計が 20 あることを確かめてから、5 減らす」を 2 人が同時にやりました。
順番に実行したなら、後の人が見る合計は 15 です。並べて実行したので、
どちらも 20 を見て、合わせて 10 減らしてしまいました。
これが直列化異常です。どの行もロックしていないのに、結果だけがおかしくなります。

`SERIALIZABLE` は、これを検出して片方を落とします。落とされた側は巻き戻すしかありません。
そして **アプリは 40001 を受け取ったら、そのトランザクションを最初からやり直します。**
`SERIALIZABLE` を使うとは、再試行のコードを書くことです。

```
for (let i = 0; i < 3; i++) {
  try { await runTransaction(); break; }
  catch (e) { if (e.code !== '40001') throw e; }   // 40001 ならもう一度
}
```

40001 は `REPEATABLE READ` でも出ます。こちらはもっと素直で、
自分のスナップショットより後にコミットされた行を更新しようとしたときです。

```
ERROR:  could not serialize access due to concurrent update
```

`READ COMMITTED` では、同じ行の更新でこのエラーは出ません。相手のコミットを待ち、
最新の行を読み直してから更新します。そのかわり実験 1 の事故が起きます。
**どのレベルを選んでも、アプリ側に仕事は残ります。** 何も考えなくてよい設定はありません。

もうひとつ。実験 4 のような「確かめてから書く」は、
`SELECT` で確かめてから `INSERT` する形でも同じように壊れます。
2 つの接続が同時に `SELECT` して、どちらも「まだ無い」と判断し、両方が `INSERT` します。
これを防ぐ一番安い方法は、分離レベルでも行ロックでもなく、**表に制約を付けること** です。
一意制約は同時実行に関係なく必ず守られます。

```quiz
id: anomalies-rc
type: multi
question: |
  PostgreSQL の既定（`READ COMMITTED`）で起こりうるものをすべて選んでください。
choices:
  - 同じ 1 行を 2 回読むと違う値が返る
  - 同じ条件で 2 回数えると行数が違う
  - 他人がまだコミットしていない変更が見える
  - 読んでから書いた更新が、他人の更新を上書きして消す
answer: [0, 1, 3]
explain: |
  反復不能読み取り・ファントムリード・失われる更新は `READ COMMITTED` で起こります。
  文ごとにスナップショットを取り直すからです。
  3 番目のダーティリードだけは起きません。PostgreSQL はどの分離レベルでも、
  コミットされていない他人の版を見せないからです。
  `READ UNCOMMITTED` を指定しても同じです。
```

```quiz
id: retry-40001
type: choice
question: |
  アプリが `SQLSTATE 40001` を受け取りました。正しい対処はどれですか。
choices:
  - トランザクションを最初からやり直す
  - 失敗した文だけをもう一度実行する
  - COMMIT をもう一度実行する
  - 分離レベルを下げてから COMMIT する
answer: 0
explain: |
  40001 が返った時点でそのトランザクションは中断され、以後の文は受け付けられません。
  `BEGIN` からやり直すしかありません。
  文だけの再実行も、COMMIT の再実行もできません。中断状態のトランザクションは
  `ROLLBACK` しか受け付けないからです。
  分離レベルはトランザクションの途中では変えられません。
  やり直しても同じ衝突が続くとは限らないので、2 回か 3 回は試す価値があります。
```

## 行ロック — 読んだ行を押さえる

実験 1 の事故は、読んでから書くまでの隙間で起きました。
1 文にまとめられない処理では、**読むときに行を押さえて** しまえば隙間はなくなります。
それが `SELECT ... FOR UPDATE` です。

```sql
SELECT on_hand FROM lab.stock WHERE film_id = 1 FOR UPDATE;
```

この `SELECT` は、返した行に「これから更新する」という印を付けます。
同じ行を更新しようとした別の接続は、こちらがコミットするまで待たされます。

**実験 5: 待たされている様子を見る。**

1. **A** で `BEGIN;`
2. **A** で `SELECT on_hand FROM lab.stock WHERE film_id = 1 FOR UPDATE;`
3. **B** で `BEGIN;`
4. **B** で `UPDATE lab.stock SET on_hand = on_hand - 1 WHERE film_id = 1;` … 返ってきません
5. 画面の上に「セッション B はセッション A を待っています」と出ます。B の状態表示には、
   まだ許可されていないロック（`granted` が false のもの）が並びます
6. **A** で `COMMIT;` … その瞬間に B の UPDATE が動き出します
7. **B** で `COMMIT;`

4 番で B が 10 秒以上返ってこないときは、この画面の `lock_timeout = 10s` が働いて
`ERROR: canceling statement due to lock timeout` になります。慌てずに 6 番へ進んでください。

待っている間に何が起きているかは、別の接続（Playground で構いません）から見えます。

```sql
SELECT pid, state, wait_event_type, wait_event, pg_blocking_pids(pid) AS blocked_by
FROM pg_stat_activity
WHERE cardinality(pg_blocking_pids(pid)) > 0;
```

```
  pid  | state  | wait_event_type |  wait_event   | blocked_by
-------+--------+-----------------+---------------+------------
 38419 | active | Lock            | transactionid | {38417}
```

`pg_blocking_pids(pid)` は、その接続を待たせている相手の番号を **配列** で返します。
待っていない接続では空の配列になります。`cardinality(配列)` は要素の個数を返す関数なので、
`cardinality(pg_blocking_pids(pid)) > 0` と書けば、待っている接続だけが残ります。

注目してほしいのは `wait_event` です。B が待っているのは「行」ではなく
**相手のトランザクション番号** です。ここに PostgreSQL の設計が出ています。
押さえていること自体は共有メモリのロック表に載りません。前の節で見た `xmax` に、
ロックを取ったトランザクションの番号が書き込まれるだけです。
だから何百万行を押さえても置き場所が足りなくなりません。
行ロックが増えすぎたので表全体のロックに格上げする、という他の DB にある仕組みも要りません。
そして待つ側は、その番号のトランザクションが終わるのを待ちます。

「行ロックは `pg_locks` に出ない」と覚えると、調べるときに戸惑います。正確にはこうです。
**同じ 1 行に 2 人以上が並んだときだけ**、順番を整理するための `locktype` が `tuple` の行が
`pg_locks` に現れます。並んでいる人の整理券であって、押さえていること自体の記録ではありません。

行ロックには 4 つの強さがあります。上ほど強く、上ほど多くを止めます。

| 書き方 | 主な用途 | 待たせる相手 |
|---|---|---|
| `FOR UPDATE` | これから更新する・消す | 4 つすべてと、更新・削除 |
| `FOR NO KEY UPDATE` | キー列以外を更新する | `FOR SHARE` 以上の 3 つ。`FOR KEY SHARE` は通す |
| `FOR SHARE` | 読んだ値が変わってほしくない | 更新をともなう 2 つ。ほかの `FOR SHARE` とは共存する |
| `FOR KEY SHARE` | この行が消えなければよい | `FOR UPDATE` だけ |

`FOR NO KEY UPDATE` は覚えておく価値があります。
他の表からこの行を参照する外部キーがあるとき、PostgreSQL は参照する側の `INSERT` のために
親の行へ `FOR KEY SHARE` を取ります。親を `FOR UPDATE` で押さえると、この `INSERT` まで止まります。
主キーを変えないと分かっているなら `FOR NO KEY UPDATE` にすると、無用な待ちが消えます。

落とし穴は「押さえる前に読む」ことです。

```sql
SELECT on_hand FROM lab.stock WHERE film_id = 1;             -- ここで 10 を読み
-- （別の接続がここで更新してコミットする）
UPDATE lab.stock SET on_hand = 9 WHERE film_id = 1;          -- 10 を信じて書く
```

`FOR UPDATE` は、読むその文に付けなければ意味がありません。後から付けても隙間は埋まりません。

```quiz
id: for-update-xmax
type: predict
sql: |
  CREATE TEMP TABLE lock_demo (id integer PRIMARY KEY);
  INSERT INTO lock_demo VALUES (1), (2), (3);
  SELECT id FROM lock_demo WHERE id = 2 FOR UPDATE;
  SELECT count(*) FROM lock_demo WHERE xmax::text <> '0';
question: |
  3 行ある表で、1 行だけを `FOR UPDATE` で押さえました。
  その後、`xmax` に印が付いている行は何行ありますか。
choices: ["0", "1", "2", "3"]
answer: 1
explain: |
  1 行です。行ロックは、押さえた行の `xmax` にロックを取った番号を書き込むことで表します。
  値を書き換えていなくても印は付きます。
  `0` を選んだ人は「ロックはロック表に載る」と考えたはずですが、行ロックは載りません。
  `3` は、表全体がロックされると考えたときの答えです。`FOR UPDATE` が押さえるのは、
  返した行だけです。
```

```quiz
id: select-then-update
type: choice
question: |
  在庫を読んで、アプリで判断してから更新する処理があります。
  他の店員と衝突しても壊れないのはどれですか。
choices:
  - 読むときの `SELECT` に `FOR UPDATE` を付ける
  - 更新の `UPDATE` の後に `SELECT ... FOR UPDATE` を足す
  - 読む前に `COMMIT` しておく
  - "`SELECT` を 2 回実行して、同じ値が返ることを確かめる"
answer: 0
explain: |
  読むその文で押さえるしかありません。読んだ瞬間から更新までの隙間をなくすのが目的だからです。
  更新の後に押さえても、隙間はすでに過ぎています。
  読む前のコミットは隙間を広げるだけです。
  2 回読んで同じ値でも、3 回目の直前に変わるかもしれません。確認は隙間を埋めません。
```

## 順番待ちの仕事をさばく — SKIP LOCKED と NOWAIT

送信待ちのメール、集計待ちのバッチ。順番待ちの仕事を表に入れておき、
複数のワーカーが 1 件ずつ取って処理する形はよくあります。
ここで `FOR UPDATE` をそのまま使うと、ワーカーが 1 人ずつ順番待ちになってしまいます。
全員が「いちばん古い 1 件」を取りに行き、1 人を除いて全員が待つからです。

`SKIP LOCKED` を付けると、他人が押さえている行を **待たずに飛ばします。**

**実験 6: 2 人のワーカーが別々の仕事を取る。**

1. **A** で `BEGIN;`
2. **B** で `BEGIN;`
3. **A** で

   ```sql
   SELECT job_id, payload FROM lab.job
    WHERE status = 'queued' ORDER BY job_id LIMIT 1 FOR UPDATE SKIP LOCKED;
   ```

   … `1 | 督促メール 1 通目`
4. **B** で同じ SQL … `2 | 督促メール 2 通目` が返ります。1 番は A が押さえているので飛ばされました
5. **A** で `ROLLBACK;`、**B** で `ROLLBACK;`

`SKIP LOCKED` を外して 4 番をやり直すと、B は待ちに入ります。ワーカーが 10 人いれば 9 人が待ちます。

実務では、取り出しと印付けを 1 文で書きます。

```sql
UPDATE lab.job
   SET status = 'running'
 WHERE job_id = (SELECT job_id FROM lab.job
                  WHERE status = 'queued'
                  ORDER BY job_id
                  LIMIT 1
                  FOR UPDATE SKIP LOCKED)
RETURNING job_id, payload;
```

`FOR UPDATE` などのロック指定は、`ORDER BY` より **後ろ** に書きます。
前に書くと構文エラーになります。`LIMIT` とは前後どちらでも通りますが、文の最後に置くと読みやすくなります。
これを 2 つの接続で同時に実行すると、片方が 1 番、もう片方が 2 番を取ります。
1 件も残っていなければ 0 行が返るので、アプリは「仕事なし」と判断できます。

待たずに済ませたいだけなら `NOWAIT` もあります。押さえられていたら即座に失敗します。

```sql
SELECT job_id FROM lab.job WHERE job_id = 1 FOR UPDATE NOWAIT;
```

```
ERROR:  could not obtain lock on row in relation "job"
SQLSTATE: 55P03
```

使い分けはこうです。`SKIP LOCKED` は「他の仕事でよい」とき。
`NOWAIT` は「この行でなければ困るが、待つくらいなら諦めて画面にそう出す」ときです。
どちらも付けなければ、待ちます。

```quiz
id: skip-locked-alone
type: predict
sql: |
  CREATE TEMP TABLE q_demo (id integer PRIMARY KEY);
  INSERT INTO q_demo VALUES (1), (2), (3);
  SELECT count(*) FROM (SELECT id FROM q_demo ORDER BY id FOR UPDATE SKIP LOCKED) AS taken;
question: |
  3 行ある表を、1 つの接続から `FOR UPDATE SKIP LOCKED` で読みました。何行返りますか。
choices: ["0", "1", "3"]
answer: 2
explain: |
  3 行です。`SKIP LOCKED` が飛ばすのは **他のトランザクション** が押さえている行だけで、
  自分が押さえた行は飛ばしません。誰も押さえていなければ何も飛びません。
  1 人で試すと `SKIP LOCKED` は何も変えない、ということです。
  効き目を確かめたいときは、必ず 2 つの接続を使ってください。
```

## デッドロック

待つ相手が輪になると、誰も進めなくなります。これが **デッドロック** です。

**実験 7: 逆の順番で触る。**

1. **A** で `BEGIN;`、**B** で `BEGIN;`
2. **A** で `UPDATE lab.stock SET on_hand = on_hand - 1 WHERE film_id = 1;`
3. **B** で `UPDATE lab.stock SET on_hand = on_hand - 1 WHERE film_id = 2;`
4. **A** で `UPDATE lab.stock SET on_hand = on_hand - 1 WHERE film_id = 2;` … B を待ち始めます
5. すぐに **B** で `UPDATE lab.stock SET on_hand = on_hand - 1 WHERE film_id = 1;` … 輪ができます

1 秒ほどで片方が落とされます。

```
ERROR:  deadlock detected
DETAIL:  Process 38419 waits for ShareLock on transaction 2067; blocked by process 38417.
         Process 38417 waits for ShareLock on transaction 2068; blocked by process 38419.
HINT:  See server log for query details.
SQLSTATE: 40P01
```

6. 落とされなかった側の UPDATE は動き出します。両方 `ROLLBACK;` してください。

`DETAIL` に輪がそのまま書かれています。誰が誰を待っていたかが 2 行で分かるので、
デッドロックを調べるときはここを読んでください。

PostgreSQL は、**待ち始めてから** `deadlock_timeout`（既定 1 秒）が経つと、
待ちの輪ができていないかを調べます。輪を見つけたら、調べた本人が落ちて輪を壊します。
落とされた側は 40001 と同じく巻き戻すしかありません。どちらが落ちるかはアプリからは選べません。

落ちるのは「輪を最初に見つけた側」です。先に始めた側でも、後から来た側でもありません。
実験 7 で 4 番と 5 番を続けて打つと、先に待ち始めた **A** のタイマーが先に切れるので、A が落ちます。
5 番を 1 秒以上あけて打つと結果が変わります。A のタイマーは輪ができる前に切れてしまい、
そのときは輪が無いので A は待ち続けます。あとから待ちに入った B のタイマーで輪が見つかり、
今度は B が落ちます。実験を手で打つときはこちらになることもあります。
どちらが落ちたかは、エラーを受け取った側の画面で確かめてください。

避け方は 1 つです。**複数の行を触るとき、触る順番をシステム全体でそろえる。**
実験 7 は、A が 1 → 2、B が 2 → 1 の順で触ったから起きました。
どちらも film_id の小さい順に触ると決めておけば、輪はできません。
先に来た方が両方取り、後から来た方は最初の行で待つだけです。

もう 1 つ効くのは、トランザクションを短くすることです。
行を押さえている時間が短いほど、輪ができる隙も小さくなります。

```quiz
id: deadlock-app
type: choice
question: |
  本番のログに `SQLSTATE 40P01` が 1 日に数回出ています。まず手を打つべきことはどれですか。
choices:
  - 複数の行を更新する処理で、行を触る順番をそろえる
  - "`deadlock_timeout` を長くして検出されにくくする"
  - 分離レベルを `SERIALIZABLE` に上げる
  - "`lock_timeout` を 0 にして待ち続けるようにする"
answer: 0
explain: |
  デッドロックは「触る順番が食い違っていること」が原因なので、順番をそろえるのが直し方です。
  `deadlock_timeout` を長くしても輪は消えません。検出が遅れて、止まっている時間が延びるだけです。
  分離レベルを上げてもデッドロックは起きます。むしろ 40001 が増えます。
  待ち続ける設定にすると、輪になった接続は永遠に返ってきません。
  なお、40P01 を受け取ったアプリは 40001 と同じように、最初からやり直してかまいません。
```

## 待ちを観察する・長いトランザクションが有害な理由

止まっているシステムを前にしたとき、見る場所は 3 つです。

```sql
-- 1. 誰が誰を待っているか
SELECT pid, state, wait_event_type, wait_event,
       pg_blocking_pids(pid) AS blocked_by, left(query, 40) AS query
FROM pg_stat_activity
WHERE cardinality(pg_blocking_pids(pid)) > 0;

-- 2. どのロックが取れていないか（granted が false のもの。
--    行の順番待ちは locktype が transactionid になり、そのときは rel が空になる）
SELECT pid, locktype, relation::regclass AS rel, mode, granted
FROM pg_locks
WHERE NOT granted;

-- 3. 長く開いたままのトランザクションはないか
SELECT pid, state, clock_timestamp() - xact_start AS tx_age, left(query, 40) AS query
FROM pg_stat_activity
WHERE xact_start IS NOT NULL AND datname = current_database()
ORDER BY xact_start;
```

`pg_blocking_pids(pid)` は、そのプロセスを待たせている相手のプロセス番号を配列で返します。
自分で結合を書かなくてよいので、まずこれを使ってください。

3 番目で `state` が `idle in transaction` の行が見つかったら、そこを疑います。
`BEGIN` したまま次の文が来ない接続です。
アプリが例外を投げた後に `COMMIT` も `ROLLBACK` もしていない、という形でよく起きます。

放置されたトランザクションは、そこまでに取ったロックを握ったままなので他人を止めます。
読み取りしかしていなくても表へのロックは握っているので、さきほど見たとおり `ALTER TABLE` は止まります。

それだけではありません。**条件がそろうと VACUUM の仕事まで止めます。**
止めるのは、次のどちらかに当てはまる接続です。

- 分離レベルが `REPEATABLE READ` 以上で、スナップショットを握ったままの接続
- すでに 1 行でも書き込んでいて、自分のトランザクション番号を持っている接続

どちらでもない接続、つまり既定の `READ COMMITTED` で読み取りしかしていない接続は、
文が終わるたびにスナップショットを手放すので、VACUUM を止めません。
見分けるのは `pg_stat_activity` の `backend_xmin` と `backend_xid` です。
前者が「この接続がどこまで古い版を必要としているか」、後者が「この接続が書き込みを始めたか」を表します。
両方が空なら、その接続は VACUUM を止めていません。

実際に測ってみます。1000 行の表を全行更新して、古い版を 1000 個作り、
`REPEATABLE READ` で開いたままの接続がある状態とない状態で `VACUUM (VERBOSE)` を流しました。

```
-- REPEATABLE READ のトランザクションが開いている間
tuples: 0 removed, 2000 remain, 1000 are dead but not yet removable

-- そのトランザクションが COMMIT した後
tuples: 1000 removed, 1000 remain, 0 are dead but not yet removable
```

`dead but not yet removable` が、片付けられなかった古い版です。
開いているトランザクションがまだ古い版を見ているかもしれないので、消せません。
放置が長いほど古い版がたまり、表とインデックスが膨らみ、全体が少しずつ遅くなります。

対策は 3 つです。

- トランザクションを短くする。人間の入力を待つ間にトランザクションを開いたままにしない
- アプリの例外処理で必ず `ROLLBACK` する
- `idle_in_transaction_session_timeout` を設定し、放置された接続を DB 側から切る

この環境の 2 つの接続の画面は、10 分使われなかった接続を自動で解放します。
実験を途中でやめても大丈夫なのはそのためです。
`VACUUM` と表の膨らみについては第 14 章でくわしく扱います。

呼び出されるたびにこの 3 つを打ち直すのは無駄です。`CREATE VIEW 名前 AS SELECT ...` と書くと、
問い合わせに名前が付いて、表と同じように `SELECT` できるようになります。
結果が保存されるわけではありません。呼ぶたびに中の `SELECT` がそのまま走ります。
ビューそのものは第 12 章の題材なので、ここではこの 1 行の形だけ使います。

```quiz
id: find-waiters
type: sql
question: |
  いまロック待ちで止まっている接続について、そのプロセス番号 (`pid`) と、
  待たせている相手の番号の配列を、この 2 列で出す SQL を書いてください。
  待っていない接続は出さないようにします。
starter: |
  SELECT pid
  FROM pg_stat_activity;
solution: SELECT pid, pg_blocking_pids(pid) AS blocked_by FROM pg_stat_activity WHERE cardinality(pg_blocking_pids(pid)) > 0;
explain: |
  `SELECT pid, pg_blocking_pids(pid) FROM pg_stat_activity WHERE cardinality(pg_blocking_pids(pid)) > 0;` です。
  `pg_blocking_pids(pid)` は待たせている相手の配列を返すので、
  同じ式を `SELECT` で出しつつ、`WHERE` で長さが 0 より大きい行だけを残します。
  `array_length(pg_blocking_pids(pid), 1) IS NOT NULL` でも同じ意味になります。
  いま誰も待っていなければ 0 行が返ります。それが正常な状態です。
```

```quiz
id: idle-in-transaction
type: multi
question: |
  `pg_stat_activity` に `state` が `idle in transaction` の接続が 30 分前から居座っています。
  この接続が原因で起こりうることをすべて選んでください。
choices:
  - 同じ行を更新しようとした接続が待たされる
  - VACUUM が古い行の版を片付けられない
  - この接続が持っているロックが 30 分で自動的に外れる
  - この接続が握っていた分だけ表とインデックスが膨らみ続ける
answer: [0, 1, 3]
explain: |
  開いたままのトランザクションはロックを握り続けるので、待ちが起きます。
  古い版を回収させないこともあり、そうなると表は膨らみます。
  ただし VACUUM が止まるのは、その接続が `REPEATABLE READ` 以上でスナップショットを握っているか、
  すでに書き込んでいるときです。`backend_xmin` と `backend_xid` が両方とも空なら止めていません。
  3 番目だけが誤りです。PostgreSQL は時間が経ってもロックを外しません。
  外したければ `idle_in_transaction_session_timeout` を設定して接続ごと切るか、
  `pg_terminate_backend(pid)` で落とします。
```
