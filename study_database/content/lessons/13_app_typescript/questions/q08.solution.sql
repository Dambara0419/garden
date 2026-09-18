-- DO はその場で PL/pgSQL を動かす書き方。EXCEPTION で一意制約違反だけを捕まえる。
-- ハンドラの中では SQLSTATE にコードが、SQLERRM に PostgreSQL のメッセージが入っている。
-- 捕まえるとブロックの中の変更だけが巻き戻り、処理は止まらずに続く。
DO $$
BEGIN
    INSERT INTO lab.member (email) VALUES ('taro@example.com');
EXCEPTION WHEN unique_violation THEN
    INSERT INTO lab.signup_log (sqlstate, message, pg_message)
    VALUES (SQLSTATE, 'このメールアドレスはもう使われています', SQLERRM);
END;
$$;
