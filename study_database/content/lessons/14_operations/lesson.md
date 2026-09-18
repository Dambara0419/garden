---
title: 運用の基礎
summary: バックアップ・WAL・VACUUM・監視・パーティション・設定という、データベースを持つ側の仕事を一通り身に付ける
docs:
  - title: 25.1. SQL Dump
    url: https://www.postgresql.org/docs/18/backup-dump.html
  - title: 28.3. Write-Ahead Logging (WAL)
    url: https://www.postgresql.org/docs/18/wal-intro.html
  - title: 24.1. Routine Vacuuming
    url: https://www.postgresql.org/docs/18/routine-vacuuming.html
  - title: 27.2. The Cumulative Statistics System
    url: https://www.postgresql.org/docs/18/monitoring-stats.html
---

ここまでの章は、データベースを**使う側**の話でした。この章は**持つ側**の話です。

自分のサービスにデータベースを 1 台置くと、次の 4 つが自分の仕事になります。

- 消えたときに戻せるか（バックアップ）
- 落ちたときに壊れていないか（WAL）
- ほうっておいてディスクが増え続けないか（VACUUM）
- 遅くなったとき、何が起きているか見えるか（監視）

覚えるのは数字ではなく、**何を打つと何が見えるか** です。
この章に載せた値のうち累計や瞬間の姿を表すものは **手元では違う数になります。** 自分で打って確かめてください。

実験は [Playground](http://localhost:5173/playground) かターミナル（`make sql` / `make psql`）でやります。
演習画面の SQL は必ず巻き戻されるので、`VACUUM` のようにトランザクションの中で実行できないコマンドは動きません。

## 壊れても戻せるようにする

データが消えたとき、どこまで戻せるかは **バックアップを取った時点で決まって** います。まず 1 回取ります。

```
make backup
```

```
docker compose exec -T db pg_dump -U postgres -d study -Fc > db/backup.dump
-rw-r--r--  1 you  staff   4.5M  db/backup.dump
```

`pg_dump` が取るのは **論理バックアップ** です。ファイルのコピーではなく
「この表をこう作って、この行を入れる」という手順に書き直して出すので、別のマシン、別のバージョンにも戻せます。
`-Fc` を付けるとカスタム形式、付けないと平文の SQL になります。

| 形式 | この DB での大きさ | 戻し方 |
|---|---|---|
| カスタム（`-Fc`） | 4,646,315 バイト | `pg_restore` |
| 平文 | 13,249,682 バイト | `psql -f x.sql` |

カスタム形式は圧縮されるうえに **目次を持ちます** （`ls -lh` の `4.5M` は 1024 単位の表示で、同じファイルです）。

```
docker compose exec -T db pg_dump -U postgres -d study -Fc -f /tmp/study.dump
docker compose exec -T db pg_restore -l /tmp/study.dump
```

```
;     TOC Entries: 617
...
13; 2615 18238 SCHEMA - app postgres
14; 2615 18239 SCHEMA - lab postgres
```

目次があるので `pg_restore -t film` のように **必要な分だけ戻せます** 。平文は自分で切り出すしかありません。

### 戻して初めてバックアップです

```
docker compose exec -T db createdb -U postgres restore_check
docker compose exec -T db pg_restore -U postgres -d restore_check /tmp/study.dump
docker compose exec -T db psql -U postgres -d restore_check -c "SELECT count(*) FROM film;"
docker compose exec -T db dropdb -U postgres restore_check
```

`film` が 1000 行そろえば成功です。**取れているだけで安心しないでください。**
障害でいちばん多いのは「毎晩取れていたが、戻したことが一度も無かった」という形です。

### ダンプに入らないもの

`pg_dump` が出すのは **データベース 1 つ分** です。ロール（ユーザー）はクラスタ全体のものなので入りません。
一覧は `pg_roles` にあり、`rolcanlogin` が接続に使えるか、`rolsuper` がスーパーユーザーかを表します。

```sql
SELECT rolname, rolcanlogin, rolsuper FROM pg_roles ORDER BY rolname;
```

ロールを出すのは `pg_dumpall --globals-only` です。毎晩これと、データベースごとの `pg_dump -Fc` の 2 本立てにします。
ロールだけ消えると、戻したデータに誰も入れません。

物理バックアップ（`pg_basebackup`）とその後の WAL を足すと **PITR（時点復旧）** ができ、
誤って `DELETE` した直前に戻せます。これには `archive_mode = on` が要ります。この環境は `off` です。

```quiz
id: dump-not-included
type: choice
question: |
  `pg_dump -Fc -d study` で取ったダンプを、まっさらな PostgreSQL に `pg_restore` しました。
  戻ってこないものはどれですか。
choices:
  - ログインに使うロール（ユーザー）
  - 表に張った索引
  - ビューの定義
  - 表の外部キー制約
answer: 0
explain: |
  ロールはデータベースではなくクラスタ全体に属するので、`pg_dump` には入りません。
  `pg_dumpall --globals-only` で別に取ります。
  索引・ビュー・制約はそのデータベースの定義なのでダンプに入り、`pg_restore` で戻ります。
  戻した直後に「権限が無い」と言われる事故は、たいていロールを忘れたときに起きます。
```

```quiz
id: logical-backup-facts
type: multi
question: |
  `pg_dump` が取る論理バックアップについて、正しいものをすべて選んでください。
choices:
  - 別のバージョンの PostgreSQL にも戻せる
  - カスタム形式なら表を選んで戻せる
  - 取っている間、他の接続の更新は止まる
  - 100 GB 級では戻すのに何時間もかかることがある
answer: [0, 1, 3]
explain: |
  3 番目だけが誤りです。`pg_dump` は MVCC のスナップショットを 1 つ取って読むので、
  取っている間も他の接続は普通に更新できます（第 10 章）。
  ただし長時間のダンプは長いトランザクションそのものなので、その間 `VACUUM` が
  古い版を片付けられなくなります。復元が遅いのは、入れ直したあとに索引を全部作り直すためです。
```

## 落ちても壊れない仕組み — WAL

サーバーの電源が突然落ちても、PostgreSQL は次の起動で壊れずに立ち上がります。**WAL** のおかげです。
WAL は Write-Ahead Log、先行書き込みログ。規則は 1 行です。

**データファイルを書き換える前に、「何をどう変えるか」を WAL に書いて、ディスクに届かせる。**

`COMMIT` が返る時点で確実なのは、データファイルではなく **WAL がディスクに届いたこと** です。
起動時は最後のチェックポイント以降の WAL を読み直してやり直します。これがクラッシュリカバリです。
ただしこれは `synchronous_commit` が既定の `on` のときの話です。`off` にすると `COMMIT` は書き出しを待たずに返り、
落ちたとき直前の数百ミリ秒分が消えます。設定 1 つで外れる保証です。

速いのは WAL が **末尾に追記するだけ** だからです。書いた量は LSN の差で測れます。

```sql
CREATE TABLE lab.wal_demo AS
SELECT g AS id, repeat('x', 100) AS body FROM generate_series(1, 1000) g;

SELECT pg_current_wal_lsn();                      -- 0/1D7BB1E0 が返った

UPDATE lab.wal_demo SET body = repeat('y', 100);

SELECT pg_size_pretty(pg_wal_lsn_diff(pg_current_wal_lsn(), '0/1D7BB1E0'));   -- 242 kB

DROP TABLE lab.wal_demo;
```

1000 行の書き換えで 242 kB でした。実物のファイルは `pg_ls_waldir()`、累計は `pg_stat_wal` で見えます。

```sql
SELECT count(*) AS files, pg_size_pretty(sum(size)) AS total FROM pg_ls_waldir();
```

16 MB 単位のファイルで、この環境では 9 本・144 MB でした。データ本体は 38 MB です。
**WAL はデータ本体より大きくなりえます。**

### チェックポイント

WAL が無限に増えないのは、ときどき **チェックポイント** が走るからです。
その時点までの変更を書き出せば、それより前の WAL は復旧に要らなくなります。走る条件は 2 つです。

```sql
SHOW checkpoint_timeout;   -- 5min   … 前回から 5 分たった
SHOW max_wal_size;         -- 1GB    … 前回から WAL が 1 GB 増えた

SELECT num_timed, num_requested FROM pg_stat_checkpointer;
```

`num_timed` は時間で来たもの、`num_requested` は WAL が増えすぎて呼ばれたものです。
**`num_requested` の割合が高いときは `max_wal_size` が小さすぎます。**
この統計は PostgreSQL 17 で `pg_stat_bgwriter` から移りました。古い記事どおりに打つと「そんな列は無い」と言われます。

```quiz
id: wal-why-first
type: choice
question: |
  PostgreSQL が「データファイルより先に WAL を書く」のはなぜですか。
choices:
  - 途中で電源が落ちても、WAL を読み直せばやりかけの変更をやり直せるから
  - WAL に書けばデータファイルへの書き込みが要らなくなるから
  - WAL の方がデータファイルより圧縮率が高いから
  - WAL に書くと他の接続から見えるようになるから
answer: 0
explain: |
  WAL は復旧のための記録です。`COMMIT` の時点で確実になっているのは WAL だけで、
  データファイルへの反映は後からチェックポイントがまとめてやります。
  だから 2 番目は違います。データファイルにはいずれ必ず書きます。
  他の接続から見えるかどうかを決めるのは WAL ではなくコミットの可視性（第 10 章）です。
```

```quiz
id: predict-wal-segment
type: predict
sql: SHOW wal_segment_size;
question: |
  WAL は決まった大きさのファイルに区切って書かれ、古いものは使い回されます。
  このサーバーの WAL ファイル 1 本の大きさはいくつでしょうか。
choices: ["1MB", "8MB", "16MB", "64MB"]
answer: 2
explain: |
  16MB です。既定値で、`pg_ls_waldir()` に並んでいるのがその実物です。
  本数はチェックポイントのたびに増えたり減ったりするので、合計は打つたびに変わります。
  それでもデータ本体より大きいことは珍しくありません。ディスクの見積もりには WAL の分も足してください。
```

## 古い版を片付ける — VACUUM

`UPDATE` は行を **上書きしません** （第 10 章）。古い版を残して新しい版を足すので、ファイルは増え続けます。

```sql
CREATE TABLE lab.ops_demo AS
SELECT g AS id, repeat('x', 100) AS body FROM generate_series(1, 50000) g;

SELECT pg_size_pretty(pg_table_size('lab.ops_demo'));   -- 7176 kB

UPDATE lab.ops_demo SET body = repeat('y', 100);

SELECT pg_size_pretty(pg_table_size('lab.ops_demo'));   -- 14 MB
```

1 回書き換えただけで 2 倍です。見える行は 5 万行のままで、中には 10 万行分の版が入っています。
増えた分は `pg_stat_user_tables.n_dead_tup` に **死んだ行** として数えられ、たまるほど走査が遅くなります。

### VACUUM が返す場所、返さない場所

```sql
VACUUM (VERBOSE) lab.ops_demo;   -- tuples: 50000 removed, 50000 remain

SELECT pg_size_pretty(pg_table_size('lab.ops_demo'));   -- 14 MB のまま
```

死んだ行は消えたのに、ファイルは縮みません。
**`VACUUM` の仕事は、空いた場所に「再利用してよい」と印を付けることです。**
次の書き込みがその空きを使うので、表はある大きさで止まります。
ただし **末尾のページがまるごと空いたときは、切り詰めて OS に返します。**

```sql
DELETE FROM lab.ops_demo WHERE id > 1000;
VACUUM lab.ops_demo;

SELECT pg_size_pretty(pg_table_size('lab.ops_demo'));   -- 7344 kB
```

14 MB が 7344 kB になりました。末尾に並んでいた分は切り詰められ、真ん中（古い版が空けた前半）は返りません。
**縮むかどうかは空きの場所で決まります。** 作った直後の表なら 7176 kB が 184 kB まで落ちます。
切り詰めの一瞬だけ ACCESS EXCLUSIVE ロックを取ります。

真ん中まで詰めたいときは `VACUUM FULL` です。必ず縮みますが、終わるまで ACCESS EXCLUSIVE ロックを持ち
（`SELECT` すら待たされます）、新旧 2 つ分の容量が要ります。本番では計画停止の中だけにしてください。

### autovacuum

普段は **autovacuum** が自動で走ります。境目は行数から決まります。

```
しきい値 = Minimum(autovacuum_vacuum_max_threshold,
                   autovacuum_vacuum_threshold + autovacuum_vacuum_scale_factor × pg_class.reltuples)
```

この環境では順に 1 億・50・0.2 で、`rental`（51805 行）なら 10411 行、`film`（1000 行）なら 250 行が境目です。
数えるのは `pg_class.reltuples`（プランナの推定行数）で、`n_live_tup` ではありません。
**大きい表ほど境目が甘くなります** が、PostgreSQL 18 の `Minimum` により 1 億行で頭打ちです。
記録は `last_autovacuum` に残り、NULL のまま `n_dead_tup` が大きい表が調べる相手です。

```quiz
id: predict-update-doubles
type: predict
sql: |
  CREATE TEMP TABLE vac_demo AS
  SELECT g AS id, repeat('x', 60) AS body FROM generate_series(1, 10000) g;
  UPDATE vac_demo SET body = repeat('y', 60);
  SELECT pg_size_pretty(pg_table_size('vac_demo'));
question: |
  1 万行の表を作った直後の大きさは 1032 kB でした。
  そのあと全行を 1 回 `UPDATE` すると、ファイルの大きさはいくつになるでしょうか。
choices: ["1032 kB", "2040 kB", "0 bytes", "516 kB"]
answer: 1
explain: |
  2040 kB、ほぼ 2 倍です。古い版が残り、新しい版が後ろに足されるからです。
  1032 kB は「同じ場所を書き換える」と考えたときの答えですが、PostgreSQL は上書きしません。
  見える行数は 1 万行のままなので、`SELECT count(*)` では気づけません。
  気づけるのは `pg_table_size` と `pg_stat_user_tables.n_dead_tup` です。
```

```quiz
id: vacuum-vs-full
type: multi
question: |
  `VACUUM` と `VACUUM FULL` の違いについて、正しいものをすべて選んでください。
choices:
  - "`VACUUM` は空いた場所に印を付け、次の書き込みで再利用できるようにする"
  - "`VACUUM` でも、末尾のページがまるごと空けばそこは OS に返る"
  - "`VACUUM FULL` の間もその表を `SELECT` できる"
  - "`VACUUM FULL` は作り直しの間、新旧 2 つ分の容量を使う"
answer: [0, 1, 3]
explain: |
  3 番目だけが誤りです。`VACUUM FULL` は終わるまで ACCESS EXCLUSIVE ロックを持つので、
  その表への `SELECT` も待たされます。普段の `VACUUM` はロックが弱く、読み書きと同時に走れます
  （末尾を切り詰める一瞬だけは例外で、そこでも ACCESS EXCLUSIVE を取ります）。
  「ディスクが減らないから `VACUUM FULL`」と決める前に、空きが末尾にあるのか真ん中にあるのかを見てください。
```

## トランザクション ID の周回と freeze

`VACUUM` にはもう 1 つ、放っておくとデータベースが止まる仕事があります。

第 10 章で見た `xmin` は **トランザクション ID（XID）** です。32 ビットなので約 42 億で使い切って 0 に戻ります。
これが **周回（wraparound）** です。よく出てくる 21 億（2 の 31 乗）は別の数で、
ある XID から見て **「過去」に見える範囲** の広さです。
XID の比較は「自分より前か後か」の相対判定なので、周回すると
**大昔にコミットされた行が「未来のトランザクションが作った行」に見え、消えたように見えます。**

防ぐのが **freeze** です。全員から見えると決まった行に印を付け、XID の比較から外します（これも `VACUUM` の仕事）。
どこまで凍結できたかは `datfrozenxid`、今までの距離が `age()` です。

```sql
SELECT datname, age(datfrozenxid) AS xid_age FROM pg_database ORDER BY xid_age DESC;
```

この環境はまだ数千です。
`age` が `autovacuum_freeze_max_age`（既定 2 億）を超えた表には、**`autovacuum` を `off` にしていても**
強制的に凍結のための VACUUM が走ります。それでも追いつかず、周回まで残り 300 万を切ると、
PostgreSQL は **新しい書き込みを全部拒否して停止します** 。

### 何が余裕を食いつぶすか

原因はほとんど 3 つ、**長いトランザクション**（第 10 章）・**放置されたレプリケーションスロット**・
**`COMMIT PREPARED` されていない準備済みトランザクション** です。
どれも「古い地点を握ったまま帰った」形で、誰が握っているかはここに出ます。

```sql
SELECT pid, state, age(backend_xmin) AS xmin_age,
       clock_timestamp() - xact_start AS tx_age
FROM pg_stat_activity
WHERE backend_xmin IS NOT NULL
ORDER BY age(backend_xmin) DESC;
```

`xmin_age` がいちばん大きい接続が、いちばん古い地点を握っています。
`ORDER BY backend_xmin` とは書けません。XID には大小比較の演算子が無く、
`could not identify an ordering operator for type xid` と怒られます。必ず `age()` を通します。

```quiz
id: wraparound-facts
type: multi
question: |
  トランザクション ID の周回について、正しいものをすべて選んでください。
choices:
  - 周回すると、古い行が見えなくなることがある
  - freeze は「全員から見える」と決まった行を XID の比較から外す
  - autovacuum を off にしておけば、凍結のための VACUUM も走らない
  - 長いトランザクションを放置すると、凍結が進まなくなる
answer: [0, 1, 3]
explain: |
  3 番目だけが誤りです。`age` が `autovacuum_freeze_max_age`（既定 2 億）を超えた表には、
  `autovacuum` が `off` でも強制的に走ります。止めようがない、というのが PostgreSQL の設計です。
  そこまで行く前に手を打つのが運用の仕事で、見る場所は `age(datfrozenxid)` と
  `pg_stat_activity.backend_xmin` の 2 つです。
```

## いま何が起きているかを見る

障害のとき、どこを見るかを決めておくのが監視です。まず接続 1 本ずつの `pg_stat_activity` から。

```sql
SELECT pid, state, wait_event_type, left(query, 40) AS query
FROM pg_stat_activity
WHERE backend_type = 'client backend' AND datname = current_database()
ORDER BY pid;
```

`backend_type = 'client backend'` が要ります。付けないと裏方のプロセスも出ます。
`state` が `idle in transaction` の行は第 10 章の犯人です。
`pg_cancel_backend(pid)` は実行中の **問い合わせだけ** を中止し、`pg_terminate_backend(pid)` は **接続ごと** 切ります。
まず cancel、止まらないときだけ terminate。
ただし **他人の接続に打つにはスーパーユーザーか `pg_signal_backend` ロールが要ります。**

### 累計の読み方

```sql
SELECT numbackends, xact_commit, xact_rollback,
       round(100.0 * blks_hit / (blks_hit + blks_read), 2) AS cache_hit_pct,
       temp_files, pg_size_pretty(temp_bytes) AS temp_size, deadlocks
FROM pg_stat_database
WHERE datname = current_database();
```

見どころはキャッシュヒット率（99 % 以上が目安）と一時ファイルの回数です（最後の節）。
`numbackends` 以外は **累計** で、起点は `stats_reset` 列に出ます。`pg_stat_reset()` で 0 に戻せますが、表ごとの
`n_dead_tup` まで 0 になり autovacuum の判断が狂うので、**本番では気軽に打たないでください。**
差を見たいなら 2 回取って引きます。ただし癖があります。

```sql
BEGIN;
SELECT xact_commit FROM pg_stat_database WHERE datname = 'study';
-- 別の接続に何度もコミットさせてから、もう一度読む
SELECT xact_commit FROM pg_stat_database WHERE datname = 'study';   -- さっきと同じ値
COMMIT;
```

**1 つのトランザクションの中では、統計は最初に読んだ値で固定されます** （`stats_fetch_consistency` が `cache`）。
区切らずに 2 回読むと、いつまでも 0 のままです。

### 遅いものを後から追う

「昨日の夜、一瞬だけ重かった」に答えるのはログです（`make logs`）。
この環境は 0.5 秒を超えた文を残します（`log_min_duration_statement`）。

```
studydb-db  | 2026-09-18 15:25:22.474 UTC [43056] LOG:  duration: 1537.507 ms  statement: SELECT count(*) FROM generate_series(1, 20000000);
```

ログに残るのは「遅かったその 1 回」だけです。1 回 5 ミリ秒を 1 秒に 1000 回は網にかかりません。
積み上げは `pg_stat_statements` で見ます（第 11 章）。

```sql
SELECT calls, round(total_exec_time::numeric, 1) AS total_ms, left(query, 50) AS query
FROM pg_stat_statements
ORDER BY total_exec_time DESC
LIMIT 5;
```

定数は `$1` にまとめられるので、種類ごとの合計が分かります。
**平均ではなく合計** で並べ、重いものを `EXPLAIN` にかけるまでが手順です。

```quiz
id: monitoring-views
type: multi
question: |
  「1 分前から特定の表への `UPDATE` が固まっている」という報告が来ました。
  原因を突き止めるのに役立つビュー・関数をすべて選んでください。
choices:
  - "`pg_stat_activity` で `state` と `wait_event_type` を見る"
  - "`pg_blocking_pids(pid)` で誰に待たされているかを見る"
  - "`pg_stat_user_tables` でその表の `n_dead_tup` を見る"
  - "`pg_stat_database` で `deadlocks` が増えていないか見る"
answer: [0, 1]
explain: |
  待ちを追うのは `pg_stat_activity` と `pg_blocking_pids` です（第 10 章）。
  デッドロックは `deadlock_timeout`（既定 1 秒）でどちらかが中断されるので、1 分固まる原因にはなりません。
  増えていたら別の事故が起きた記録であって、いま止まっている理由ではありません。
  死んだ行の数も、全体が少しずつ遅くなる話であって、1 分固まる形にはなりません。
```

```quiz
id: log-vs-statements
type: choice
question: |
  「1 回 3 ミリ秒だが、1 日に 500 万回呼ばれている問い合わせ」があります。
  合計では 1 日 4 時間分の CPU を使っています。これを見つけられるのはどれですか。
choices:
  - "`pg_stat_statements` を合計時間の大きい順に見る"
  - "`log_min_duration_statement = 500` のログを読む"
  - "`pg_stat_activity` を何度も眺める"
  - "`pg_stat_database` の `xact_commit` を見る"
answer: 0
explain: |
  1 回 3 ミリ秒ではログの 500 ミリ秒の網に一度もかかりません。ログでは見つけられません。
  `pg_stat_activity` は瞬間の姿なので、短い問い合わせはほぼ映りません。
  `xact_commit` はコミット数の合計で、どの問い合わせが重いかは分かりません。
  合計で積み上がるものを見つけられるのは `pg_stat_statements` だけです。
```

## 大きな表を分ける — パーティション

この DB の `payment` は、実は 1 つの表ではありません。月ごとに分かれた **パーティションテーブル** です。

```sql
SELECT count(*) AS partitions FROM pg_partition_tree('payment') WHERE isleaf;   -- 55
```

2022 年 1 月から 2026 年 7 月までの 55 か月分、`payment_p2022_01` から `payment_p2026_07` までの子表に
分かれています。それでも `SELECT ... FROM payment` と書けば全部まとめて見えます。
どの子表から来た行かは、どの表にもある隠し列 `tableoid` で分かります。

### 枝刈り — これが目的

```sql
EXPLAIN (ANALYZE, BUFFERS, COSTS OFF, TIMING OFF)
SELECT sum(amount) FROM payment
WHERE payment_date >= '2026-03-01' AND payment_date < '2026-04-01';
```

```
 Aggregate (actual rows=1.00 loops=1)
   Buffers: shared hit=14
   ->  Seq Scan on payment_p2026_03 payment (actual rows=803.00 loops=1)
```

55 個のうち `payment_p2026_03` **1 つしか出てきません** 。読んだのは 14 ページだけです。
これが **パーティション枝刈り（partition pruning）** です。
ところが、同じ結果になる書き方でも効かないことがあります。

```sql
WHERE to_char(payment_date, 'YYYY-MM') = '2026-03'
```

こう書くと `Append` の下に 55 個の `Seq Scan` が並び、読むページが 14 から 636 に増えます。
列を関数で包むと、プランナが値の範囲を判断できないからです（第 11 章）。
パーティションキーは必ず **裸のまま** 条件に書いてください。

### 親には行が入らない

**親の `payment` はファイルを持ちません。** 行は全部子表にあるので `pg_total_relation_size('payment')` は
0 バイトで、木をたどって合計すると 13 MB です。容量を調べて「`payment` は 0 バイトだ」と報告する事故が起きます。
`pg_stat_user_tables` も同じで、`public` の表は 16 個なのに 72 行返ります。

分けて効くのは **古い分をまるごと捨てる** ときです。「3 年より前の支払いを消す」が
`DROP TABLE payment_p2022_01` で一瞬で終わります。逆に数百万行くらいなら索引で足りますし、
キーを含まない検索が中心なら毎回 55 個を読みます。**行数ではなく「捨て方」で決めてください。**

```quiz
id: predict-partition-parent-size
type: predict
sql: SELECT pg_size_pretty(pg_total_relation_size('payment'));
question: |
  `payment` には 51061 行入っていて、子表を全部足すと 13 MB あります。
  では `pg_total_relation_size('payment')` は何を返すでしょうか。
choices: ["13 MB", "0 bytes", "240 kB", "38 MB"]
answer: 1
explain: |
  `0 bytes` です。親のパーティションテーブルはファイルを持たず、行は全部子表にあります。
  13 MB を知りたければ `pg_partition_tree('payment')` の全行を合計します。
  容量調査でこれを知らないと、いちばん大きい表を見落とします。
  `n_live_tup` も同じで、親の `payment` は 0 です。
```

```quiz
id: predict-stat-table-count
type: predict
sql: SELECT count(*) FROM pg_stat_user_tables WHERE schemaname = 'public';
question: |
  `public` スキーマにある表は `film` や `rental` など 16 個です。
  `pg_stat_user_tables` を `public` で絞ると何行返るでしょうか。
choices: ["16", "17", "55", "72"]
answer: 3
explain: |
  72 行です。`payment` の子表 55 個がそれぞれ 1 行として数えられ、
  さらにマテリアライズドビュー `rental_by_category` が 1 行加わります。16 + 55 + 1 = 72 です。
  表ごとの統計を見るときは、パーティションテーブルが子の数だけ行を増やすことを覚えておいてください。
```

## 設定を読む

最後に、この DB の設定を読みます。`SHOW` で 1 つずつ、`pg_settings` なら条件付きで見られます。

```sql
SELECT name, setting, unit, context
FROM pg_settings
WHERE name IN ('shared_buffers', 'work_mem', 'maintenance_work_mem', 'max_connections')
ORDER BY name;
```

```
         name         | setting | unit |  context
----------------------+---------+------+------------
 maintenance_work_mem | 65536   | kB   | user
 max_connections      | 100     |      | postmaster
 shared_buffers       | 16384   | 8kB  | postmaster
 work_mem             | 4096    | kB   | user
```

`setting` は **生の数値** で、単位は `unit` 列にあります。`shared_buffers` の 16384 は 8 kB 単位なので 128 MB です。
`context` は「いつ変えられるか」です。`user` はその場で、`postmaster` は **サーバーの再起動が要ります** 。
設定ファイルを直しただけでは効きません。

| 設定 | この環境 | 何に効くか |
|---|---|---|
| `shared_buffers` | 128MB | ページのキャッシュ。全接続で共有する |
| `work_mem` | 4MB | **ソートやハッシュ 1 つあたり** に使ってよい上限 |
| `maintenance_work_mem` | 64MB | VACUUM・CREATE INDEX が使う作業領域 |

いちばん誤解されるのが `work_mem` です。接続ごとでも問い合わせごとでもなく、
**ソートやハッシュ 1 つごと** の上限で、`Sort` が 3 つあれば 3 つ分使います。
だから `max_connections × work_mem` = 100 × 4 MB = 400 MB は **上限ではなく出発点の見積もり** です。

収まらないソートは一時ファイルに落ち、`pg_stat_database.temp_files` が増えます。
**増えているなら `work_mem` を上げる候補です。** ただし全体を上げるとメモリが尽きるので、
重いバッチだけその接続で上げます。

### 接続と拡張

PostgreSQL は **接続 1 本につき OS のプロセスを 1 つ** 作ります。
数百本つなぐと苦しいので、`max_connections` を上げるのは最後の手段です。
先にアプリ側で接続を使い回し（第 13 章の `Pool`）、足りなければ **PgBouncer** のようなプーラーを前に置きます。

機能は拡張として足せます。`make psql` で `\dx` を打つと 5 つ並びます。
`pg_stat_statements` だけは `CREATE EXTENSION` に加えて **起動時に読み込む設定**
（`shared_preload_libraries`）が要る、再起動が要る設定の典型例です。

**覚えるのは値ではなく、見る場所です。**

```quiz
id: work-mem-scope
type: choice
question: |
  `work_mem = 4MB`、`max_connections = 100` のサーバーがあります。
  `work_mem` の意味として正しいものはどれですか。
choices:
  - ソートやハッシュ 1 つあたりの上限なので、合計は 400 MB を超えることもある
  - サーバー全体で 4 MB までしか使わない
  - 1 接続あたり 4 MB なので、最大でもちょうど 400 MB になる
  - 共有バッファのうち 4 MB がソート用に確保される
answer: 0
explain: |
  `work_mem` は問い合わせの中のソートやハッシュ **1 つごと** の上限です。
  1 つの問い合わせに `Sort` が 3 つあれば 3 つ分使うので、`max_connections × work_mem` の 400 MB は
  上限ではなく出発点の見積もりです。だから 3 番目は誤りです。
  共有バッファ（`shared_buffers`）とは別に、接続ごとに確保されるメモリです。
  この上限を超えたソートは一時ファイルに落ち、`pg_stat_database.temp_files` が増えます。
```
