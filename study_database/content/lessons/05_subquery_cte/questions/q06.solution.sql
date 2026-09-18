-- 1 つめの CTE で「ジャンルと作品の組」ごとの貸出回数を出し、
-- 2 つめでそれをジャンル単位に平均する。後ろの CTE は前の CTE を参照できる。
-- film_rentals は 2 回参照されるので、PostgreSQL は既定でこれを 1 回だけ計算する。
WITH film_rentals AS (
    SELECT fc.category_id, f.film_id, f.title, count(r.rental_id) AS rentals
    FROM film f
      JOIN film_category fc ON fc.film_id = f.film_id
      JOIN inventory i ON i.film_id = f.film_id
      JOIN rental r ON r.inventory_id = i.inventory_id
    GROUP BY fc.category_id, f.film_id, f.title
),
category_avg AS (
    SELECT category_id, avg(rentals) AS avg_rentals
    FROM film_rentals
    GROUP BY category_id
)
SELECT c.name AS category, fr.title, fr.rentals
FROM film_rentals fr
  JOIN category_avg ca ON ca.category_id = fr.category_id
  JOIN category c ON c.category_id = fr.category_id
WHERE fr.rentals >= ca.avg_rentals * 2
ORDER BY fr.rentals DESC, c.name;
