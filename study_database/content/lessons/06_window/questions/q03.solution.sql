-- 月ごとに集約してから、その結果の上で lag を使う。
-- 集約とウィンドウ関数を 1 つの SELECT に混ぜると読みにくいので CTE で分ける。
WITH monthly AS (
    SELECT date_trunc('month', payment_date) AS month,
           sum(amount) AS total
    FROM payment
    WHERE payment_date >= DATE '2026-01-01'
    GROUP BY 1
)
SELECT month,
       total,
       total - lag(total) OVER (ORDER BY month) AS diff
FROM monthly
ORDER BY month;
