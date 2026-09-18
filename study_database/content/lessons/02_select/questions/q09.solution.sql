-- 1 分あたりの料金が 0.09 を超える作品を、割高な順に並べる。24 行。
--
-- WHERE per_min > 0.09 と書くと column "per_min" does not exist で落ちる。
-- 評価の順が
--   FROM → WHERE → SELECT（列リストと別名）→ ORDER BY → LIMIT
-- だからで、WHERE が動く時点では列リストをまだ評価しておらず、別名が存在しない。
-- WHERE には式をそのまま書く。
--
-- ORDER BY は列リストより後ろなので、そこでは per_min をそのまま使える。
-- 同じ per_min の作品が並ぶため、題名を決め手にして並びを 1 つに決めている。
SELECT title,
       rental_rate,
       length,
       round(rental_rate / length, 4) AS per_min
FROM film
WHERE rental_rate / length > 0.09
ORDER BY per_min DESC, title;
