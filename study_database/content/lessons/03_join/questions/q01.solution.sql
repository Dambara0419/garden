-- film の language_id は番号なので、language 表をつないで名前で絞り込む
SELECT f.title, f.length
FROM film f
JOIN language l ON l.language_id = f.language_id
WHERE l.name = 'Japanese'
ORDER BY f.title;
