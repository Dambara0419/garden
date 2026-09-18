-- 「印を書いたか」ではなく「本当に索引に乗るか」を確かめる。
-- pg_temp.plan_of は EXPLAIN の出力を 1 つの文字列にして返す。失敗しても止まらない。
CREATE OR REPLACE FUNCTION pg_temp.plan_of(q text) RETURNS text AS $$
DECLARE
    line text;
    acc  text := '';
BEGIN
    FOR line IN EXECUTE 'EXPLAIN (COSTS OFF) ' || q LOOP
        acc := acc || line || E'\n';
    END LOOP;
    RETURN acc;
EXCEPTION
    WHEN others THEN RETURN '(エラー)';
END;
$$ LANGUAGE plpgsql;

CREATE OR REPLACE FUNCTION pg_temp.volatility_of(fn text) RETURNS text AS $$
DECLARE
    v char;
BEGIN
    SELECT p.provolatile INTO v FROM pg_proc p WHERE p.oid = fn::regprocedure;
    RETURN v;
EXCEPTION
    WHEN others THEN RETURN NULL;
END;
$$ LANGUAGE plpgsql;

WITH checks(name, pass, detail) AS (
    SELECT 'lab.tidy_code に、式に索引を張れる印が付いている',
           coalesce(pg_temp.volatility_of('lab.tidy_code(text)') = 'i', false),
           'この関数は引数だけで答えが決まります。守れるいちばん強い約束を付けてください'

    UNION ALL
    SELECT 'lab.tidy_code(code) の式に索引がある',
           EXISTS (
               SELECT 1
               FROM pg_index i
               WHERE i.indrelid = to_regclass('lab.item')
                 AND i.indexprs IS NOT NULL
                 AND pg_get_expr(i.indexprs, i.indrelid) LIKE '%tidy_code%'
           ),
           'CREATE INDEX ... ON lab.item (lab.tidy_code(code)); を実行してください'

    UNION ALL
    SELECT 'lab.cutoff() での絞り込みが索引条件になる',
           pg_temp.plan_of('SELECT count(*) FROM lab.item WHERE item_id < lab.cutoff()')
               LIKE '%Index Cond%',
           'いまは 10 万行を 1 行ずつ調べています。1 つの文の実行中は値が変わらないと約束させてください'

    UNION ALL
    SELECT 'lab.cutoff に守れない約束をしていない',
           coalesce(pg_temp.volatility_of('lab.cutoff()') = 's', false),
           'この関数は lab.setting 表を読みます。表を書き換えれば答えも変わるので、いつでも同じ値だとは約束できません'
)
SELECT name, pass, CASE WHEN pass THEN NULL ELSE detail END AS detail
FROM checks;
