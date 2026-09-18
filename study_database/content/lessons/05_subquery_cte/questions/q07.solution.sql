-- LATERAL を付けると、内側のサブクエリから外側の c.category_id を参照できる。
-- そのため LIMIT 2 が「ジャンルごとに」効く。
-- 貸出回数が同数のときの選び方を確定させるため、ORDER BY に題名を足してある。
SELECT c.name AS category, t.title, t.rentals
FROM category c
CROSS JOIN LATERAL (
    SELECT f.title, count(*) AS rentals
    FROM film f
      JOIN film_category fc ON fc.film_id = f.film_id
      JOIN inventory i ON i.film_id = f.film_id
      JOIN rental r ON r.inventory_id = i.inventory_id
    WHERE fc.category_id = c.category_id
    GROUP BY f.film_id, f.title
    ORDER BY count(*) DESC, f.title
    LIMIT 2
) AS t
ORDER BY c.name, t.rentals DESC, t.title;
