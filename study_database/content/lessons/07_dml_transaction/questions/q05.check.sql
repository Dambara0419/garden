-- 1 行だけ届いた作品が新しい値になり、2 回届いた作品とそれ以外が動いていないかを見る。
WITH checks(name, pass, detail) AS (
    SELECT '1 行だけ届いた 36 番が 2.99 になっている',
           EXISTS (SELECT 1 FROM lab.shelf WHERE film_id = 36 AND price = 2.99),
           'UPDATE lab.shelf s SET price = p.price FROM lab.price_list p WHERE p.film_id = s.film_id ... の形です'

    UNION ALL
    SELECT '2 回届いた 57 番は 2.99 のまま',
           EXISTS (SELECT 1 FROM lab.shelf WHERE film_id = 57 AND price = 2.99),
           '価格表に 2 行ある作品を素直に突き合わせると、3.99 と 3.49 のどちらが入るかは決まりません。GROUP BY と HAVING count(*) > 1 で先に見つけて、対象から外してください'

    UNION ALL
    SELECT '価格表に無い 3 行の値段が動いていない',
           (SELECT count(*) FROM lab.shelf
             WHERE (film_id, price) IN ((47, 4.99), (70, 4.99), (168, 0.99))) = 3,
           'WHERE で結合条件を書かないと、一致しない行まで書き換わります'

    UNION ALL
    SELECT '価格表にしか無い作品が足されていない',
           NOT EXISTS (SELECT 1 FROM lab.shelf WHERE film_id = 100),
           'この演習では行を足しません。UPDATE だけで済みます'

    UNION ALL
    SELECT '台帳が 5 行のまま',
           (SELECT count(*) FROM lab.shelf) = 5,
           'UPDATE で行数は変わりません'
)
SELECT name, pass, CASE WHEN pass THEN NULL ELSE detail END AS detail
FROM checks;
