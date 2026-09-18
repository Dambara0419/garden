-- 制約が「書かれているか」ではなく「本当に効くか」を確かめる。
-- そのために、通るはずの INSERT と通らないはずの INSERT を実際に試す。
--
-- pg_temp.accepts は、渡した文が通れば true、PostgreSQL に止められれば false を返す。
-- 例外ブロックの内側は失敗すると巻き戻るので、試しに入れた行は必ず消える。
-- 表がまだ無いときは、試すまでもなく false を返す。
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
    SELECT to_regclass('lab.loan') AS relid
),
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
        pg_temp.accepts('lab.loan',
            $q$INSERT INTO lab.loan (loan_id, member_id, film_title, days)
               VALUES (1, 1, 'ACADEMY DINOSAUR', 3)$q$) AS tadashii,
        pg_temp.accepts('lab.loan',
            $q$INSERT INTO lab.loan (loan_id, member_id, film_title, days)
               VALUES (2, 99, 'ACADEMY DINOSAUR', 3)$q$) AS inai_kaiin,
        pg_temp.accepts('lab.loan',
            $q$INSERT INTO lab.loan (loan_id, member_id, film_title, days)
               VALUES (3, 1, 'ACADEMY DINOSAUR', 0)$q$) AS days_zero
),
checks(name, pass, detail) AS (
    SELECT '表 lab.loan がある',
           (SELECT relid FROM t) IS NOT NULL,
           'CREATE TABLE lab.loan (...) を lab スキーマに作ってください'

    UNION ALL
    SELECT '主キーが loan_id',
           (SELECT cols FROM pk) = ARRAY['loan_id'],
           'loan_id の型の後ろに PRIMARY KEY を付けてください'

    UNION ALL
    SELECT 'member_id が lab.member への外部キーになっている',
           EXISTS (SELECT 1 FROM pg_constraint c
                    WHERE c.conrelid = (SELECT relid FROM t)::oid
                      AND c.contype = 'f'
                      AND c.confrelid = to_regclass('lab.member')::oid),
           'member_id の後ろに REFERENCES lab.member (member_id) を付けてください'

    UNION ALL
    SELECT '正しい貸出記録は入る',
           (SELECT tadashii FROM probe),
           '列の名前と型を問題文のとおりにしてください。制約が厳しすぎる可能性もあります'

    UNION ALL
    SELECT '登録されていない会員の記録は入らない',
           (SELECT tadashii AND NOT inai_kaiin FROM probe),
           'member_id に外部キーが無いと、存在しない会員番号でも入ってしまいます'

    UNION ALL
    SELECT 'days が 0 の記録は入らない',
           (SELECT tadashii AND NOT days_zero FROM probe),
           'days に CHECK (days >= 1) を付けてください'
)
SELECT name, pass, CASE WHEN pass THEN NULL ELSE detail END AS detail
FROM checks;
