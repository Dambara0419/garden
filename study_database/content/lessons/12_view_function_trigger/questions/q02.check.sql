-- 「WITH CHECK OPTION と書いてあるか」ではなく「本当に断るか」を確かめる。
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

CREATE OR REPLACE FUNCTION pg_temp.rows_of(q text) RETURNS bigint AS $$
DECLARE
    n bigint;
BEGIN
    EXECUTE q INTO n;
    RETURN n;
EXCEPTION
    WHEN others THEN RETURN -1;
END;
$$ LANGUAGE plpgsql;

WITH v AS (
    SELECT c.relkind
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'lab' AND c.relname = 'active_member'
),
probe AS (
    SELECT
        pg_temp.rows_of('SELECT count(*) FROM lab.active_member') AS n_rows,
        pg_temp.accepts('lab.active_member',
            $q$INSERT INTO lab.active_member (member_id, name, active)
               VALUES (9, 'DORA', true)$q$) AS ok_active,
        pg_temp.accepts('lab.active_member',
            $q$INSERT INTO lab.active_member (member_id, name, active)
               VALUES (9, 'DORA', false)$q$) AS ng_inactive,
        pg_temp.accepts('lab.active_member',
            $q$UPDATE lab.active_member SET active = false WHERE member_id = 1$q$) AS ng_retire
),
checks(name, pass, detail) AS (
    SELECT 'ビュー lab.active_member がある',
           (SELECT relkind FROM v) = 'v',
           'CREATE VIEW lab.active_member AS SELECT ... と書いてください（表ではなくビューです）'

    UNION ALL
    SELECT '在籍中の 2 行だけが見える',
           (SELECT n_rows FROM probe) = 2,
           '在籍中（active が true）の行だけに絞ってください'

    UNION ALL
    SELECT '在籍中の会員は登録できる',
           (SELECT ok_active FROM probe),
           '条件が厳しすぎます。在籍中の会員の登録は通してください'

    UNION ALL
    SELECT '休会中の会員は登録できない',
           (SELECT ok_active AND NOT ng_inactive FROM probe),
           'いまは休会中の行も素通りしています。ビューの条件で書き込みを検査させてください'

    UNION ALL
    SELECT '登録済みの会員を休会中に付け替えられない',
           (SELECT ok_active AND NOT ng_retire FROM probe),
           '書き込みの検査は UPDATE にも効きます。付いていれば自然に断られます'
)
SELECT name, pass, CASE WHEN pass THEN NULL ELSE detail END AS detail
FROM checks;
