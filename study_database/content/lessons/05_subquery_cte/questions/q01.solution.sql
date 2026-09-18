-- 全作品の平均上映時間はスカラーサブクエリで求める。
-- 同じ長さの作品が 10 本あるので、題名を第 2 の並び順にして選び方を確定させる。
SELECT title, length
FROM film
WHERE length > (SELECT avg(length) FROM film)
ORDER BY length DESC, title
LIMIT 5;
