-- この演習だけで使う集計表。中身を入れていない状態から始める。
-- 採点は全体が巻き戻るので、lab には残らない。
DROP MATERIALIZED VIEW IF EXISTS lab.film_by_rating CASCADE;

CREATE MATERIALIZED VIEW lab.film_by_rating AS
SELECT rating::text AS rating,
       count(*)     AS film_count
FROM film
WHERE rating IS NOT NULL
GROUP BY rating
WITH NO DATA;
