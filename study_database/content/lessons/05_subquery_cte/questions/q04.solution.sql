-- 「すべてのジャンルに出演作がある」を、SQL で書ける形に言い換える。
--   すべてのジャンルに出演作がある
--   = 出演作の無いジャンルが 1 つも存在しない
-- 外側の NOT EXISTS が「そんなジャンルは存在しない」、
-- 内側の NOT EXISTS が「そのジャンルに出演作が無い」に対応する。
-- EXISTS は行の有無だけを見るので、内側の SELECT の中身は何でもよい。
SELECT a.actor_id, a.first_name, a.last_name
FROM actor a
WHERE NOT EXISTS (
    SELECT 1
    FROM category c
    WHERE NOT EXISTS (
        SELECT 1
        FROM film_actor fa
          JOIN film_category fc ON fc.film_id = fa.film_id
        WHERE fa.actor_id = a.actor_id
          AND fc.category_id = c.category_id
    )
)
ORDER BY a.actor_id;
