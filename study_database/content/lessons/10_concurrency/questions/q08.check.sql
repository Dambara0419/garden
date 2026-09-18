-- 取るべきは 6 番。実行してよい時刻を過ぎた queued のうち、
-- いちばん急ぎ（priority = 2）で、その中で run_after がいちばん古い。
-- 3 番は priority = 1 だが、実行予定が 1 時間先なのでまだ取ってはいけない。
--
-- 飛ばしたかどうかは 1 本の接続では再現できないので、
-- setup.sql が控えておいた「実行された文」に SKIP LOCKED があるかを見る。
WITH t AS (
    SELECT task_id, status FROM lab.task
),
held AS (
    SELECT EXISTS (SELECT 1 FROM pg_locks
                    WHERE pid = pg_backend_pid()
                      AND relation = 'lab.task'::regclass
                      AND mode = 'RowShareLock') AS row_share
),
submitted AS (
    -- コメントを落としてから探す
    SELECT COALESCE(bool_or(
               regexp_replace(
                   regexp_replace(sql, '--[^\n]*', ' ', 'g'),
                   '/\*.*?\*/', ' ', 'gs')
               ~* 'for\s+update\M[\s\S]*\mskip\s+locked'), false) AS skips
    FROM lab.submitted_sql
),
checks(name, pass, detail) AS (
    SELECT 'running になった行がちょうど 1 つ',
           (SELECT count(*) FROM t WHERE status = 'running') = 1,
           'LIMIT 1 で 1 件に絞ってから更新してください'

    UNION ALL
    SELECT 'まだ時刻の来ていない 3 番を取っていない',
           (SELECT status FROM t WHERE task_id = 3) = 'queued',
           '3 番は priority が 1 でいちばん急ぎに見えますが、実行予定は 1 時間先です。run_after <= now() を条件に足してください'

    UNION ALL
    SELECT '取ったのは 6 番（実行できるもののうち最も急ぎで、最も古い）',
           (SELECT status FROM t WHERE task_id = 6) = 'running',
           'ORDER BY priority, run_after の 2 段で並べてください。priority だけで並べると、同じ優先度の中の順番が決まりません'

    UNION ALL
    SELECT '終わっている 1 番を触っていない',
           (SELECT status FROM t WHERE task_id = 1) = 'done',
           $d$WHERE status = 'queued' で終わった仕事を外してください$d$

    UNION ALL
    SELECT '行を押さえてから取っている',
           (SELECT row_share FROM held),
           'サブクエリの最後に FOR UPDATE を付けてください'

    UNION ALL
    SELECT '押さえられている行は待たずに飛ばしている',
           (SELECT skips FROM submitted),
           'FOR UPDATE の後ろに SKIP LOCKED を足してください。これが無いと、先を越されたワーカーはただ待つだけになります'
)
SELECT name, pass, CASE WHEN pass THEN NULL ELSE detail END AS detail
FROM checks;
