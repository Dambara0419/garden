-- 支払い全体の件数・合計・最高額。表全体が 1 つのグループになる
SELECT count(*)    AS payments,
       sum(amount) AS total,
       max(amount) AS highest
FROM payment;
