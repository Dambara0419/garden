-- 1 分あたりの料金が高い順に 10 件。
-- rental_rate は numeric なので、length（整数）で割っても整数に切り捨てられない。
-- 同じ値が並ぶため、題名を決め手にして並びを 1 つに決めている。
SELECT title,
       rental_rate,
       length,
       round(rental_rate / length, 4) AS per_min
FROM film
ORDER BY per_min DESC, title
LIMIT 10;
