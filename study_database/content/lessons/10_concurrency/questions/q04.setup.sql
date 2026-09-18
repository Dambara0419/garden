-- 取り置きの予約。今は同じ作品・同じ受け取り日を 2 件入れられてしまう。
DROP TABLE IF EXISTS lab.booking CASCADE;

CREATE TABLE lab.booking (
    booking_id  integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    film_id     integer NOT NULL,
    pickup_on   date    NOT NULL,
    customer_id integer NOT NULL
);

INSERT INTO lab.booking (film_id, pickup_on, customer_id) VALUES
    (1, DATE '2026-08-01', 10),
    (1, DATE '2026-08-02', 11),
    (2, DATE '2026-08-01', 12);
