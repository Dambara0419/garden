-- film に inventory と rental を一度につなぐと、在庫の 1 行が
-- その DVD の貸出回数だけ複製される。その状態で count(i.inventory_id) を取ると
-- 在庫本数が貸出回数と同じ値になり、エラーも出ないまま間違った表ができあがる。
-- つなぐ前にそれぞれ集約すれば、どちらも 1 作品につき 1 行なので膨らみようがない。
SELECT f.title, inv.copies, rent.rentals
FROM film f
  JOIN (
      SELECT film_id, count(*) AS copies
      FROM inventory
      GROUP BY film_id
  ) AS inv ON inv.film_id = f.film_id
  JOIN (
      SELECT i.film_id, count(*) AS rentals
      FROM rental r
        JOIN inventory i ON i.inventory_id = r.inventory_id
      GROUP BY i.film_id
  ) AS rent ON rent.film_id = f.film_id
ORDER BY rent.rentals DESC, f.title
LIMIT 10;
