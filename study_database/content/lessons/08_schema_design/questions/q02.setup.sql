-- 節 1 から節 2 で使う「1 枚にまとめた貸出の控え」。
-- 学習者が Playground で同じ名前の表を作っていても採点が揺れないように、必ず作り直す。
-- 採点も実行もトランザクションの中なので、ここで作った表は終わると消える。
DROP TABLE IF EXISTS lab.rental_sheet;

CREATE TABLE lab.rental_sheet (
    sheet_no       integer PRIMARY KEY,
    rented_on      date         NOT NULL,
    customer_name  text         NOT NULL,
    customer_email text         NOT NULL,
    customer_city  text         NOT NULL,
    film_title     text         NOT NULL,
    film_rating    text         NOT NULL,
    rental_rate    numeric(4,2) NOT NULL,
    staff_name     text         NOT NULL,
    store_city     text         NOT NULL,
    amount         numeric(5,2) NOT NULL
);

INSERT INTO lab.rental_sheet VALUES
 ( 1,'2026-02-02','MARY SMITH',      'MARY.SMITH@sakilacustomer.org',      'Sasebo',        'ACADEMY DINOSAUR',  'PG',   0.99,'Warner Hudson','Lethbridge',0.99),
 ( 2,'2026-02-03','PATRICIA JOHNSON','PATRICIA.JOHNSON@sakilacustomer.org','San Bernardino','ACADEMY DINOSAUR',  'PG',   0.99,'Lavone Reilly','Woodridge', 0.99),
 ( 3,'2026-02-05','LINDA WILLIAMS',  'LINDA.WILLIAMS@sakilacustomer.org',  'Athenai',       'ZORRO ARK',         'NC-17',4.99,'Warner Hudson','Lethbridge',4.99),
 ( 4,'2026-02-07','MARY SMITHE',     'MARY.SMITH@sakilacustomer.org',      'Sasebo',        'APOLLO TEEN',       'PG-13',2.99,'Warner Hudson','Lethbridge',3.99),
 ( 5,'2026-02-09','KARL SEAL',       'KARL.SEAL@sakilacustomer.org',       'Cape Coral',    'ALABAMA DEVIL',     'PG-13',2.99,'Lavone Reilly','Woodridge', 2.99),
 ( 6,'2026-02-11','MARY SMITH',      'MARY.SMITH@sakilacustomer.org',      'Sasebo',        'BUCKET BROTHERHOOD','PG',   4.99,'Warner Hudson','Lethbridge',4.99),
 ( 7,'2026-02-14','ELEANOR HUNT',    'ELEANOR.HUNT@sakilacustomer.org',    'Saint-Denis',   'ACADEMY DINOSAUR',  'PG',   1.49,'Lavone Reilly','Woodridge', 1.49),
 ( 8,'2026-02-15','PATRICIA JOHNSON','PATRICIA.JOHNSON@sakilacustomer.org','San Bernardino','APOLLO TEEN',       'PG-13',2.99,'Warner Hudson','Lethbridge',2.99),
 ( 9,'2026-02-17','KARL SEAL',       'KARL.SEAL@sakilacustomer.org',       'Cape Coral',    'ACADEMY DINOSAUR',  'PG',   1.49,'Warner Hudson','Lethbridge',1.49),
 (10,'2026-02-18','ELEANOR HUNT',    'ELEANOR.HUNT@sakilacustomer.org',    'Saint-Denis',   'BUCKET BROTHERHOOD','PG',   4.99,'Lavone Reilly','Woodridge', 5.99),
 (11,'2026-02-20','MARY SMITH',      'MARY.SMITH@sakilacustomer.org',      'Sasebo',        'ALABAMA DEVIL',     'PG-13',2.99,'Lavone Reilly','Woodridge', 2.99),
 (12,'2026-02-22','KARL SEAL',       'KARL.SEAL@sakilacustomer.org',       'Cape Coral',    'ZORRO ARK',         'NC-17',4.99,'Warner Hudson','Lethbridge',4.99),
 (13,'2026-02-24','PATRICIA JOHNSON','PATRICIA.JOHNSON@sakilacustomer.org','San Bernardino','ACADEMY DINOSAUR',  'PG',   0.99,'Warner Hudson','Lethbridge',0.99),
 (14,'2026-02-26','ELEANOR HUNT',    'ELEANOR.HUNT@sakilacustomer.org',    'Saint-Denis',   'APOLLO TEEN',       'PG-13',2.99,'Lavone Reilly','Woodridge', 2.99);
