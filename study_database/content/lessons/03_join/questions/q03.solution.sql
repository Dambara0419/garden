-- 全作品を残す LEFT JOIN をして、相手がいなかった（inventory_id が NULL の）行だけを拾う
SELECT f.title
FROM film f
LEFT JOIN inventory i ON i.film_id = f.film_id
WHERE i.inventory_id IS NULL
ORDER BY f.title;
