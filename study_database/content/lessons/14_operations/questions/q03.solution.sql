-- autovacuum の起動条件（PostgreSQL 18）は
--   死んだ行 > Minimum(max_threshold, threshold + scale_factor * pg_class.reltuples)
-- 数えているのは pg_stat_user_tables.n_live_tup ではなく pg_class.reltuples の方。
-- 大きい表ほど境目が甘くなることが、この 4 行を並べると見える。
SELECT c.relname,
       c.reltuples,
       s.n_dead_tup,
       least(current_setting('autovacuum_vacuum_max_threshold')::numeric,
             current_setting('autovacuum_vacuum_threshold')::numeric
               + current_setting('autovacuum_vacuum_scale_factor')::numeric * c.reltuples) AS trigger_at
FROM pg_class c
JOIN pg_stat_user_tables s ON s.relid = c.oid
WHERE s.schemaname = 'public'
  AND c.relname IN ('rental', 'film', 'actor', 'staff')
ORDER BY c.relname;
