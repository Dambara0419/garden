-- 会員名簿。email は主キーではないが、重複させたくないので UNIQUE を付ける。
CREATE TABLE lab.member (
    member_id integer PRIMARY KEY,
    email     text    NOT NULL UNIQUE,
    joined_on date    NOT NULL
);
