-- 在庫のあるなしと関係なく「店舗 × ジャンル」の全組み合わせがほしい。
-- つなぐ条件が無いので、直積そのもの（CROSS JOIN）を使う。
SELECT s.store_id, c.name AS category
FROM store s
CROSS JOIN category c
WHERE s.store_id IN (1, 2)
ORDER BY s.store_id, c.name;
