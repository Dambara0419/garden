-- 絞り込みは列をそのまま置いた範囲条件にする。これで rental_date の索引が使える。
-- 月ごとにまとめる date_trunc は SELECT と GROUP BY に残したままでよい。
CREATE VIEW lab.monthly_rentals AS
SELECT date_trunc('month', rental_date) AS month,
       count(*)                         AS rentals
FROM rental
WHERE rental_date >= '2026-06-01'
  AND rental_date < '2026-08-01'
GROUP BY 1
ORDER BY 1;
