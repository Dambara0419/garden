-- 外部キー（contype = 'f'）のうち、親の削除で子も消えるもの（confdeltype = 'c'）。
-- 題材の表だけを見たいので public スキーマに絞る。lab に自分で作った表は数えない。
SELECT conrelid::regclass AS hyo, conname
FROM pg_constraint
WHERE contype = 'f'
  AND confdeltype = 'c'
  AND connamespace = 'public'::regnamespace;
