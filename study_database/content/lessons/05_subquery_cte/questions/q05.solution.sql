-- 集約の集約。GROUP BY は 1 つの SELECT に 1 回しか書けないので、
-- 顧客ごとの合計を派生表にして、その外側で店舗ごとに平均する。
-- LEFT JOIN で支払いの無い顧客も残し、sum が NULL になるところを coalesce で 0 にする。
-- coalesce を忘れると、その顧客は avg の対象から外れて平均がわずかに高く出る。
SELECT store_id, round(avg(paid), 2) AS avg_paid
FROM (
    SELECT c.store_id, c.customer_id, coalesce(sum(p.amount), 0) AS paid
    FROM customer c
      LEFT JOIN payment p ON p.customer_id = c.customer_id
    GROUP BY c.store_id, c.customer_id
) AS per_customer
GROUP BY store_id
ORDER BY store_id;
