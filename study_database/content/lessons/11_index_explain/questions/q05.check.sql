-- film_category を category_id 側から引ける索引ができているかを見る。
-- 主キーは (film_id, category_id) なので、1 列目が category_id かどうかで判定できる。
-- 本文の実験で作る tmp_ 付きの索引は、消し忘れても合格にならないように除く。
WITH fc_idx AS (
    SELECT i.indexrelid,
           i.indpred IS NOT NULL AS is_partial,
           (SELECT a.attname::text
              FROM pg_attribute a
             WHERE a.attrelid = i.indrelid AND a.attnum = i.indkey[0]) AS first_col
    FROM pg_index i
    JOIN pg_class ic ON ic.oid = i.indexrelid
    WHERE i.indrelid = 'public.film_category'::regclass
      AND ic.relname NOT LIKE 'tmp\_%'
),
checks(name, pass, detail) AS (
    SELECT 'film_category に category_id を 1 列目とする索引がある',
           EXISTS (SELECT 1 FROM fc_idx WHERE first_col = 'category_id' AND NOT is_partial),
           'CREATE INDEX ... ON film_category (category_id); を実行してください'

    UNION ALL
    SELECT '主キーはそのまま残っている',
           EXISTS (SELECT 1 FROM pg_index i
                    WHERE i.indrelid = 'public.film_category'::regclass AND i.indisprimary),
           '既にある主キーは消さないでください'

    UNION ALL
    SELECT '対応表の行は 1 行も変えていない',
           (SELECT count(*) FROM film_category) = 2367,
           '索引を足すだけでよく、行を書き換える必要はありません'
)
SELECT name, pass, CASE WHEN pass THEN NULL ELSE detail END AS detail
FROM checks;
