-- 2026 年 7 月の貸出のうち、未返却か当日返却のもの（78 行）。
--
-- 括弧が要る。AND は OR より先に結び付くので、括弧を外すと
--   (7 月 AND 未返却) OR (当日返却)
-- になり、7 月以外の当日返却まで拾ってしまう。エラーにはならず静かに増える。
--
-- 期間の上端は「8 月 1 日より前」で書く癖を付ける。<= '2026-07-31' と書くと
-- 2026-07-31 00:00:00 ちょうどまでしか含まれず、その日の時刻付きの行が落ちる。
-- （このデータの貸出は 2026-07-28 で終わっているので、今回はどちらでも 703 行になる。
--   月末に行がある月では黙って件数が変わるので、いつも < で書くほうが安全。）
SELECT rental_id, rental_date, return_date
FROM rental
WHERE rental_date >= DATE '2026-07-01'
  AND rental_date <  DATE '2026-08-01'
  AND (return_date IS NULL
       OR return_date::date = rental_date::date)
ORDER BY rental_id;
