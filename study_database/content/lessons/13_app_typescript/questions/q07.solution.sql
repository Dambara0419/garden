-- 1 件ずつ聞かずに、10 人分をまとめて 1 回で取る。ID の並びは = ANY (ARRAY[...]) で渡す。
-- 一度も借りていない顧客も落とさないよう外部結合にし、件数は count(rental_id) で数える。
-- count(*) にすると、貸出が無い顧客でも 1 と数えてしまう。
SELECT c.customer_id,
       c.first_name || ' ' || c.last_name AS name,
       count(r.rental_id)                 AS rentals,
       max(r.rental_date)::date           AS last_rental
FROM customer c
LEFT JOIN rental r ON r.customer_id = c.customer_id
WHERE c.customer_id = ANY (ARRAY[3, 12, 42, 101, 250, 388, 647, 712, 861, 978])
GROUP BY c.customer_id, c.first_name, c.last_name
ORDER BY c.customer_id;
