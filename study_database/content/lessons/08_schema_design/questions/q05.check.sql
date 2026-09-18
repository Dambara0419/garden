-- 中間表の 3 点セット（表・複合主キー・両側への外部キー）がそろっているかを見る。
WITH t AS (
    SELECT to_regclass('lab.mini_cast')  AS cst,
           to_regclass('lab.mini_film')  AS flm,
           to_regclass('lab.mini_actor') AS act
),
checks(name, pass, detail) AS (
    SELECT '表 lab.mini_cast がある',
           (SELECT cst FROM t) IS NOT NULL,
           'CREATE TABLE lab.mini_cast (...) を lab スキーマに作ってください'

    UNION ALL
    -- 列の順序はどちらでもよいので、名前を並べ替えて比べる
    SELECT '主キーが film_title と actor_no の組',
           EXISTS (
               SELECT 1 FROM pg_constraint c
                WHERE c.conrelid = (SELECT cst FROM t) AND c.contype = 'p'
                  AND (SELECT array_agg(a.attname::text ORDER BY a.attname)
                         FROM unnest(c.conkey) AS k(n)
                         JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = k.n)
                      = ARRAY['actor_no','film_title']),
           'PRIMARY KEY (film_title, actor_no) のように、2 列の組を主キーにしてください'

    UNION ALL
    SELECT 'film_title が lab.mini_film を参照している',
           EXISTS (SELECT 1 FROM pg_constraint
                    WHERE conrelid = (SELECT cst FROM t)
                      AND confrelid = (SELECT flm FROM t) AND contype = 'f'
                      AND pg_get_constraintdef(oid) LIKE 'FOREIGN KEY (film_title)%'),
           'film_title text REFERENCES lab.mini_film (title) のように外部キーを張ってください'

    UNION ALL
    SELECT 'actor_no が lab.mini_actor を参照している',
           EXISTS (SELECT 1 FROM pg_constraint
                    WHERE conrelid = (SELECT cst FROM t)
                      AND confrelid = (SELECT act FROM t) AND contype = 'f'
                      AND pg_get_constraintdef(oid) LIKE 'FOREIGN KEY (actor_no)%'),
           'actor_no integer REFERENCES lab.mini_actor (actor_no) のように外部キーを張ってください'

    UNION ALL
    SELECT '余分な列が無い',
           (SELECT cst FROM t) IS NOT NULL
             AND (SELECT count(*) FROM pg_attribute
                   WHERE attrelid = (SELECT cst FROM t) AND attnum > 0 AND NOT attisdropped) = 2,
           '持つのは film_title と actor_no の 2 列だけです。連番の列は要りません'
)
SELECT name, pass, CASE WHEN pass THEN NULL ELSE detail END AS detail
FROM checks;
