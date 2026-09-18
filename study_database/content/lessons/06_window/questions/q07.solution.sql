-- 月ごとの集約 → lag で前月差 → 外側で負の月だけ残して並べ替える、の 3 段。
-- diff はウィンドウ関数の結果なので、同じ SELECT の WHERE には書けない。
-- CTE に逃がせば外側からはただの列になる。
WITH monthly AS (
    SELECT date_trunc('month', payment_date) AS month,
           sum(amount) AS total
    FROM payment
    GROUP BY 1
), diffs AS (
    SELECT month,
           total,
           total - lag(total) OVER (ORDER BY month) AS diff
    FROM monthly
)
SELECT month, total, diff
FROM diffs
WHERE diff < 0
ORDER BY diff
LIMIT 5;
