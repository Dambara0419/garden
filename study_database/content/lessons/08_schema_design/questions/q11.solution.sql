-- 外部キーが無い列を自分で点検する。payment を 1 回走査して 3 つとも数える。
-- 今日は 3 つとも 0 だが、0 であり続ける保証はどこにもない。
SELECT
    count(*) FILTER (WHERE NOT EXISTS (SELECT 1 FROM rental   r WHERE r.rental_id   = p.rental_id))   AS rental_nashi,
    count(*) FILTER (WHERE NOT EXISTS (SELECT 1 FROM customer c WHERE c.customer_id = p.customer_id)) AS customer_nashi,
    count(*) FILTER (WHERE NOT EXISTS (SELECT 1 FROM staff    s WHERE s.staff_id    = p.staff_id))    AS staff_nashi
FROM payment p;
