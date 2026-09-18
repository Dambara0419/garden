-- 作品とジャンルは多対多なので、中間表 film_category を挟んで category までつなぐ。
-- ジャンル名とレーティングは結合が終わった後の絞り込みなので WHERE に書く。
SELECT f.title, f.length
FROM film f
JOIN film_category fc ON fc.film_id = f.film_id
JOIN category c ON c.category_id = fc.category_id
WHERE c.name = 'Documentary'
  AND f.rating = 'G'
ORDER BY f.title;
