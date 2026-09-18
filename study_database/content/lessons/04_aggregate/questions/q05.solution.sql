-- 貸出が 1 件も無い作品。外部結合で残してから、貸出件数 0 のグループだけを取る。
-- count(r.rental_id) は NULL を数えないので、貸出が無ければ 0 になる。
SELECT f.title
FROM film f
LEFT JOIN inventory i ON i.film_id = f.film_id
LEFT JOIN rental r ON r.inventory_id = i.inventory_id
GROUP BY f.film_id
HAVING count(r.rental_id) = 0
ORDER BY f.title;
