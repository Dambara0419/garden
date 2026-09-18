-- 未返却の貸出（return_date が NULL）に名前を付ける。
-- 題名は film にあるので inventory を経由してつなぐ。
CREATE VIEW lab.unreturned AS
SELECT r.rental_id, f.title, r.rental_date
FROM rental r
JOIN inventory i ON i.inventory_id = r.inventory_id
JOIN film f ON f.film_id = i.film_id
WHERE r.return_date IS NULL;
