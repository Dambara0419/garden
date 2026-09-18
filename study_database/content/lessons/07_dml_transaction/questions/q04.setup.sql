-- 演習用の台帳。採点が終わると巻き戻って消える。
DROP TABLE IF EXISTS lab.shelf CASCADE;

CREATE TABLE lab.shelf (
    film_id integer      PRIMARY KEY,
    title   text         NOT NULL,
    price   numeric(4,2) NOT NULL DEFAULT 0.99,
    note    text
);

INSERT INTO lab.shelf (film_id, title, price, note) VALUES
    ( 36, 'ARGONAUTS TOWN',    0.99, '確認済み'),
    ( 47, 'BABY HALL',         4.99, NULL),
    ( 57, 'BASIC EASY',        2.99, '店長の推し'),
    ( 70, 'BIKINI BORROWERS',  4.99, NULL),
    (128, 'CATCH AMISTAD',     0.99, '確認済み'),
    (168, 'COMANCHEROS ENEMY', 0.99, NULL);
