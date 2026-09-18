-- 支払総額の多い顧客 5 人。customer_id は主キーなので名前をそのまま SELECT に書ける
SELECT c.first_name, c.last_name, sum(p.amount) AS total
FROM payment p
JOIN customer c ON c.customer_id = p.customer_id
GROUP BY c.customer_id
ORDER BY total DESC
LIMIT 5;
