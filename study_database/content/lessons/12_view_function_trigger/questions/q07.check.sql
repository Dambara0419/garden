-- 権限が「設定されているか」だけでなく「本当に読めるか」を確かめる。
-- SET LOCAL ROLE で apprentice になり、読んでから必ず元に戻す。
CREATE OR REPLACE FUNCTION pg_temp.rows_as_apprentice(q text) RETURNS bigint AS $$
DECLARE
    n bigint;
BEGIN
    BEGIN
        SET LOCAL ROLE apprentice;
        EXECUTE q INTO n;
        RESET ROLE;
        RETURN n;
    EXCEPTION
        WHEN others THEN
            RESET ROLE;
            RETURN -1;
    END;
END;
$$ LANGUAGE plpgsql;

WITH checks(name, pass, detail) AS (
    SELECT 'apprentice が lab スキーマを使える',
           has_schema_privilege('apprentice', 'lab', 'USAGE'),
           'GRANT USAGE ON SCHEMA lab TO apprentice; を実行してください'

    UNION ALL
    SELECT 'apprentice に表の SELECT 権限がある',
           has_table_privilege('apprentice', 'lab.weekly_report', 'SELECT'),
           'GRANT SELECT ON lab.weekly_report TO apprentice; を実行してください'

    UNION ALL
    SELECT '権限の一覧に SELECT が 1 件だけ出る',
           (SELECT count(*) FROM information_schema.table_privileges
             WHERE grantee = 'apprentice'
               AND table_schema = 'lab'
               AND table_name = 'weekly_report') = 1,
           'SELECT だけを与えてください。ALL を渡すと書き換えまで許してしまいます'

    UNION ALL
    SELECT 'apprentice が実際に 2 行読める',
           pg_temp.rows_as_apprentice('SELECT count(*) FROM lab.weekly_report') = 2,
           '表への GRANT だけでは届きません。スキーマの USAGE も要ります'

    UNION ALL
    SELECT 'apprentice は書き換えられない',
           NOT has_table_privilege('apprentice', 'lab.weekly_report', 'INSERT')
       AND NOT has_table_privilege('apprentice', 'lab.weekly_report', 'UPDATE')
       AND NOT has_table_privilege('apprentice', 'lab.weekly_report', 'DELETE'),
           '与えるのは SELECT だけにしてください'
)
SELECT name, pass, CASE WHEN pass THEN NULL ELSE detail END AS detail
FROM checks;
