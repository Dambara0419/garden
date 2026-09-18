-- 題名に love を含む（大文字小文字を問わない）作品のうち、60〜120 分のもの。
-- LIKE '%love%' では 0 件になる。title がすべて大文字だから。
-- lower(title) LIKE '%love%' と書いても同じ結果になる。
SELECT title, length, rental_rate
FROM film
WHERE title ILIKE '%love%'
  AND length BETWEEN 60 AND 120
ORDER BY title;
