-- ORDER BY rating は ENUM の定義順（G, PG, PG-13, R, NC-17）で並ぶ。
-- ORDER BY rating::text と書くとアルファベット順になり、棚の順として間違う。
SELECT rating, count(*) AS honsu
FROM film
GROUP BY rating
ORDER BY rating;
