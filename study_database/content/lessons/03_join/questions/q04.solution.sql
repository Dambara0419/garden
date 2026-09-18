-- 在庫ゼロの作品も 1 行残したいので、film を左に置いた LEFT JOIN。
-- 絞り込みは左の film に付く条件だけなので、WHERE に書いても行は落ちない。
SELECT f.title, i.inventory_id
FROM film f
LEFT JOIN inventory i ON i.film_id = f.film_id
WHERE f.rating = 'G'
  AND f.length < 60
ORDER BY f.title, i.inventory_id;
