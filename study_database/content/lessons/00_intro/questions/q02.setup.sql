-- この演習だけで使う小さな表。
-- 採点と「実行」のたびに、学習者の SQL と同じトランザクションで作られ、
-- 終わると巻き戻って消える。lab スキーマに残ることはない。
DROP TABLE IF EXISTS lab.intro_rentals;

CREATE TABLE lab.intro_rentals (
    id     integer PRIMARY KEY,
    title  text         NOT NULL,
    days   integer      NOT NULL,
    amount numeric(5,2) NOT NULL
);

INSERT INTO lab.intro_rentals (id, title, days, amount) VALUES
    (1, 'ACADEMY DINOSAUR', 3, 0.99),
    (2, 'ALABAMA DEVIL',    5, 4.99),
    (3, 'APOLLO TEEN',      2, 2.99),
    (4, 'ALTER VICTORY',    7, 5.99),
    (5, 'ANTHEM LUKE',      1, 3.99);
