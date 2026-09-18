-- ROWS BETWEEN 2 PRECEDING AND CURRENT ROW で「自分と手前 2 行」に範囲を切る。
-- 先頭の 2 行はフレームに入る行が足りないので、1 行・2 行の平均になる。
WITH monthly AS (
    SELECT date_trunc('month', payment_date) AS month,
           sum(amount) AS total
    FROM payment
    WHERE payment_date >= DATE '2026-01-01'
    GROUP BY 1
)
SELECT month,
       total,
       round(avg(total) OVER (ORDER BY month
                              ROWS BETWEEN 2 PRECEDING AND CURRENT ROW), 2) AS moving_avg_3
FROM monthly
ORDER BY month;
