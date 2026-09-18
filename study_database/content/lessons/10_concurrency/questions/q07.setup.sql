-- 督促メールの送信待ち行列。ワーカーが何人も同時に取りに来る。
DROP TABLE IF EXISTS lab.mail_queue CASCADE;

CREATE TABLE lab.mail_queue (
    job_id      integer PRIMARY KEY,
    customer_id integer NOT NULL,
    status      text    NOT NULL,
    picked_at   timestamptz
);

INSERT INTO lab.mail_queue (job_id, customer_id, status, picked_at) VALUES
    (1, 130, 'done',   now()),
    (2, 459, 'done',   now()),
    (3,  12, 'queued', NULL),
    (4,  88, 'queued', NULL),
    (5, 501, 'queued', NULL);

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

CREATE TRIGGER mail_queue_record
    AFTER UPDATE ON lab.mail_queue
    FOR EACH STATEMENT EXECUTE FUNCTION lab.record_submitted_sql();
