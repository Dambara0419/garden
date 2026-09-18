-- 数が合っているかだけでなく、「触った順番」まで見る。
-- 同じトランザクションの中では、文を実行するたびにコマンド番号 (cmin) が 1 つ進む。
-- 先に更新した行の方が小さい cmin を持つので、どちらを先に触ったかが後から分かる。
WITH b AS (
    SELECT branch_id, on_hand, cmin::text::bigint AS cmd FROM lab.branch_stock
),
checks(name, pass, detail) AS (
    SELECT '駅前店（2 番）が 3 本増えて 11 になっている',
           (SELECT on_hand FROM b WHERE branch_id = 2) = 11,
           'SET on_hand = on_hand + 3 WHERE branch_id = 2 です'

    UNION ALL
    SELECT '郊外店（5 番）が 3 本減って 17 になっている',
           (SELECT on_hand FROM b WHERE branch_id = 5) = 17,
           'SET on_hand = on_hand - 3 WHERE branch_id = 5 です'

    UNION ALL
    SELECT 'ほかの支店の在庫は動いていない',
           (SELECT count(*) FROM b WHERE (branch_id, on_hand) IN ((1, 12), (7, 4))) = 2,
           'WHERE で支店を 1 つに絞ってください。2 番と 5 番だけを触ります'

    UNION ALL
    SELECT '全支店の合計が振替の前後で変わっていない',
           (SELECT sum(on_hand) FROM b) = 44,
           '振替は移すだけです。足した本数と引いた本数を同じにしてください'

    UNION ALL
    SELECT '支店番号の小さい方から先に触っている',
           (SELECT cmd FROM b WHERE branch_id = 2) < (SELECT cmd FROM b WHERE branch_id = 5),
           '2 番の UPDATE を先に実行してください。番号の大きい 5 番から触ると、逆向きの振替と輪になります。2 つの支店を 1 つの文でまとめて書くのも不可です。どちらを先に触ったかが決まりません'
)
SELECT name, pass, CASE WHEN pass THEN NULL ELSE detail END AS detail
FROM checks;
