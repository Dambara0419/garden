-- 選ぶべきは SERIALIZABLE。REPEATABLE READ では直列化異常が残る。
-- 設定を変えても、すでに始まっているこのトランザクション自体のレベルは変わらない。
WITH now_setting AS (
    SELECT current_setting('default_transaction_isolation') AS def,
           current_setting('transaction_isolation')         AS cur
),
checks(name, pass, detail) AS (
    SELECT '既定の分離レベルが serializable になっている',
           (SELECT def FROM now_setting) = 'serializable',
           '残っているのは直列化異常です。ダーティリードから直列化異常まで 4 つとも起きないレベルはひとつだけです'

    UNION ALL
    SELECT 'repeatable read で止めようとしていない',
           (SELECT def FROM now_setting) <> 'repeatable read',
           'REPEATABLE READ は反復不能読み取りとファントムリードを止めますが、直列化異常は止めません'

    UNION ALL
    SELECT 'いま走っているトランザクションは read committed のまま',
           (SELECT cur FROM now_setting) = 'read committed',
           '分離レベルはトランザクションが始まる瞬間に決まります。すでに始まっているこのトランザクションは変わりません'
)
SELECT name, pass, CASE WHEN pass THEN NULL ELSE detail END AS detail
FROM checks;
