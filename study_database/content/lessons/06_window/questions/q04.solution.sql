-- 2 つの sum は関数も引数も同じで、違うのは OVER の中身だけ。
-- ORDER BY を書くと既定のフレーム（先頭から現在行まで）が効いて累計になる。
-- OVER () は ORDER BY が無く全行が互いに同着なので、パーティション全体の合計になる。
SELECT payment_date,
       amount,
       sum(amount) OVER (ORDER BY payment_date) AS running_total,
       sum(amount) OVER () AS total
FROM payment
WHERE customer_id = 1
ORDER BY payment_date;
