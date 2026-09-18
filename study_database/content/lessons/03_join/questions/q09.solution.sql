-- 「その顧客が Sci-Fi を借りた記録が 1 件も無い」を NOT EXISTS で書く。
-- rental → inventory で作品が分かり、film_category → category でジャンルが分かる。
SELECT c.customer_id, c.last_name, c.first_name
FROM customer c
WHERE NOT EXISTS (
    SELECT 1
    FROM rental r
    JOIN inventory i ON i.inventory_id = r.inventory_id
    JOIN film_category fc ON fc.film_id = i.film_id
    JOIN category cat ON cat.category_id = fc.category_id
    WHERE r.customer_id = c.customer_id
      AND cat.name = 'Sci-Fi'
)
ORDER BY c.customer_id;
