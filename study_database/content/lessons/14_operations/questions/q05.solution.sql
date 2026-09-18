-- pg_stat_activity には裏方のプロセスも並ぶので backend_type で絞る。
-- idle in transaction が居座ると、ロックも VACUUM も凍結も止まる。
SELECT pg_size_pretty(pg_database_size(current_database())) AS database_size,
       (SELECT count(*) FROM pg_stat_activity
         WHERE backend_type = 'client backend'
           AND datname = current_database())                AS clients,
       (SELECT count(*) FROM pg_stat_activity
         WHERE backend_type = 'client backend'
           AND datname = current_database()
           AND state = 'idle in transaction')               AS idle_in_tx;
