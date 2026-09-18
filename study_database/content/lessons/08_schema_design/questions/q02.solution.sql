-- この控えに 1 行しか出てこない顧客。その行を消すと連絡先がどこにも残らない。
SELECT customer_email, customer_city
FROM lab.rental_sheet
GROUP BY customer_email, customer_city
HAVING count(*) = 1;
