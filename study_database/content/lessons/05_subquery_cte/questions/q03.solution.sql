-- New ジャンルの film_id の集合をサブクエリで作り、IN で絞り込んでから数える。
SELECT f.rental_rate, count(*) AS films
FROM film f
WHERE f.film_id IN (
    SELECT fc.film_id
    FROM film_category fc
      JOIN category c ON c.category_id = fc.category_id
    WHERE c.name = 'New'
)
GROUP BY f.rental_rate
ORDER BY f.rental_rate;
