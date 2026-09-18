-- 4 通りの場合分けが、それぞれ正しく効いたかを見る。
WITH checks(name, pass, detail) AS (
    SELECT '台帳にあって値段のある 36 番が 2.99 に直っている',
           EXISTS (SELECT 1 FROM lab.shelf WHERE film_id = 36 AND price = 2.99),
           'WHEN MATCHED THEN UPDATE SET title = s.title, price = s.price の枝が要ります'

    UNION ALL
    SELECT '台帳に無かった 8 番が足されている',
           EXISTS (SELECT 1 FROM lab.shelf
                    WHERE film_id = 8 AND title = 'AIRPORT POLLOCK' AND price = 4.99),
           'WHEN NOT MATCHED AND s.price IS NOT NULL THEN INSERT ... の枝が要ります'

    UNION ALL
    SELECT '値段が空欄だった 47 番が消えている',
           NOT EXISTS (SELECT 1 FROM lab.shelf WHERE film_id = 47),
           'WHEN MATCHED AND s.price IS NULL THEN DELETE の枝を、条件の無い WHEN MATCHED より上に書いてください'

    UNION ALL
    SELECT '台帳に無く値段も空欄の 99 番は足されていない',
           NOT EXISTS (SELECT 1 FROM lab.shelf WHERE film_id = 99),
           '取り扱い終了の作品を、台帳に足してはいけません'

    UNION ALL
    SELECT '計画に載っていない 2 行がそのまま残っている',
           EXISTS (SELECT 1 FROM lab.shelf
                    WHERE film_id = 70 AND price = 4.99 AND note = '店長の推し')
           AND EXISTS (SELECT 1 FROM lab.shelf
                        WHERE film_id = 168 AND price = 0.99 AND note IS NULL),
           '70 番と 168 番は計画に載っていないので、触らないでください'

    UNION ALL
    SELECT '台帳が 4 行になっている',
           (SELECT count(*) FROM lab.shelf) = 4,
           '1 行足して 1 行消すので、行数は 4 のままになります'

    UNION ALL
    SELECT '反映が 1 文でできている',
           (SELECT count(DISTINCT at) FROM lab.stmt_log) = 1,
           format('台帳を変える文が %s 文ありました。UPDATE・DELETE・INSERT に分けず、'
                  '突き合わせた結果で枝分かれする 1 つの文にまとめてください',
                  (SELECT count(DISTINCT at) FROM lab.stmt_log))
)
SELECT name, pass, CASE WHEN pass THEN NULL ELSE detail END AS detail
FROM checks;
