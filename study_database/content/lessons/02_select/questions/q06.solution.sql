-- レーティングごとにいちばん長い作品を 1 本ずつ（5 行）。
-- DISTINCT ON (rating) は rating が同じ行のうち、ORDER BY で先頭に来た 1 行だけを残す。
-- そのため ORDER BY の先頭は rating で固定され、その後ろに「残したい順」を書く。
-- 185 分の作品は G だけで 3 本あるので、題名を決め手にして 1 本に絞っている。
SELECT DISTINCT ON (rating) rating, title, length
FROM film
ORDER BY rating, length DESC, title;
