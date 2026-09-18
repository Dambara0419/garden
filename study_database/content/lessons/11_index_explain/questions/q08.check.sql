-- lab.monthly_rentals の中身と、それを読むときの実行計画の両方を見る。
-- 結果が合っていても Seq Scan on rental が残っていれば不合格にする。
-- 計画と結果は setup.sql で作った lab.q_plan / lab.q_rows 経由で取る
-- （ビューがまだ無いときは NULL が返るので、check.sql 自体は落ちない）。
WITH probe AS (
    SELECT lab.q_rows('SELECT * FROM lab.monthly_rentals') AS rows_text,
           lab.q_plan('SELECT * FROM lab.monthly_rentals') AS plan_text
),
checks(name, pass, detail) AS (
    SELECT 'lab.monthly_rentals が作れている',
           (SELECT rows_text FROM probe) IS NOT NULL,
           'CREATE VIEW lab.monthly_rentals AS <書き直した SELECT>; の形で作ってください'

    UNION ALL
    SELECT '結果は 2 行で、2026-06-01 が 750 件、2026-07-01 が 703 件',
           COALESCE((SELECT split_part(rows_text, E'\n', 1) LIKE '%2026-06-01%'
                        AND split_part(rows_text, E'\n', 1) LIKE '%750%'
                        AND split_part(rows_text, E'\n', 2) LIKE '%2026-07-01%'
                        AND split_part(rows_text, E'\n', 2) LIKE '%703%'
                        AND split_part(rows_text, E'\n', 3) = ''
                     FROM probe), false),
           '月の初日と件数の 2 列を、月の古い順に 2 行だけ返すようにしてください'

    UNION ALL
    SELECT '計画が rental を索引で読んでいる',
           COALESCE((SELECT plan_text LIKE '%rental%' FROM probe), false),
           'rental 表から数えてください'

    UNION ALL
    SELECT '計画に Seq Scan on rental が出ない',
           COALESCE((SELECT plan_text NOT LIKE '%Seq Scan on rental%' FROM probe), false),
           '絞り込みで rental_date に関数をかけていると、表を全部読む計画のままです。列はそのまま置いてください'
)
SELECT name, pass, CASE WHEN pass THEN NULL ELSE detail END AS detail
FROM checks;
