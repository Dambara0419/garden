-- tstzrange(rental_date, return_date) は、return_date が NULL なら上端の無い範囲になる。
-- 「まだ外に出ている」がそのまま表現できるので、NULL のための場合分けが要らない。
-- 比較演算子で書くと未返却の行が落ちて 1065 組になってしまう。
SELECT count(*) AS kumi
FROM rental a
JOIN rental b
  ON b.inventory_id = a.inventory_id
 AND a.rental_id < b.rental_id
 AND tstzrange(a.rental_date, a.return_date) && tstzrange(b.rental_date, b.return_date);
