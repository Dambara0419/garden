-- 同着に同じ番号を振り、次の番号を飛ばさないのは dense_rank。
-- row_number なら同着にも 1..16 の別々の番号が付き、
-- rank なら 152 本の 2 ジャンルが 1 位で、151 本のジャンルが 3 位に飛ぶ。
SELECT c.name AS category,
       count(*) AS films,
       dense_rank() OVER (ORDER BY count(*) DESC) AS rk
FROM film_category fc
JOIN category c ON c.category_id = fc.category_id
GROUP BY c.name
ORDER BY films DESC, category;
