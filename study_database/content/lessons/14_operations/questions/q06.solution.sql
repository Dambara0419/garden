-- tableoid はどの表にもある隠し列。パーティションテーブルでは「どの子表から来たか」を表す。
-- payment_date を裸のまま範囲で絞っているので、読む子表は 7 個に枝刈りされる。
-- 「月の古い順」は min(payment_date) で決める。外側の ORDER BY と lag() の中を
-- 同じ基準にしておかないと、並びが食い違う。
SELECT tableoid::regclass                                        AS partition,
       count(*)                                                  AS payments,
       count(*) - lag(count(*)) OVER (ORDER BY min(payment_date)) AS diff_from_prev
FROM payment
WHERE payment_date >= '2026-01-01'
  AND payment_date < '2026-08-01'
GROUP BY tableoid
ORDER BY min(payment_date);
