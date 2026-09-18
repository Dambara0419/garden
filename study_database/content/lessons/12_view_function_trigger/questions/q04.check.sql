-- 関数がまだ無いときに直接呼ぶと、文そのものが実行できず
-- 「不合格」ではなく「check.sql の失敗」になってしまう。
-- pg_temp.value_of は、呼べなければ NULL を返すだけで止まらない。
CREATE OR REPLACE FUNCTION pg_temp.value_of(q text) RETURNS text AS $$
DECLARE
    v text;
BEGIN
    EXECUTE q INTO v;
    RETURN v;
EXCEPTION
    WHEN others THEN RETURN NULL;
END;
$$ LANGUAGE plpgsql;

WITH f AS (
    SELECT p.oid
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'lab'
      AND p.proname = 'unreturned_count'
      AND p.pronargs = 1
      AND p.proargtypes[0] = 'integer'::regtype
),
checks(name, pass, detail) AS (
    SELECT '関数 lab.unreturned_count(integer) がある',
           EXISTS (SELECT 1 FROM f),
           'CREATE FUNCTION lab.unreturned_count(p_customer_id integer) RETURNS bigint ... と書いてください'

    UNION ALL
    SELECT '75 番の顧客で 3 を返す',
           pg_temp.value_of('SELECT lab.unreturned_count(75)::text') = '3',
           'return_date IS NULL の行だけを、その顧客の分だけ数えてください'

    UNION ALL
    SELECT '1 番の顧客で 1 を返す',
           pg_temp.value_of('SELECT lab.unreturned_count(1)::text') = '1',
           'customer_id の絞り込みが抜けていると、全顧客の合計になります'

    UNION ALL
    SELECT '未返却が無い顧客で 0 を返す',
           pg_temp.value_of('SELECT lab.unreturned_count(2)::text') = '0',
           'count(*) は該当が無ければ 0 を返します。NULL になるなら数え方を見直してください'
)
SELECT name, pass, CASE WHEN pass THEN NULL ELSE detail END AS detail
FROM checks;
