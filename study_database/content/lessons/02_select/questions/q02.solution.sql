-- 180 分を超える作品を、長い順・題名順に全部出す（39 行）。
-- 同じ長さが並ぶので、最後に題名を置いて並びを 1 つに決めている。
SELECT title, length
FROM film
WHERE length > 180
ORDER BY length DESC, title;
