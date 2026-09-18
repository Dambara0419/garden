-- 予定時刻と優先度を持つ仕事の行列。
-- run_after は「この時刻を過ぎてから実行してよい」という意味。
-- priority は数が小さいほど急ぎ。
DROP TABLE IF EXISTS lab.task CASCADE;

CREATE TABLE lab.task (
    task_id   integer PRIMARY KEY,
    title     text    NOT NULL,
    priority  integer NOT NULL,
    run_after timestamptz NOT NULL,
    status    text    NOT NULL
);

INSERT INTO lab.task (task_id, title, priority, run_after, status) VALUES
    (1, '日報の送信',     1, now() - interval '2 hours',    'done'),
    (2, '棚卸し表の作成', 3, now() - interval '1 hour',     'queued'),
    (3, '督促メール',     1, now() + interval '1 hour',     'queued'),
    (4, '会員証の再発行', 2, now() - interval '10 minutes', 'queued'),
    (5, '売上の集計',     2, now() - interval '5 minutes',  'queued'),
    (6, 'バックアップ',   2, now() - interval '30 minutes', 'queued'),
    (7, '延滞の通知',     2, now() - interval '20 minutes', 'queued');

-- ここから下は採点用。学習者が実行した UPDATE の文そのものを控える。
--
-- SKIP LOCKED が効いているかどうかは、行を押さえたまま待っている接続がもう 1 本ないと再現できない。
-- 採点は 1 本の接続の中で完結してしまうので、代わりに「書かれた文にその指定があるか」を見る。
DROP TABLE IF EXISTS lab.submitted_sql;

CREATE TABLE lab.submitted_sql (seq serial PRIMARY KEY, sql text NOT NULL);

CREATE OR REPLACE FUNCTION lab.record_submitted_sql() RETURNS trigger AS $$
BEGIN
    INSERT INTO lab.submitted_sql (sql) VALUES (current_query());
    RETURN NULL;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER task_record
    AFTER UPDATE ON lab.task
    FOR EACH STATEMENT EXECUTE FUNCTION lab.record_submitted_sql();
