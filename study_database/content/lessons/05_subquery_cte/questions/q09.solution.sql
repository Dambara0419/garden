-- WITH RECURSIVE は「非再帰項 UNION ALL 再帰項」の形で書く。
--   非再帰項 … 出発点。ここでは営業本部の 1 行だけ。
--   再帰項   … 直前に足された行を親に持つ行を足す。
-- 子が見つからなくなると再帰項が 0 行を返し、そこで止まる。
WITH RECURSIVE subtree AS (
      SELECT d.id, d.name, 1 AS depth
      FROM lab.department d
      WHERE d.name = '営業本部'
    UNION ALL
      SELECT d.id, d.name, s.depth + 1
      FROM lab.department d
        JOIN subtree s ON d.parent_id = s.id
)
SELECT id, name, depth
FROM subtree
ORDER BY depth, id;
