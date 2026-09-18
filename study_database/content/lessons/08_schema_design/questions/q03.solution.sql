-- 「film_title が film_rating と rental_rate を決める」が守られていない作品を探す。
-- 左が同じなのに右が 2 種類以上あれば、関数従属性が破れている。
SELECT film_title,
       count(DISTINCT rental_rate) AS ryokin_no_shurui,
       count(DISTINCT film_rating) AS kubun_no_shurui
FROM lab.rental_sheet
GROUP BY film_title
HAVING count(DISTINCT rental_rate) > 1
    OR count(DISTINCT film_rating) > 1;
