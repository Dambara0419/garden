-- この演習だけで使う値段表と記録先。学習者の SQL と同じトランザクションで作られ、
-- 採点が終わると巻き戻って消える。lab に残ることはない。
DROP TABLE IF EXISTS lab.price_log CASCADE;
DROP TABLE IF EXISTS lab.price CASCADE;
DROP FUNCTION IF EXISTS lab.log_price() CASCADE;

CREATE TABLE lab.price (
    film_id integer       PRIMARY KEY,
    title   text          NOT NULL,
    amount  numeric(5,2)  NOT NULL
);

CREATE TABLE lab.price_log (
    film_id     integer      NOT NULL,
    old_amount  numeric(5,2) NOT NULL,
    new_amount  numeric(5,2) NOT NULL,
    changed_at  timestamptz  NOT NULL DEFAULT now()
);

INSERT INTO lab.price (film_id, title, amount) VALUES
    (1, 'ACADEMY DINOSAUR', 0.99),
    (2, 'ACE GOLDFINGER',   4.99);
