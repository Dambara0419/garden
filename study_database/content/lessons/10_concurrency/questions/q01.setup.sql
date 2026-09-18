-- 棚の在庫。マイナスの在庫は表そのものが受け付けないようにしてある。
-- 採点は全体が巻き戻るので、ここで作った表は採点が終わると消える。
DROP TABLE IF EXISTS lab.shelf CASCADE;

CREATE TABLE lab.shelf (
    film_id integer PRIMARY KEY,
    title   text    NOT NULL,
    on_hand integer NOT NULL CHECK (on_hand >= 0)
);

INSERT INTO lab.shelf (film_id, title, on_hand) VALUES
    (1, 'ACADEMY DINOSAUR', 4),
    (2, 'ACE GOLDFINGER',   1),
    (3, 'ADAPTATION HOLES', 0),
    (4, 'AFFAIR PREJUDICE', 7);
