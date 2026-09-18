-- film.title に pg_trgm の GIN 索引ができているかを見る。
-- film には元から GiST の全文検索索引があるので、種類が GIN であることまで確かめる。
-- 本文の実験で作る tmp_ 付きの索引は、消し忘れても合格にならないように除く。
WITH film_idx AS (
    SELECT ic.relname::text AS index_name,
           am.amname::text  AS method,
           pg_get_indexdef(i.indexrelid) AS def
    FROM pg_index i
    JOIN pg_class ic ON ic.oid = i.indexrelid
    JOIN pg_am am ON am.oid = ic.relam
    WHERE i.indrelid = 'public.film'::regclass
      AND ic.relname NOT LIKE 'tmp\_%'
),
checks(name, pass, detail) AS (
    SELECT 'film に GIN の索引がある',
           EXISTS (SELECT 1 FROM film_idx WHERE method = 'gin'),
           'USING gin を付けて作ってください。既定のままだと B-tree になります'

    UNION ALL
    SELECT 'その索引は title に gin_trgm_ops を使っている',
           EXISTS (SELECT 1 FROM film_idx
                    WHERE method = 'gin' AND def ILIKE '%title%gin_trgm_ops%'),
           '列名の後ろに gin_trgm_ops を書いてください。例: USING gin (title gin_trgm_ops)'

    UNION ALL
    SELECT '元からある索引は消していない',
           EXISTS (SELECT 1 FROM film_idx WHERE index_name = 'idx_title'),
           'idx_title は等値検索や並べ替えで使うので残してください'
)
SELECT name, pass, CASE WHEN pass THEN NULL ELSE detail END AS detail
FROM checks;
