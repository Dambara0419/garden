-- 在庫が 1 行も無い作品。EXISTS は「行があるかどうか」だけを見るので
-- サブクエリの SELECT の中身は何でもよい。
SELECT f.title
FROM film f
WHERE NOT EXISTS (
    SELECT 1
    FROM inventory i
    WHERE i.film_id = f.film_id
)
ORDER BY f.title;
