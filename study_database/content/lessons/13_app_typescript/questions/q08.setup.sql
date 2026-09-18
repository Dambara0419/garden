-- 会員表。メールアドレスに UNIQUE が付いている。1 件だけ登録済み。
DROP TABLE IF EXISTS lab.member CASCADE;
CREATE TABLE lab.member (
    member_id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    email     text NOT NULL UNIQUE
);
INSERT INTO lab.member (email) VALUES ('taro@example.com');

-- 捕まえたエラーを記録する表。最初は空。
DROP TABLE IF EXISTS lab.signup_log CASCADE;
CREATE TABLE lab.signup_log (
    sqlstate   text NOT NULL,
    message    text NOT NULL,
    pg_message text NOT NULL
);
