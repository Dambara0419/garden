-- 候補は「まだ取られていない」かつ「実行してよい時刻を過ぎた」行。
-- 優先度が同じなら古い順。押さえるのは 1 件で、他人の押さえた行は飛ばす。
UPDATE lab.task
   SET status = 'running'
 WHERE task_id = (
           SELECT task_id
           FROM lab.task
           WHERE status = 'queued'
             AND run_after <= now()
           ORDER BY priority, run_after
           LIMIT 1
           FOR UPDATE SKIP LOCKED
       )
RETURNING task_id, title;
