-- R 指定を上映時間の長い順に 5 本。185 分が 3 本あるので、
-- 同着のあいだは題名順にして並びを 1 つに決める。
SELECT title, length
FROM film
WHERE rating = 'R'
ORDER BY length DESC, title
LIMIT 5;
