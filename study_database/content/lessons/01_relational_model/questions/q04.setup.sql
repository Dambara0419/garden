-- この演習だけで使う会員名簿。学習者の SQL と同じトランザクションで作られ、
-- 採点が終わると巻き戻って消える。lab に残ることはない。
DROP TABLE IF EXISTS lab.loan CASCADE;
DROP TABLE IF EXISTS lab.member CASCADE;

CREATE TABLE lab.member (
    member_id integer PRIMARY KEY,
    email     text    NOT NULL UNIQUE,
    joined_on date    NOT NULL
);

INSERT INTO lab.member (member_id, email, joined_on) VALUES
    (1, 'mary@example.com',  '2026-01-10'),
    (2, 'akira@example.com', '2026-03-02');
