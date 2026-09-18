-- 絞り込みの境目も、日付を作るところも、どちらも日本時間にそろえる。
-- 片方だけ直すと、端の日の件数がずれる。
SELECT (rental_date AT TIME ZONE 'Asia/Tokyo')::date AS nihon_no_hi,
       count(*) AS kensu
FROM rental
WHERE rental_date >= timestamptz '2026-07-26 00:00:00+09'
  AND rental_date <  timestamptz '2026-07-29 00:00:00+09'
GROUP BY 1
ORDER BY 1;
