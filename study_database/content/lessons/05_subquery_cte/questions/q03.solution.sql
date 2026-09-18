-- NOT IN の右側に NULL が 1 つでも混ざると、条件は真になりようがなく 0 行になる。
-- 素直に NOT IN (SELECT category_id FROM lab.discontinued) と書くと、
-- 3 行目の NULL に引きずられて 1 行も返らない。
-- サブクエリの側で NULL を落としてから照合する。
-- NOT EXISTS で書いても同じ 13 行になる。
SELECT c.name
FROM category c
WHERE c.category_id NOT IN (
    SELECT d.category_id
    FROM lab.discontinued d
    WHERE d.category_id IS NOT NULL
)
ORDER BY c.name;
