-- 長さが極端（60 分未満 または 180 分超）で、かつ料金が 0.99 の作品。50 行。
--
-- 括弧が要る。AND は OR より先に結び付くので、括弧を外すと
--   length < 60  OR  (length > 180 AND rental_rate = 0.99)
-- と読まれ、60 分未満の作品が料金に関係なく全部入ってしまう。106 行になる。
-- エラーにはならず、静かに 2 倍の行が返る。AND と OR を混ぜたら括弧を書く。
SELECT title, length, rental_rate
FROM film
WHERE (length < 60 OR length > 180)
  AND rental_rate = 0.99
ORDER BY length, title;
