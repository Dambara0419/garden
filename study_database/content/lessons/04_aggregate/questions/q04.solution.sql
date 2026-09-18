-- 作品が 150 本以上あるジャンル。数えた結果で絞るので HAVING を使う
SELECT c.name, count(*) AS films
FROM film_category fc
JOIN category c ON c.category_id = fc.category_id
GROUP BY c.name
HAVING count(*) >= 150
ORDER BY films DESC, c.name;
