-- 未返却は return_date が NULL の行。顧客の名前は customer をつないで取る
SELECT r.rental_id, c.last_name, c.first_name
FROM rental r
JOIN customer c ON c.customer_id = r.customer_id
WHERE r.return_date IS NULL
ORDER BY r.rental_id;
