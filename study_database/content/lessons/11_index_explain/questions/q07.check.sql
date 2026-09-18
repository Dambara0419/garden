-- 未返却の行だけを対象にした部分索引かどうかを見る。
-- 条件は pg_index.indpred に入っていて、pg_get_expr で文に戻せる。
-- 本文の実験で作る tmp_ 付きの索引は、消し忘れても合格にならないように除く。
WITH partial_idx AS (
    SELECT i.indexrelid,
           pg_get_expr(i.indpred, i.indrelid) AS predicate,
           (SELECT a.attname::text
              FROM pg_attribute a
             WHERE a.attrelid = i.indrelid AND a.attnum = i.indkey[0]) AS first_col,
           pg_relation_size(i.indexrelid) AS bytes
    FROM pg_index i
    JOIN pg_class ic ON ic.oid = i.indexrelid
    WHERE i.indrelid = 'public.rental'::regclass
      AND i.indpred IS NOT NULL
      AND ic.relname NOT LIKE 'tmp\_%'
),
checks(name, pass, detail) AS (
    SELECT '未返却の行だけを対象にした部分索引がある',
           EXISTS (SELECT 1 FROM partial_idx WHERE predicate ILIKE '%return_date IS NULL%'),
           'CREATE INDEX ... ON rental (...) WHERE return_date IS NULL; の形です'

    UNION ALL
    SELECT '索引の 1 列目は rental_date になっている',
           EXISTS (SELECT 1 FROM partial_idx
                    WHERE predicate ILIKE '%return_date IS NULL%' AND first_col = 'rental_date'),
           '古い順に並べるので、索引の列は rental_date にしてください'

    UNION ALL
    SELECT '索引は 100 kB 未満に収まっている',
           COALESCE((SELECT min(bytes) FROM partial_idx
                      WHERE predicate ILIKE '%return_date IS NULL%') < 100000, false),
           '全行が入っているようです。WHERE で 241 行に絞れているか確かめてください'
)
SELECT name, pass, CASE WHEN pass THEN NULL ELSE detail END AS detail
FROM checks;
