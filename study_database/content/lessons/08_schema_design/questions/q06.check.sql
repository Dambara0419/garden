-- 代理キーと自然キーの両方が宣言されているかを見る。
-- 重複の拒否は、実際に 2 行入れてみて確かめる。順序が大事なので 1 つの関数の中で続けて行う。
CREATE FUNCTION pg_temp.card_no_is_unique() RETURNS boolean AS $fn$
DECLARE
    ichi_gyome boolean;
    ni_gyome   boolean;
BEGIN
    BEGIN
        INSERT INTO lab.member_card (card_no, full_name) VALUES ('ZZ-999', 'SAITEN TARO');
        ichi_gyome := true;
    EXCEPTION WHEN others THEN ichi_gyome := false;
    END;
    BEGIN
        INSERT INTO lab.member_card (card_no, full_name) VALUES ('ZZ-999', 'SAITEN HANAKO');
        ni_gyome := true;
    EXCEPTION WHEN others THEN ni_gyome := false;
    END;
    -- 1 行目は入り、2 行目は拒まれるのが正しい
    RETURN ichi_gyome AND NOT ni_gyome;
END;
$fn$ LANGUAGE plpgsql;

WITH t AS (SELECT to_regclass('lab.member_card') AS rel),
checks(name, pass, detail) AS (
    SELECT '表 lab.member_card がある',
           (SELECT rel FROM t) IS NOT NULL,
           'CREATE TABLE lab.member_card (...) を lab スキーマに作ってください'

    UNION ALL
    SELECT '主キーが member_id',
           EXISTS (SELECT 1 FROM pg_constraint
                    WHERE conrelid = (SELECT rel FROM t) AND contype = 'p'
                      AND pg_get_constraintdef(oid) = 'PRIMARY KEY (member_id)'),
           'member_id を主キーにしてください。card_no を主キーにすると再発行で値が変わります'

    UNION ALL
    SELECT 'member_id の番号をデータベースが振る',
           EXISTS (SELECT 1 FROM pg_attribute
                    WHERE attrelid = (SELECT rel FROM t) AND attname = 'member_id'
                      AND NOT attisdropped AND attidentity <> ''),
           'member_id integer GENERATED ALWAYS AS IDENTITY のように書いてください'

    UNION ALL
    SELECT 'full_name が空にできない',
           EXISTS (SELECT 1 FROM pg_attribute
                    WHERE attrelid = (SELECT rel FROM t) AND attname = 'full_name'
                      AND NOT attisdropped AND attnotnull),
           'full_name text NOT NULL のように NOT NULL を付けてください'

    UNION ALL
    SELECT '同じ card_no の 2 行目を拒む',
           (SELECT rel FROM t) IS NOT NULL AND pg_temp.card_no_is_unique(),
           'card_no text NOT NULL UNIQUE のように、自然キー側にも UNIQUE を宣言してください'
)
SELECT name, pass, CASE WHEN pass THEN NULL ELSE detail END AS detail
FROM checks;
