-- 1 回の走査で 3 通りの数え方をする。FILTER は第 4 章で扱った書き方。
-- 4 列目がプランナの「独立仮定」による見積り。3 列目の実測と比べる。
SELECT count(*) FILTER (WHERE rental_date >= '2026-07-01')                                AS rented_since_july,
       count(*) FILTER (WHERE return_date >= '2026-07-01')                                AS returned_since_july,
       count(*) FILTER (WHERE rental_date >= '2026-07-01'
                          AND return_date >= '2026-07-01')                                AS both_conditions,
       round(count(*) FILTER (WHERE rental_date >= '2026-07-01')::numeric
             * count(*) FILTER (WHERE return_date >= '2026-07-01')
             / count(*), 2)                                                               AS independent_guess
FROM rental;
