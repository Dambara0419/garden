-- 1 段目で作品ごとの売上を出し、2 段目で順位を付け、外側で絞る。
-- ウィンドウ関数は WHERE より後に評価されるので、rank を WHERE に直接書くことはできない。
WITH film_sales AS (
    SELECT c.name AS category, f.title, sum(p.amount) AS sales
    FROM payment p
    JOIN rental r         ON r.rental_id = p.rental_id
    JOIN inventory i      ON i.inventory_id = r.inventory_id
    JOIN film f           ON f.film_id = i.film_id
    JOIN film_category fc ON fc.film_id = f.film_id
    JOIN category c       ON c.category_id = fc.category_id
    GROUP BY c.name, f.title
), ranked AS (
    SELECT category, title, sales,
           rank() OVER (PARTITION BY category ORDER BY sales DESC) AS rk
    FROM film_sales
)
SELECT category, title, sales
FROM ranked
WHERE rk <= 3
ORDER BY category, sales DESC;
