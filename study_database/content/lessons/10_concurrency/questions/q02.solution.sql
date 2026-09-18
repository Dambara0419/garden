-- 行を書き込んだトランザクション番号ごとにまとめて数える
SELECT count(*) AS rows
FROM lab.import_log
GROUP BY xmin
ORDER BY count(*);
