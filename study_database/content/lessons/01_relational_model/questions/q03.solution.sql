-- 返却日が記録されていない = return_date IS NULL。
-- return_date = NULL と書くと、エラーにならないまま 0 行になる。
SELECT rental_id, rental_date, customer_id
FROM rental
WHERE rental_date >= '2026-07-01'
  AND return_date IS NULL
ORDER BY rental_date;
