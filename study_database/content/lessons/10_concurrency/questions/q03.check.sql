-- 設定が本当に変わったかを見る。'repeatable read' という文字列を SELECT で書いただけでは通らない。
-- 採点は 1 つのトランザクションの中で走るので、いま走っているトランザクション自体の
-- 分離レベル (transaction_isolation) は read committed のまま変わらない。それが正しい姿。
WITH now_setting AS (
    SELECT current_setting('default_transaction_isolation') AS def,
           current_setting('transaction_isolation')         AS cur
),
checks(name, pass, detail) AS (
    SELECT '既定の分離レベルが repeatable read になっている',
           (SELECT def FROM now_setting) = 'repeatable read',
           $d$SET default_transaction_isolation = 'repeatable read'; を実行してください。値を SELECT で出しても設定は変わりません$d$

    UNION ALL
    SELECT 'いま走っているトランザクションは read committed のまま',
           (SELECT cur FROM now_setting) = 'read committed',
           '分離レベルはトランザクションが始まる瞬間に決まります。すでに始まっているこのトランザクションは変わりません'
)
SELECT name, pass, CASE WHEN pass THEN NULL ELSE detail END AS detail
FROM checks;
