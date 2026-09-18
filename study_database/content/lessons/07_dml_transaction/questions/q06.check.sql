-- 既存の行が一覧の値に直り、新しい行が足され、無関係な行が残っているかを見る。
WITH checks(name, pass, detail) AS (
    SELECT 'すでにあった 36 番の値段が 2.99 に直っている',
           EXISTS (SELECT 1 FROM lab.shelf WHERE film_id = 36 AND price = 2.99),
           'DO NOTHING では既存の行は直りません。DO UPDATE SET price = EXCLUDED.price が要ります'

    UNION ALL
    SELECT 'すでにあった 57 番の値段が 3.99 に直っている',
           EXISTS (SELECT 1 FROM lab.shelf WHERE film_id = 57 AND price = 3.99),
           'film_id 57 の値段が一覧の値になっていません'

    UNION ALL
    SELECT '一覧にしか無かった 7 番が足されている',
           EXISTS (SELECT 1 FROM lab.shelf
                    WHERE film_id = 7 AND title = 'AIRPLANE SIERRA' AND price = 4.99),
           '台帳に無い作品は新しく入る必要があります'

    UNION ALL
    SELECT '一覧に無い 2 行がそのまま残っている',
           EXISTS (SELECT 1 FROM lab.shelf
                    WHERE film_id = 70 AND price = 4.99 AND note = '店長の推し')
           AND EXISTS (SELECT 1 FROM lab.shelf
                        WHERE film_id = 168 AND price = 0.99 AND note IS NULL),
           '70 番と 168 番は一覧に載っていないので、消したり書き換えたりしないでください'

    UNION ALL
    SELECT '台帳が 5 行になっている',
           (SELECT count(*) FROM lab.shelf) = 5,
           '4 行に 1 行足して 5 行です。重複して入っていないか確かめてください'

    UNION ALL
    SELECT '36 番のメモが消えていない',
           EXISTS (SELECT 1 FROM lab.shelf WHERE film_id = 36 AND note = '確認済み'),
           'note は一覧に入っていない列なので、書き換えないでください'

    UNION ALL
    SELECT '取り込みが 1 文でできている',
           (SELECT count(DISTINCT at) FROM lab.stmt_log) = 1,
           format('台帳を変える文が %s 文ありました。UPDATE と INSERT に分けず、'
                  'INSERT ... ON CONFLICT (film_id) DO UPDATE SET ... の形で 1 文にまとめてください',
                  (SELECT count(DISTINCT at) FROM lab.stmt_log))
)
SELECT name, pass, CASE WHEN pass THEN NULL ELSE detail END AS detail
FROM checks;
