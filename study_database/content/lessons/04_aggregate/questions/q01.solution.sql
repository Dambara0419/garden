-- 支払い全体の件数・合計・最高額と、支払いをした顧客の人数。
-- 表全体が 1 つのグループになるので GROUP BY は要らない。
-- 4 つ目だけは行数ではなく異なる値の個数なので count(DISTINCT ...) を使う。
SELECT count(*)                    AS payments,
       sum(amount)                 AS total,
       max(amount)                 AS highest,
       count(DISTINCT customer_id) AS customers
FROM payment;
