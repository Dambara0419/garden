-- 上映時間 170 分以上・貸出日数 4 日以下の 43 本について、1 日あたりの分数を出す。
--
-- length も rental_duration も整数なので、length / rental_duration と書くと
-- 整数どうしの割り算になり、小数点以下が切り捨てられる。
-- 185 / 4 は 46.25 ではなく 46 になり、round(46, 1) を通しても 46.0 のままになる。
-- 43 行のうち 33 行がこれで食い違うが、エラーは一切出ない。
--
-- 片方を numeric にしてから割る。length::numeric / rental_duration でも
-- length / rental_duration::numeric でも結果は同じ。
SELECT title,
       length,
       rental_duration,
       round(length::numeric / rental_duration, 1) AS minutes_per_day
FROM film
WHERE length >= 170
  AND rental_duration <= 4
ORDER BY length DESC, title;
