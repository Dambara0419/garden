-- 行ロックは pg_locks に載らない。押さえた行の xmax に、
-- ロックを取ったトランザクションの番号と強さが書き込まれる形で残る。
-- pgrowlocks はそこを読んで (どの行, どの強さ) を返してくれるので、
-- FOR UPDATE で押さえたのか、FOR SHARE や FOR KEY SHARE で読んだだけなのかを区別できる。
WITH rl AS (
    SELECT h.hold_id, p.modes
    FROM lab.pgrowlocks('lab.hold') AS p
    JOIN lab.hold AS h ON h.ctid = p.locked_row
),
checks(name, pass, detail) AS (
    SELECT '3 番の行を押さえている',
           EXISTS (SELECT 1 FROM rl WHERE hold_id = 3),
           '読む文の最後に FOR UPDATE を付けてください。ロックの指定が無いと、ただ読んだだけになります'

    UNION ALL
    SELECT 'ほかの 3 行は押さえていない',
           NOT EXISTS (SELECT 1 FROM rl WHERE hold_id <> 3),
           'WHERE hold_id = 3 で 1 行に絞ってから押さえてください'

    UNION ALL
    SELECT '値はまだ書き換えていない',
           NOT EXISTS (SELECT 1 FROM lab.hold WHERE taken_by IS NOT NULL),
           'この演習では UPDATE しません。ロック付きの SELECT だけを実行してください'

    UNION ALL
    SELECT 'これから更新するつもりの強さで押さえている',
           COALESCE((SELECT modes && ARRAY['For Update', 'For No Key Update'] FROM rl WHERE hold_id = 3), false),
           'FOR SHARE や FOR KEY SHARE では足りません。FOR SHARE どうしは共存するので、隣の窓口も同時に押さえられてしまいます。この行は taken_by しか変えないので、FOR UPDATE でも FOR NO KEY UPDATE でも構いません'
)
SELECT name, pass, CASE WHEN pass THEN NULL ELSE detail END AS detail
FROM checks;
