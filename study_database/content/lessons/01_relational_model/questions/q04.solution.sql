-- member_id は lab.member への外部キー。
-- days の下限は CHECK で表す。どちらも入口で弾かれる。
CREATE TABLE lab.loan (
    loan_id    integer PRIMARY KEY,
    member_id  integer NOT NULL REFERENCES lab.member (member_id),
    film_title text    NOT NULL,
    days       integer NOT NULL CHECK (days >= 1)
);
