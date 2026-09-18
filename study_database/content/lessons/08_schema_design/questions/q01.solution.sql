-- 作品ごとに、その作品が控えの何行に書き写されているかを数える。
-- 2 行の作品が 3 つあるので、作品名で並びを 1 つに決める。
SELECT film_title, count(*) AS gyo
FROM lab.rental_sheet
GROUP BY film_title
ORDER BY gyo DESC, film_title;
