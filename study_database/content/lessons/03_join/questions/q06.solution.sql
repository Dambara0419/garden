-- film_actor を自己結合する。同じ film_id で、本人以外の actor_id を拾う。
-- 2 本以上で共演している相手は何度も出てくるので DISTINCT で 1 行にまとめる。
SELECT DISTINCT a.actor_id, a.first_name, a.last_name
FROM film_actor fa1
JOIN film_actor fa2 ON fa2.film_id = fa1.film_id AND fa2.actor_id <> fa1.actor_id
JOIN actor a ON a.actor_id = fa2.actor_id
WHERE fa1.actor_id = 1
ORDER BY a.actor_id;
