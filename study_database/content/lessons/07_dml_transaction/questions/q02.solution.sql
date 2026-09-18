-- WITH の中で DELETE し、その RETURNING の結果をそのまま INSERT に渡す。
-- 消える行を受け取れるのは RETURNING だけ。消してから SELECT しても、もう出てこない。
WITH moved AS (
    DELETE FROM lab.shelf
    WHERE note = '終了'
    RETURNING film_id, title, price
)
INSERT INTO lab.shelf_archive (film_id, title, price)
SELECT film_id, title, price FROM moved;
