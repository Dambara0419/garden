-- first_value は既定のフレームでも先頭を返す。フレームの先頭がパーティションの先頭と同じだから。
-- last_value は既定のフレーム（先頭から現在行まで）の最後、つまり現在行を返してしまう。
-- 末尾まで広げて初めて「そのレーティングの最後の行」になる。
SELECT title,
       rating,
       length,
       first_value(title) OVER w AS shortest_title,
       last_value(title)  OVER w AS longest_title
FROM film
WINDOW w AS (PARTITION BY rating ORDER BY length, title
             ROWS BETWEEN UNBOUNDED PRECEDING AND UNBOUNDED FOLLOWING)
ORDER BY title;
