-- 値が合っているかだけでなく、「1 文で減らしたか」も見る。
-- 同じトランザクションの中では、文を実行するたびにコマンド番号 (cmin) が 1 つ進む。
-- 1 つの UPDATE で 3 行とも書き直したなら、3 行の cmin はすべて同じ値になる。
-- 行ごとに文を分けると cmin がばらけるので、そこで見分けられる。
WITH s AS (
    SELECT film_id, on_hand, cmin::text AS cmd FROM lab.shelf
),
checks(name, pass, detail) AS (
    SELECT '在庫のあった 3 行が 1 本ずつ減っている',
           (SELECT count(*) FROM s
             WHERE (film_id, on_hand) IN ((1, 3), (2, 0), (4, 6))) = 3,
           'SET on_hand = on_hand - 1 と書くと、その文が走る瞬間の値から引けます'

    UNION ALL
    SELECT '在庫 0 の 3 番はそのまま 0',
           (SELECT on_hand FROM s WHERE film_id = 3) = 0,
           'WHERE on_hand > 0 で在庫 0 の行を外してください。外さないと CHECK 制約に断られます'

    UNION ALL
    SELECT '行が増えても減ってもいない',
           (SELECT count(*) FROM s) = 4,
           'UPDATE で行数は変わりません。DELETE や INSERT を書いていませんか'

    UNION ALL
    SELECT '減らしたのは 1 つの UPDATE 文',
           (SELECT count(DISTINCT cmd) FROM s WHERE film_id IN (1, 2, 4)) = 1,
           '作品ごとに文を分けています。文と文の隙間でレジが動くので、1 文にまとめてください'
)
SELECT name, pass, CASE WHEN pass THEN NULL ELSE detail END AS detail
FROM checks;
