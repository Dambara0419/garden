-- 3.00 以上の貸出を、金額の多い順に並べる
SELECT title, amount
FROM lab.intro_rentals
WHERE amount >= 3.00
ORDER BY amount DESC;
