-- 待たされている接続と、その相手。呼び出されたときに最初に見る一覧。
CREATE VIEW lab.lock_wait AS
SELECT pid                       AS waiter_pid,
       (pg_blocking_pids(pid))[1] AS blocker_pid,
       query                     AS waiter_query
FROM pg_stat_activity
WHERE cardinality(pg_blocking_pids(pid)) > 0;
