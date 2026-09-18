-- OVER に ORDER BY を書くと、既定のフレーム（先頭から現在行まで）で合計される。
-- つまり累積和になる。
SELECT payment_date,
       amount,
       sum(amount) OVER (ORDER BY payment_date) AS running_total
FROM payment
WHERE customer_id = 1
ORDER BY payment_date;
