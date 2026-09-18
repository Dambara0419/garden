-- 同じ rating の平均上映時間を、行をたたまずに横に付ける。
-- GROUP BY だと 5 行になってしまうので、OVER (PARTITION BY rating) を使う。
SELECT title,
       rating,
       length,
       round(avg(length) OVER (PARTITION BY rating), 1) AS avg_length
FROM film
ORDER BY title;
