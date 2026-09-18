-- 更新する表は UPDATE の後ろ、参照するだけの表は FROM に書く。
-- WHERE には結合条件（p.film_id = s.film_id）と絞り込み（2 回届いた作品を外す）を並べる。
-- FROM 側が 1 行に絞れていないと、どちらの値段が入るかは決まらない。
UPDATE lab.shelf s
SET price = p.price
FROM lab.price_list p
WHERE p.film_id = s.film_id
  AND p.film_id NOT IN (
      SELECT film_id FROM lab.price_list GROUP BY film_id HAVING count(*) > 1
  );
