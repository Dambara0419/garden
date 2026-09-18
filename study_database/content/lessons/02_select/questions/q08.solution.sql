-- 2026-07-25 以降の貸出を、状態付きで古い順に並べる（107 行）。
-- 表示は日付だけにするが、並べ替えは時刻まで持っている rental_date で行う。
SELECT rental_id,
       rental_date::date AS rental_day,
       CASE WHEN return_date IS NULL THEN '未返却' ELSE '返却済み' END AS status
FROM rental
WHERE rental_date >= DATE '2026-07-25'
ORDER BY rental_date, rental_id;
