-- 台帳から消え、控えに同じ内容で入ったか。そしてそれが 1 文で行われたかを見る。
WITH checks(name, pass, detail) AS (
    SELECT '終了の 2 行が台帳から消えている',
           NOT EXISTS (SELECT 1 FROM lab.shelf WHERE film_id IN (36, 57)),
           'DELETE FROM lab.shelf WHERE note = ''終了'' が要ります'

    UNION ALL
    SELECT '終了でない 3 行が台帳に残っている',
           (SELECT count(*) FROM lab.shelf) = 3
           AND (SELECT count(*) FROM lab.shelf WHERE film_id IN (47, 70, 168)) = 3,
           'note が 終了 の行だけを消してください'

    UNION ALL
    SELECT '控えに 2 行だけ入っている',
           (SELECT count(*) FROM lab.shelf_archive) = 2,
           'lab.shelf_archive に移すのは終了の 2 行だけです'

    UNION ALL
    SELECT '控えの内容が消す前の値と同じ',
           (SELECT count(*) FROM lab.shelf_archive
             WHERE (film_id, title, price) IN (
                 (36, 'ARGONAUTS TOWN', 0.99),
                 (57, 'BASIC EASY',     2.99))) = 2,
           '値段まで含めて、台帳にあったときの内容をそのまま移してください'

    UNION ALL
    SELECT '消すのと控えを取るのが 1 文でできている',
           (SELECT count(DISTINCT at) FROM lab.stmt_log) = 1,
           format('表を変える文が %s 文ありました。DELETE と INSERT に分けず、'
                  'WITH moved AS (DELETE ... RETURNING ...) INSERT ... の形で 1 文にまとめてください',
                  (SELECT count(DISTINCT at) FROM lab.stmt_log))
)
SELECT name, pass, CASE WHEN pass THEN NULL ELSE detail END AS detail
FROM checks;
