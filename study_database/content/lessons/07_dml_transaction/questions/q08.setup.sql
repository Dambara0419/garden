-- 演習用の台帳。採点が終わると巻き戻って消える。
DROP TABLE IF EXISTS lab.shelf CASCADE;
DROP TABLE IF EXISTS lab.stmt_log;
DROP SEQUENCE IF EXISTS lab.stmt_seq;
DROP FUNCTION IF EXISTS lab.log_statement();

CREATE TABLE lab.shelf (
    film_id integer      PRIMARY KEY,
    title   text         NOT NULL,
    price   numeric(4,2) NOT NULL DEFAULT 0.99,
    note    text
);

INSERT INTO lab.shelf (film_id, title, price, note) VALUES
    ( 36, 'ARGONAUTS TOWN',    0.99, '確認済み'),
    ( 47, 'BABY HALL',         4.99, '破損あり'),
    ( 57, 'BASIC EASY',        2.99, '確認済み'),
    ( 70, 'BIKINI BORROWERS',  4.99, '店長の推し'),
    (168, 'COMANCHEROS ENEMY', 0.99, '取り寄せ中');

-- 採点用の仕掛け。台帳を変える文が 1 つ走るたびに、採番した番号を 1 行記録する。
-- 記録した行は ROLLBACK TO SAVEPOINT で消えるが、採番した番号は戻らない。
-- その差で「書き換えてから取り消した」ことが分かる。演習の答えには関係しない。
CREATE SEQUENCE lab.stmt_seq;

CREATE TABLE lab.stmt_log (n bigint NOT NULL, at timestamptz NOT NULL);

CREATE FUNCTION lab.log_statement() RETURNS trigger LANGUAGE plpgsql AS $fn$
BEGIN
    INSERT INTO lab.stmt_log (n, at) VALUES (nextval('lab.stmt_seq'), statement_timestamp());
    RETURN NULL;
END;
$fn$;

CREATE TRIGGER shelf_stmt_log
AFTER INSERT OR UPDATE OR DELETE ON lab.shelf
FOR EACH STATEMENT EXECUTE FUNCTION lab.log_statement();
