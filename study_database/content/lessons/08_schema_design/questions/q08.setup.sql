-- 予約表が参照する 2 つの表。
DROP TABLE IF EXISTS lab.reservation;
DROP TABLE IF EXISTS lab.res_customer;
DROP TABLE IF EXISTS lab.res_film;

CREATE TABLE lab.res_customer (
    email text PRIMARY KEY,
    name  text NOT NULL
);

CREATE TABLE lab.res_film (
    title text PRIMARY KEY
);

INSERT INTO lab.res_customer VALUES
 ('MARY.SMITH@sakilacustomer.org',  'MARY SMITH'),
 ('KARL.SEAL@sakilacustomer.org',   'KARL SEAL');

INSERT INTO lab.res_film VALUES
 ('ACADEMY DINOSAUR'),
 ('ZORRO ARK');
