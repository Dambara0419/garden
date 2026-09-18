-- 中間表を作ってもらうための、両側の表。
DROP TABLE IF EXISTS lab.mini_cast;
DROP TABLE IF EXISTS lab.mini_film;
DROP TABLE IF EXISTS lab.mini_actor;

CREATE TABLE lab.mini_film (
    title       text         PRIMARY KEY,
    rental_rate numeric(4,2) NOT NULL
);

CREATE TABLE lab.mini_actor (
    actor_no integer PRIMARY KEY,
    name     text    NOT NULL
);

INSERT INTO lab.mini_film VALUES
 ('ACADEMY DINOSAUR', 0.99),
 ('ZORRO ARK',        4.99),
 ('APOLLO TEEN',      2.99);

INSERT INTO lab.mini_actor VALUES
 (1,'PENELOPE GUINESS'),
 (2,'NICK WAHLBERG'),
 (3,'ED CHASE'),
 (4,'SUSAN DAVIS');
