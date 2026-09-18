-- 取る行を決めるサブクエリで押さえ、押さえた行だけを running にする。
-- SKIP LOCKED があるので、他のワーカーが押さえている行は待たずに飛ばす。
UPDATE lab.mail_queue
   SET status = 'running',
       picked_at = now()
 WHERE job_id = (
           SELECT job_id
           FROM lab.mail_queue
           WHERE status = 'queued'
           ORDER BY job_id
           LIMIT 1
           FOR UPDATE SKIP LOCKED
       )
RETURNING job_id, customer_id;
