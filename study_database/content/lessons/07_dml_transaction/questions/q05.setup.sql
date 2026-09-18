-- 演習用の台帳と、本部から届いた価格表。どちらも採点が終わると巻き戻って消える。
DROP TABLE IF EXISTS lab.shelf CASCADE;
DROP TABLE IF EXISTS lab.price_list CASCADE;

CREATE TABLE lab.shelf (
    film_id integer      PRIMARY KEY,
    title   text         NOT NULL,
    price   numeric(4,2) NOT NULL DEFAULT 0.99,
    note    text
);

INSERT INTO lab.shelf (film_id, title, price) VALUES
    ( 36, 'ARGONAUTS TOWN',    0.99),
    ( 47, 'BABY HALL',         4.99),
    ( 57, 'BASIC EASY',        2.99),
    ( 70, 'BIKINI BORROWERS',  4.99),
    (168, 'COMANCHEROS ENEMY', 0.99);

-- 本部から届く価格表には主キーが無い。同じ作品が 2 回届くことがある。
CREATE TABLE lab.price_list (
    film_id integer      NOT NULL,
    price   numeric(4,2) NOT NULL
);

INSERT INTO lab.price_list (film_id, price) VALUES
    ( 36, 2.99),
    ( 57, 3.99),
    ( 57, 3.49),
    (100, 1.99);
