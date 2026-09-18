-- 作品とジャンルは多対多なので、中間表 film_category を挟んで category までつなぐ。
-- 店舗の在庫は inventory。同じ作品の在庫が何本もあるため、そのままだと題名が本数分だけ並ぶ。
-- 一覧にするので DISTINCT で 1 作品 1 行にまとめる。
SELECT DISTINCT f.title
FROM film f
JOIN film_category fc ON fc.film_id = f.film_id
JOIN category c ON c.category_id = fc.category_id
JOIN inventory i ON i.film_id = f.film_id
WHERE c.name = 'Documentary'
  AND i.store_id = 2
ORDER BY f.title;
