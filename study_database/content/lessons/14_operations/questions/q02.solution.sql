-- チェックポイントの統計は PostgreSQL 17 から pg_stat_checkpointer に分かれた。
-- num_requested の割合が高いときは max_wal_size を疑う。
SELECT num_timed,
       num_requested,
       round(100.0 * num_requested / (num_timed + num_requested), 1) AS requested_pct
FROM pg_stat_checkpointer;
