-- 集約の集約。1 つの SELECT に GROUP BY は 1 回しか書けないので、
-- 顧客ごとの集計を派生表にして、その外側で店舗ごとに平均する。
-- LEFT JOIN と count(r.rental_id) で、貸出が 0 件の顧客も 0 回として残す。
SELECT store_id, round(avg(rentals), 2) AS avg_rentals
FROM (
    SELECT c.store_id, c.customer_id, count(r.rental_id) AS rentals
    FROM customer c
      LEFT JOIN rental r ON r.customer_id = c.customer_id
    GROUP BY c.store_id, c.customer_id
) AS per_customer
GROUP BY store_id
ORDER BY store_id;
