-- この演習だけで使う会員表。学習者の SQL と同じトランザクションで作られ、
-- 採点が終わると巻き戻って消える。lab に残ることはない。
DROP VIEW  IF EXISTS lab.active_member CASCADE;
DROP TABLE IF EXISTS lab.member CASCADE;

CREATE TABLE lab.member (
    member_id integer PRIMARY KEY,
    name      text    NOT NULL,
    active    boolean NOT NULL
);

INSERT INTO lab.member (member_id, name, active) VALUES
    (1, 'AKIRA',  true),
    (2, 'BENITO', true),
    (3, 'CHIAKI', false);
