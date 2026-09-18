-- -> は jsonb のまま返すので続けてたどれる。値がほしい最後だけ ->> にする。
-- device を持たない行では ->> が NULL を返すので、coalesce で 'unknown' にまとめる。
-- coalesce を書かないと、その 3 件が GROUP BY の NULL の組になって OS 名が空欄になる。
SELECT coalesce(payload -> 'device' ->> 'os', 'unknown') AS os,
       count(*) AS kensu
FROM lab.app_event
GROUP BY 1
ORDER BY kensu DESC;
