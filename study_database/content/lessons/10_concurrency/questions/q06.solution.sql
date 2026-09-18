-- 読むその文で押さえる。ここで押さえないと、読んでから書くまでの隙間が埋まらない
SELECT hold_id, film_id
FROM lab.hold
WHERE hold_id = 3
FOR UPDATE;
