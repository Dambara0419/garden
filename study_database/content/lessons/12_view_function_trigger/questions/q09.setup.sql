-- この演習だけで使う申し送り表。読み取りの権限は最初から開けてある。
-- 採点は全体が巻き戻るので、lab には残らない。
DROP TABLE IF EXISTS lab.staff_memo CASCADE;

CREATE TABLE lab.staff_memo (
    id    integer PRIMARY KEY,
    owner text    NOT NULL,
    body  text    NOT NULL
);

INSERT INTO lab.staff_memo (id, owner, body) VALUES
    (1, 'apprentice', '2 番棚の並べ替えを引き継ぎます'),
    (2, 'postgres',   '棚卸しの日程は来週決めます'),
    (3, 'apprentice', '返却ポストの鍵を交換しました');

GRANT USAGE ON SCHEMA lab TO apprentice;
GRANT SELECT ON lab.staff_memo TO apprentice;
