-- pg_settings.setting は生の数値。単位は unit 列にある。
--   shared_buffers … 8kB 単位なので ×8÷1024 で MB
--   work_mem       … kB 単位なので ÷1024 で MB
-- work_mem はソートやハッシュ 1 つあたりの上限なので、max_connections を掛けた
-- 400 MB は「最低でもこれくらい」の出発点であって、上限ではない。
SELECT (SELECT setting::bigint * 8 / 1024 FROM pg_settings WHERE name = 'shared_buffers')  AS shared_buffers_mb,
       (SELECT setting::bigint / 1024     FROM pg_settings WHERE name = 'work_mem')        AS work_mem_mb,
       (SELECT setting::bigint            FROM pg_settings WHERE name = 'max_connections') AS max_connections,
       (SELECT setting::bigint / 1024     FROM pg_settings WHERE name = 'work_mem')
         * (SELECT setting::bigint        FROM pg_settings WHERE name = 'max_connections') AS work_mem_total_mb;
