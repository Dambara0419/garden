-- 「SECURITY DEFINER と書いたか」ではなく「apprentice が本当に合計だけ取れるか」を確かめる。
-- SET LOCAL ROLE で apprentice になって呼び、必ず元に戻す。
CREATE OR REPLACE FUNCTION pg_temp.value_as_apprentice(q text) RETURNS text AS $$
DECLARE
    v text;
BEGIN
    BEGIN
        SET LOCAL ROLE apprentice;
        EXECUTE q INTO v;
        RESET ROLE;
        RETURN v;
    EXCEPTION
        WHEN others THEN
            RESET ROLE;
            RETURN NULL;
    END;
END;
$$ LANGUAGE plpgsql;

WITH f AS (
    SELECT p.oid, p.prosecdef, p.proconfig
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'lab'
      AND p.proname = 'dept_total'
      AND p.pronargs = 1
      AND p.proargtypes[0] = 'text'::regtype
),
checks(name, pass, detail) AS (
    SELECT '関数 lab.dept_total(text) がある',
           EXISTS (SELECT 1 FROM f),
           'CREATE FUNCTION lab.dept_total(p_dept text) RETURNS numeric ... と書いてください'

    UNION ALL
    SELECT 'apprentice が呼ぶと sales の合計 600000 が返る',
           coalesce(pg_temp.value_as_apprentice($q$SELECT lab.dept_total('sales')::text$q$) = '600000', false),
           'いまは apprentice が呼ぶと表を読めずに断られます。関数を誰の権限で動かすかを指定してください'

    UNION ALL
    SELECT 'apprentice は lab.salary を直接読めない',
           NOT has_table_privilege('apprentice', 'lab.salary', 'SELECT'),
           '表そのものへの GRANT は渡さないでください。1 人ずつの金額が読めてしまいます'

    UNION ALL
    SELECT '関数が探す順番を固定している',
           (SELECT EXISTS (
                SELECT 1 FROM f, unnest(coalesce(f.proconfig, '{}')) AS c
                WHERE c LIKE 'search_path=%'
            )),
           '作成者の権限で動く関数は、SET search_path を書かないと中の表の名前を呼び出し側にすり替えられます'
)
SELECT name, pass, CASE WHEN pass THEN NULL ELSE detail END AS detail
FROM checks;
