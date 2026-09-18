-- 残す変更は印より前に。
UPDATE lab.shelf SET price = 3.99 WHERE film_id = 57;

-- ここから後は取り消せる。
SAVEPOINT before_notes;

UPDATE lab.shelf SET note = '今月の特集';

-- 印の後にやったことだけが消える。値上げは残る。
ROLLBACK TO SAVEPOINT before_notes;
