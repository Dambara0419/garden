-- timestamptz は「瞬間」を持つ。どのタイムゾーンの壁掛け時計で見るかで日付が変わる。
-- AT TIME ZONE でそのタイムゾーンの日時にしてから ::date で日付を取り出し、食い違う行を数える。
SELECT count(*) FILTER (
           WHERE (payment_date AT TIME ZONE 'UTC')::date
              <> (payment_date AT TIME ZONE 'Asia/Tokyo')::date
       ) AS shifted,
       count(*) AS total,
       round(100.0 * count(*) FILTER (
                 WHERE (payment_date AT TIME ZONE 'UTC')::date
                    <> (payment_date AT TIME ZONE 'Asia/Tokyo')::date
             ) / count(*), 1) AS pct
FROM payment;
