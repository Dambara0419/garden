-- 0.99 だった 3 行が上がり、それ以外が動いていないかを 1 行ずつ見る。
WITH checks(name, pass, detail) AS (
    SELECT '0.99 だった 3 行が 1.49 になっている',
           (SELECT count(*) FROM lab.shelf
             WHERE film_id IN (36, 128, 168) AND price = 1.49) = 3,
           'UPDATE lab.shelf SET price = 1.49 WHERE price = 0.99; の形です'

    UNION ALL
    SELECT '4.99 の 2 行は 4.99 のまま',
           (SELECT count(*) FROM lab.shelf
             WHERE film_id IN (47, 70) AND price = 4.99) = 2,
           'WHERE を書き忘れると、この 2 行まで 1.49 になります。返ってきた行数を読んでください'

    UNION ALL
    SELECT '2.99 の 1 行は 2.99 のまま',
           (SELECT count(*) FROM lab.shelf
             WHERE film_id = 57 AND price = 2.99) = 1,
           'WHERE price = 0.99 で対象を絞ってください'

    UNION ALL
    SELECT '行が増えても減ってもいない',
           (SELECT count(*) FROM lab.shelf) = 6,
           'UPDATE で行数は変わりません。DELETE や INSERT を書いていませんか'
)
SELECT name, pass, CASE WHEN pass THEN NULL ELSE detail END AS detail
FROM checks;
