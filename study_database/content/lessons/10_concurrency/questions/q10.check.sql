-- ビューは「存在するか」「列が合っているか」「絞り込みが効いているか」の 3 点で見る。
-- 絞り込みは、いま誰かが待っているかどうかに関係なく効くように、
-- ビューの行数と「実際に待っている接続の数」を突き合わせて見る。
-- （章の実験の途中でこの演習を解いても落ちないようにするため）
-- 実行してみる部分は、ビューが無いときに文そのものが失敗しないよう、
-- 動的に実行する関数の中に閉じ込める。
CREATE OR REPLACE FUNCTION pg_temp.row_count(rel text) RETURNS integer AS $$
DECLARE
    n integer;
BEGIN
    IF to_regclass(rel) IS NULL THEN
        RETURN -1;            -- まだ無い
    END IF;
    EXECUTE format('SELECT count(*) FROM %s', rel) INTO n;
    RETURN n;
EXCEPTION
    WHEN others THEN RETURN -2;   -- 実行するとエラーになる
END;
$$ LANGUAGE plpgsql;

WITH v AS (
    SELECT viewname FROM pg_views WHERE schemaname = 'lab' AND viewname = 'lock_wait'
),
cols AS (
    SELECT array(
        SELECT column_name::text
        FROM information_schema.columns
        WHERE table_schema = 'lab' AND table_name = 'lock_wait'
        ORDER BY ordinal_position
    ) AS names
),
checks(name, pass, detail) AS (
    SELECT 'ビュー lab.lock_wait がある',
           EXISTS (SELECT 1 FROM v),
           'CREATE VIEW lab.lock_wait AS SELECT ... と書いてください。表ではなくビューです'

    UNION ALL
    SELECT '列が waiter_pid, blocker_pid, waiter_query の順に並んでいる',
           (SELECT names FROM cols) = ARRAY['waiter_pid', 'blocker_pid', 'waiter_query'],
           '列に AS で名前を付けてください。並び順も問題文のとおりにします'

    UNION ALL
    SELECT '待たせている相手を pg_blocking_pids で調べている',
           EXISTS (SELECT 1 FROM pg_views
                    WHERE schemaname = 'lab' AND viewname = 'lock_wait'
                      AND definition LIKE '%pg_blocking_pids%'),
           'pg_blocking_pids(pid) を使うと、待たせている相手のプロセス番号が配列で返ります'

    UNION ALL
    SELECT '待っている接続だけに絞れている',
           pg_temp.row_count('lab.lock_wait')
             = (SELECT count(*)::integer FROM pg_stat_activity
                 WHERE cardinality(pg_blocking_pids(pid)) > 0),
           'ビューの行数が、いま実際に待っている接続の数と合いません。WHERE で、待たせている相手がいる接続だけを残してください'
)
SELECT name, pass, CASE WHEN pass THEN NULL ELSE detail END AS detail
FROM checks;
