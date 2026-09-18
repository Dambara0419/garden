-- NULL かどうかは = ではなく IS NULL で判定する。
DELETE FROM lab.shelf
WHERE note IS NULL;
