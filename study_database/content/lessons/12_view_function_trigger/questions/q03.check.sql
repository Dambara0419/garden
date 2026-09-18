CREATE OR REPLACE FUNCTION pg_temp.rows_of(q text) RETURNS bigint AS $$
DECLARE
    n bigint;
BEGIN
    EXECUTE q INTO n;
    RETURN n;
EXCEPTION
    WHEN others THEN RETURN -1;
END;
$$ LANGUAGE plpgsql;

WITH mv AS (
    SELECT c.oid AS relid
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'lab' AND c.relname = 'film_by_rating' AND c.relkind = 'm'
),
checks(name, pass, detail) AS (
    SELECT '中身が作られている',
           (SELECT ispopulated FROM pg_matviews
             WHERE schemaname = 'lab' AND matviewname = 'film_by_rating'),
           'REFRESH MATERIALIZED VIEW lab.film_by_rating; を実行してください'

    UNION ALL
    SELECT '5 つのレーティングが入っている',
           pg_temp.rows_of('SELECT count(*) FROM lab.film_by_rating') = 5,
           '中身を作れば 5 行になります。定義は変えないでください'

    UNION ALL
    SELECT 'PG-13 の作品数が 223 になっている',
           pg_temp.rows_of($q$SELECT film_count FROM lab.film_by_rating
                              WHERE rating = 'PG-13'$q$) = 223,
           '集計表の定義は変えずに、中身だけを作ってください'

    UNION ALL
    SELECT 'rating に条件なしの一意索引がある',
           EXISTS (
               SELECT 1
               FROM pg_index i
               JOIN pg_attribute a
                 ON a.attrelid = i.indrelid AND a.attnum = i.indkey[0]
               WHERE i.indrelid = (SELECT relid FROM mv)
                 AND i.indisunique
                 AND i.indnkeyatts = 1
                 AND i.indpred IS NULL
                 AND a.attname = 'rating'
           ),
           'CREATE UNIQUE INDEX ... ON lab.film_by_rating (rating); を実行してください'
)
SELECT name, pass, CASE WHEN pass THEN NULL ELSE detail END AS detail
FROM checks;
