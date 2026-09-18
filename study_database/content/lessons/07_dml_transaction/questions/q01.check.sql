-- 3 行が正しく足され、元の 2 行が無事かを見る。
WITH checks(name, pass, detail) AS (
    SELECT 'AIRPLANE SIERRA が 4.99 で入っている',
           EXISTS (SELECT 1 FROM lab.shelf
                    WHERE film_id = 7 AND title = 'AIRPLANE SIERRA' AND price = 4.99),
           'INSERT INTO lab.shelf (film_id, title, price) VALUES (7, ''AIRPLANE SIERRA'', 4.99) の形で入れてください'

    UNION ALL
    SELECT 'AIRPORT POLLOCK が 4.99 で入っている',
           EXISTS (SELECT 1 FROM lab.shelf
                    WHERE film_id = 8 AND title = 'AIRPORT POLLOCK' AND price = 4.99),
           'film_id 8 の行が見当たりません'

    UNION ALL
    SELECT 'ALABAMA DEVIL が既定値の 0.99 で入っている',
           EXISTS (SELECT 1 FROM lab.shelf
                    WHERE film_id = 9 AND title = 'ALABAMA DEVIL' AND price = 0.99),
           'price を書かずに INSERT INTO lab.shelf (film_id, title) VALUES (9, ''ALABAMA DEVIL'') としてください'

    UNION ALL
    SELECT 'もともとの 2 行が元のまま',
           (SELECT count(*) FROM lab.shelf
             WHERE (film_id, title, price) IN ((36, 'ARGONAUTS TOWN', 0.99), (47, 'BABY HALL', 4.99))) = 2,
           '36 番と 47 番の行は書き換えないでください'

    UNION ALL
    SELECT '台帳が 5 行になっている',
           (SELECT count(*) FROM lab.shelf) = 5,
           '足すのは 3 行だけです。余分な行が入っていないか確かめてください'
)
SELECT name, pass, CASE WHEN pass THEN NULL ELSE detail END AS detail
FROM checks;
