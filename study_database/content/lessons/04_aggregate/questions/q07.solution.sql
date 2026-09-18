-- 店舗ごと・レーティングごとの在庫数に、店舗小計と総計を足す。
-- ROLLUP (a, b) は (a, b) / (a) / () の 3 通りのまとめ方を一度に行う。
SELECT i.store_id, f.rating, count(*) AS copies
FROM inventory i
JOIN film f ON f.film_id = i.film_id
WHERE f.rating IN ('G', 'PG')
GROUP BY ROLLUP (i.store_id, f.rating)
ORDER BY i.store_id, f.rating;
