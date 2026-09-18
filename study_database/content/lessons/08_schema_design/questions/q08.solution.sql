-- 3 つの決まりを、そのまま 3 つの制約として宣言する。
--   本数の範囲      → CHECK
--   退会したら消える → ON DELETE CASCADE
--   予約中は消せない → ON DELETE RESTRICT
CREATE TABLE lab.reservation (
    reservation_id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    customer_email text NOT NULL REFERENCES lab.res_customer (email) ON DELETE CASCADE,
    film_title     text NOT NULL REFERENCES lab.res_film (title)     ON DELETE RESTRICT,
    reserved_on    date    NOT NULL,
    copies         integer NOT NULL CHECK (copies BETWEEN 1 AND 5)
);
