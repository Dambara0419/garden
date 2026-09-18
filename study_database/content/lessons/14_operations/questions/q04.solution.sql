-- relfrozenxid は xid 型。大小比較の演算子が無いので ORDER BY relfrozenxid は
-- could not identify an ordering operator for type xid になる。
-- age() を通すと「いまから何 XID 前か」という普通の整数になり、比べられる。
SELECT relname
FROM pg_class
WHERE relnamespace = 'public'::regnamespace
  AND relkind = 'r'
ORDER BY age(relfrozenxid) DESC
LIMIT 3;
