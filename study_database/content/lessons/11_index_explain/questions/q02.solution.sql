-- プランナが全件走査のコストを計算するのに使う材料は pg_class に入っている。
-- relpages はページ数、reltuples は行数の見積り。
SELECT c.relname                                              AS table_name,
       c.relpages                                             AS pages,
       c.reltuples::bigint                                    AS row_estimate,
       round((c.relpages * 1.0 + c.reltuples * 0.01)::numeric, 2) AS seq_scan_cost
FROM pg_class c
WHERE c.relnamespace = 'public'::regnamespace
  AND c.relname IN ('rental', 'customer', 'inventory')
ORDER BY seq_scan_cost DESC;
