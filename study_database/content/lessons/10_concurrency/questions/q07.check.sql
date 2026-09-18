-- 取れた 1 通が正しいか、ほかの行を巻き込んでいないか、
-- そして「押さえてから、待たずに飛ばして取った」かどうかを見る。
--
-- 行ロックを取る SELECT は表に RowShareLock を残すので、押さえたことはそこで分かる。
-- 飛ばしたかどうかは 1 本の接続では再現できないので、
-- setup.sql が控えておいた「実行された文」に SKIP LOCKED があるかを見る。
WITH q AS (
    SELECT job_id, status, picked_at FROM lab.mail_queue
),
held AS (
    SELECT EXISTS (SELECT 1 FROM pg_locks
                    WHERE pid = pg_backend_pid()
                      AND relation = 'lab.mail_queue'::regclass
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
           (SELECT count(*) FROM q WHERE status = 'running') = 1,
           'LIMIT 1 で 1 件に絞ってから更新してください'

    UNION ALL
    SELECT '取ったのは queued のうち最も古い 3 番',
           (SELECT status FROM q WHERE job_id = 3) = 'running',
           'ORDER BY job_id で並べてから LIMIT 1 を付けてください'

    UNION ALL
    SELECT '取った行に picked_at が入っている',
           (SELECT picked_at IS NOT NULL FROM q WHERE job_id = 3),
           'SET に picked_at = now() を足してください'

    UNION ALL
    SELECT 'まだ順番の来ていない 4 番と 5 番はそのまま',
           (SELECT count(*) FROM q WHERE job_id IN (4, 5) AND status = 'queued') = 2,
           '2 件以上を running にしています。取るのは 1 件だけです'

    UNION ALL
    SELECT '送信済みの 1 番と 2 番を触っていない',
           (SELECT count(*) FROM q WHERE job_id IN (1, 2) AND status = 'done') = 2,
           $d$WHERE status = 'queued' で送信済みを外してください$d$

    UNION ALL
    SELECT '行を押さえてから取っている',
           (SELECT row_share FROM held),
           'サブクエリの最後に FOR UPDATE を付けてください'

    UNION ALL
    SELECT '押さえられている行は待たずに飛ばしている',
           (SELECT skips FROM submitted),
           'FOR UPDATE の後ろに SKIP LOCKED を足してください。これが無いとワーカーが 1 人ずつしか動けません'
)
SELECT name, pass, CASE WHEN pass THEN NULL ELSE detail END AS detail
FROM checks;
