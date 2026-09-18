-- メモの無い 3 行だけが消えたかを見る。
WITH checks(name, pass, detail) AS (
    SELECT 'メモが空欄だった 3 行が消えている',
           NOT EXISTS (SELECT 1 FROM lab.shelf WHERE film_id IN (47, 70, 168)),
           'WHERE note = NULL では 1 行も消えません。IS NULL を使ってください'

    UNION ALL
    SELECT 'メモが書いてある 3 行は残っている',
           (SELECT count(*) FROM lab.shelf WHERE film_id IN (36, 57, 128)) = 3,
           '条件を付けずに消すと、残すべき行まで消えます'

    UNION ALL
    SELECT '台帳が 3 行になっている',
           (SELECT count(*) FROM lab.shelf) = 3,
           '消すのは 3 行だけです'

    UNION ALL
    SELECT '残った行の値が書き換わっていない',
           (SELECT count(*) FROM lab.shelf
             WHERE (film_id, title, price, note) IN (
                 ( 36, 'ARGONAUTS TOWN', 0.99, '確認済み'),
                 ( 57, 'BASIC EASY',     2.99, '店長の推し'),
                 (128, 'CATCH AMISTAD',  0.99, '確認済み'))) = 3,
           'この演習で書き換える列はありません。DELETE だけで済みます'
)
SELECT name, pass, CASE WHEN pass THEN NULL ELSE detail END AS detail
FROM checks;
