-- まだ返却されていない貸出を、貸し出したのが新しい順に 10 件。
-- 「値が無い」は = NULL ではなく IS NULL で調べる。
SELECT rental_id, customer_id, rental_date
FROM rental
WHERE return_date IS NULL
ORDER BY rental_date DESC
LIMIT 10;
