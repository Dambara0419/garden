-- 3 ジャンルのどれかに入る作品を、レーティングごとに数える。
-- 1 本が 2 つのジャンルに入っていると、結合した時点でその作品の行が 2 行に増えている。
-- count(*) は増えた行をそのまま数えるので、数えたい作品の側に DISTINCT を付ける。
SELECT f.rating, count(DISTINCT f.film_id) AS films
FROM film f
JOIN film_category fc ON fc.film_id = f.film_id
JOIN category c ON c.category_id = fc.category_id
WHERE c.name IN ('Animation', 'Children', 'Family')
GROUP BY f.rating
ORDER BY films DESC, f.rating;
