-- この演習だけで使う給与表。apprentice の権限も必ず「スキーマの USAGE だけ」から始める。
-- 採点は全体が巻き戻るので、ここでの REVOKE も GRANT も後に残らない。
DROP FUNCTION IF EXISTS lab.dept_total(text) CASCADE;
DROP TABLE    IF EXISTS lab.salary CASCADE;

CREATE TABLE lab.salary (
    staff_name text         PRIMARY KEY,
    dept       text         NOT NULL,
    amount     numeric(9,0) NOT NULL
);

INSERT INTO lab.salary (staff_name, dept, amount) VALUES
    ('AKIRA',  'sales', 320000),
    ('BENITO', 'sales', 280000),
    ('CHIAKI', 'store', 250000);

REVOKE ALL ON ALL TABLES IN SCHEMA lab FROM apprentice;
REVOKE ALL ON SCHEMA lab FROM apprentice;
GRANT USAGE ON SCHEMA lab TO apprentice;
