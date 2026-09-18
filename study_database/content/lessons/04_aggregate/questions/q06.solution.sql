-- 店舗ごとの貸出総数と未返却数。FILTER で 1 つの集約関数にだけ条件を付ける
SELECT i.store_id,
       count(*)                                      AS rentals,
       count(*) FILTER (WHERE r.return_date IS NULL) AS not_returned
FROM rental r
JOIN inventory i ON i.inventory_id = r.inventory_id
GROUP BY i.store_id
ORDER BY i.store_id;
