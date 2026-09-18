-- レーティングごとの作品数を、多い順に
SELECT rating, count(*) AS films
FROM film
GROUP BY rating
ORDER BY films DESC;
