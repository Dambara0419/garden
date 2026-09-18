-- ポリシーが「書かれているか」ではなく「本当に行を絞るか」を確かめる。
-- SET LOCAL ROLE で apprentice になって読み、必ず元に戻す。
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
    SELECT '表に行レベルセキュリティが有効になっている',
           (SELECT c.relrowsecurity FROM pg_class c
             WHERE c.oid = to_regclass('lab.staff_memo')),
           'ALTER TABLE lab.staff_memo ENABLE ROW LEVEL SECURITY; を実行してください'

    UNION ALL
    SELECT 'SELECT に効くポリシーがある',
           EXISTS (SELECT 1 FROM pg_policies
                    WHERE schemaname = 'lab' AND tablename = 'staff_memo'
                      AND cmd IN ('SELECT', 'ALL')),
           'CREATE POLICY ... ON lab.staff_memo FOR SELECT USING (...) を書いてください'

    UNION ALL
    SELECT 'apprentice には 2 行だけが見える',
           pg_temp.rows_as_apprentice('SELECT count(*) FROM lab.staff_memo') = 2,
           'USING の条件を owner = current_user にしてください。3 行見えるなら有効化が抜けています'

    UNION ALL
    SELECT 'apprentice に他人あての申し送りは見えない',
           pg_temp.rows_as_apprentice(
               $q$SELECT count(*) FROM lab.staff_memo WHERE owner <> 'apprentice'$q$) = 0,
           'USING の条件が owner と読み手を結び付けていません。current_user と比べてください'
)
SELECT name, pass, CASE WHEN pass THEN NULL ELSE detail END AS detail
FROM checks;
