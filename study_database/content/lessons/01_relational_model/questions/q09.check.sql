-- 制約が「書かれているか」ではなく「本当に効くか」を確かめる。
-- pg_temp.accepts は、渡した文が通れば true、PostgreSQL に止められれば false を返す。
-- 例外ブロックの内側は失敗すると巻き戻るので、試しに入れた行は必ず消える。
CREATE OR REPLACE FUNCTION pg_temp.accepts(rel text, stmt text) RETURNS boolean AS $$
BEGIN
    IF to_regclass(rel) IS NULL THEN
        RETURN false;
    END IF;
    BEGIN
        EXECUTE stmt;
        -- 通った。入った行を残さないよう、わざと失敗させて巻き戻す
        RAISE EXCEPTION 'probe rollback' USING ERRCODE = '90001';
    EXCEPTION
        WHEN sqlstate '90001' THEN RETURN true;
        WHEN others           THEN RETURN false;
    END;
END;
$$ LANGUAGE plpgsql;

WITH t AS (
    SELECT to_regclass('lab.daily_sales') AS relid
),
-- 主キーの列名を、書いた順に依らず比べられるよう並べ替えて集める
pk AS (
    SELECT array(
        SELECT a.attname::text
        FROM pg_constraint c
        JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = ANY (c.conkey)
        WHERE c.conrelid = (SELECT relid FROM t)::oid
          AND c.contype = 'p'
        ORDER BY a.attname
    ) AS cols
),
probe AS (
    SELECT
        pg_temp.accepts('lab.daily_sales',
            $q$INSERT INTO lab.daily_sales (store_id, sales_on, amount, memo)
               VALUES (1, DATE '2026-07-01', 12345.60, NULL)$q$) AS tadashii,
        pg_temp.accepts('lab.daily_sales',
            $q$INSERT INTO lab.daily_sales (store_id, sales_on, amount, memo)
               VALUES (1, DATE '2026-07-02', -1.00, NULL)$q$) AS mainasu,
        pg_temp.accepts('lab.daily_sales',
            $q$INSERT INTO lab.daily_sales (store_id, sales_on, amount, memo)
               VALUES (1, DATE '2026-07-03', 100.00, NULL);
               INSERT INTO lab.daily_sales (store_id, sales_on, amount, memo)
               VALUES (1, DATE '2026-07-03', 200.00, NULL)$q$) AS nijuu
),
checks(name, pass, detail) AS (
    SELECT '表 lab.daily_sales がある',
           (SELECT relid FROM t) IS NOT NULL,
           'CREATE TABLE lab.daily_sales (...) を lab スキーマに作ってください'

    UNION ALL
    SELECT '主キーが store_id と sales_on の 2 列',
           (SELECT cols FROM pk) = ARRAY['sales_on', 'store_id'],
           '列の定義の後ろに PRIMARY KEY (store_id, sales_on) と書いてください'

    UNION ALL
    SELECT 'amount が numeric で、空にできない',
           EXISTS (SELECT 1 FROM pg_attribute a
                    WHERE a.attrelid = (SELECT relid FROM t)::oid
                      AND a.attname = 'amount'
                      AND NOT a.attisdropped
                      AND a.attnotnull
                      AND a.atttypid = 'numeric'::regtype),
           'amount numeric(10,2) NOT NULL のように書いてください'

    UNION ALL
    SELECT 'memo は空でもよい',
           EXISTS (SELECT 1 FROM pg_attribute a
                    WHERE a.attrelid = (SELECT relid FROM t)::oid
                      AND a.attname = 'memo'
                      AND NOT a.attisdropped
                      AND NOT a.attnotnull),
           'memo には NOT NULL を付けないでください'

    UNION ALL
    SELECT '正しい売上の行は入る',
           (SELECT tadashii FROM probe),
           '列の名前と型を問題文のとおりにしてください。制約が厳しすぎる可能性もあります'

    UNION ALL
    SELECT '金額が負の行は入らない',
           (SELECT tadashii AND NOT mainasu FROM probe),
           'amount に CHECK (amount >= 0) を付けてください'

    UNION ALL
    SELECT '同じ店舗の同じ日を 2 行入れられない',
           (SELECT tadashii AND NOT nijuu FROM probe),
           '(store_id, sales_on) の組を主キーにすると、2 行目が断られます'
)
SELECT name, pass, CASE WHEN pass THEN NULL ELSE detail END AS detail
FROM checks;
