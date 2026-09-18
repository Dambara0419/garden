-- PARTITION BY customer_id を忘れると、別の顧客の貸出を「前回」として拾ってしまう。
-- エラーにならず静かに間違うので、ここが要点。
SELECT customer_id,
       rental_id,
       rental_date,
       lag(rental_date) OVER (PARTITION BY customer_id ORDER BY rental_date) AS prev_rental_date
FROM rental
WHERE customer_id IN (1, 2, 3)
ORDER BY customer_id, rental_date;
