-- customer.email を先頭列とする索引ができているかを見る。
-- 索引の列は pg_index.indkey（0 始まりの列番号の並び）で分かる。
-- 本文の実験で作る tmp_ 付きの索引は、消し忘れても合格にならないように除く。
WITH cust_idx AS (
    SELECT i.indexrelid,
           i.indnatts,
           i.indpred IS NOT NULL AS is_partial,
           ic.relname::text AS index_name,
           (SELECT a.attname::text
              FROM pg_attribute a
             WHERE a.attrelid = i.indrelid AND a.attnum = i.indkey[0]) AS first_col
    FROM pg_index i
    JOIN pg_class ic ON ic.oid = i.indexrelid
    WHERE i.indrelid = 'public.customer'::regclass
      AND ic.relname NOT LIKE 'tmp\_%'
),
checks(name, pass, detail) AS (
    SELECT 'customer に email を先頭列とする索引がある',
           EXISTS (SELECT 1 FROM cust_idx WHERE first_col = 'email' AND NOT is_partial),
           'CREATE INDEX ... ON customer (email); を実行してください'

    UNION ALL
    SELECT '索引は email の 1 列だけでできている',
           EXISTS (SELECT 1 FROM cust_idx
                    WHERE first_col = 'email' AND NOT is_partial AND indnatts = 1),
           '絞り込みに使う列は email だけです。余分な列を入れると索引が大きくなります'

    UNION ALL
    SELECT '顧客の行は 1 行も変えていない',
           (SELECT count(*) FROM customer) = 999,
           '索引を作るだけでよく、行を足したり消したりする必要はありません'
)
SELECT name, pass, CASE WHEN pass THEN NULL ELSE detail END AS detail
FROM checks;
