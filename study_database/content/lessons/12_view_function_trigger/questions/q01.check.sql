-- ビューがまだ無いときに lab.unreturned を直接 SELECT すると、
-- 文そのものが実行できず「不合格」ではなく「check.sql の失敗」になってしまう。
-- pg_temp.rows_of は、渡した問い合わせが失敗したら -1 を返すだけで止まらない。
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

WITH v AS (
    SELECT c.oid AS relid, c.relkind
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'lab' AND c.relname = 'unreturned'
),
cols AS (
    SELECT array(
        SELECT a.attname::text
        FROM pg_attribute a
        WHERE a.attrelid = (SELECT relid FROM v)
          AND a.attnum > 0
          AND NOT a.attisdropped
        ORDER BY a.attnum
    ) AS names
),
probe AS (
    SELECT
        pg_temp.rows_of('SELECT count(*) FROM lab.unreturned') AS n_rows,
        -- 期待する中身と 1 行でも食い違えば 0 より大きくなる
        pg_temp.rows_of($q$
            SELECT count(*) FROM (
                (SELECT rental_id, title, rental_date FROM lab.unreturned
                 EXCEPT ALL
                 SELECT r.rental_id, f.title, r.rental_date
                 FROM rental r
                 JOIN inventory i ON i.inventory_id = r.inventory_id
                 JOIN film f ON f.film_id = i.film_id
                 WHERE r.return_date IS NULL)
                UNION ALL
                (SELECT r.rental_id, f.title, r.rental_date
                 FROM rental r
                 JOIN inventory i ON i.inventory_id = r.inventory_id
                 JOIN film f ON f.film_id = i.film_id
                 WHERE r.return_date IS NULL
                 EXCEPT ALL
                 SELECT rental_id, title, rental_date FROM lab.unreturned)
            ) d
        $q$) AS n_diff
),
checks(name, pass, detail) AS (
    SELECT 'ビュー lab.unreturned がある',
           (SELECT relkind FROM v) = 'v',
           'CREATE VIEW lab.unreturned AS SELECT ... と書いてください（表ではなくビューです）'

    UNION ALL
    SELECT '列が rental_id, title, rental_date の 3 つ',
           (SELECT names FROM cols) = ARRAY['rental_id', 'title', 'rental_date'],
           '列の名前と並びを問題文のとおりにしてください。別名は AS で付けられます'

    UNION ALL
    SELECT '未返却の 241 件だけが入っている',
           (SELECT n_rows FROM probe) = 241,
           'return_date IS NULL の貸出だけに絞ってください'

    UNION ALL
    SELECT '題名が正しく対応している',
           (SELECT n_rows FROM probe) = 241 AND (SELECT n_diff FROM probe) = 0,
           'rental から inventory、inventory から film へ正しくつないでください'
)
SELECT name, pass, CASE WHEN pass THEN NULL ELSE detail END AS detail
FROM checks;
