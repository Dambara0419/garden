-- 学習者が作った表を、システムカタログ（pg_catalog）を見て確かめる。
-- 表そのものには問い合わせない。表がまだ無いとき、SELECT ... FROM lab.member は
-- 文そのものが実行できず、採点が「不合格」ではなく「check.sql の失敗」になってしまう。
-- to_regclass は、その名前の表が無ければ NULL を返すだけでエラーにならない。
WITH t AS (
    SELECT to_regclass('lab.member') AS relid
),
-- 主キーに含まれる列の名前を、順序に依らず比べられるよう並べ替えて集める
pk AS (
    SELECT array(
        SELECT a.attname::text
        FROM pg_constraint c
        JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = ANY (c.conkey)
        WHERE c.conrelid = (SELECT relid FROM t)::oid
          AND c.contype = 'p'
        ORDER BY a.attname
    ) AS cols
),
checks(name, pass, detail) AS (
    SELECT '表 lab.member がある',
           (SELECT relid FROM t) IS NOT NULL,
           'CREATE TABLE lab.member (...) を lab スキーマに作ってください'

    UNION ALL
    SELECT '主キーが member_id',
           (SELECT cols FROM pk) = ARRAY['member_id'],
           'member_id の型の後ろに PRIMARY KEY を付けてください'

    UNION ALL
    SELECT 'email が文字列で、空にできない',
           EXISTS (SELECT 1 FROM pg_attribute a
                    WHERE a.attrelid = (SELECT relid FROM t)::oid
                      AND a.attname = 'email'
                      AND NOT a.attisdropped
                      AND a.attnotnull
                      AND a.atttypid IN ('text'::regtype, 'varchar'::regtype)),
           'email text NOT NULL のように書いてください'

    UNION ALL
    SELECT 'email に同じ値を 2 つ入れられない',
           EXISTS (SELECT 1 FROM pg_index i
                     JOIN pg_attribute a
                       ON a.attrelid = i.indrelid AND a.attnum = i.indkey[0]
                    WHERE i.indrelid = (SELECT relid FROM t)::oid
                      AND i.indisunique
                      AND i.indnkeyatts = 1
                      AND a.attname = 'email'),
           'email の制約に UNIQUE を足してください'

    UNION ALL
    SELECT 'joined_on が日付で、空にできない',
           EXISTS (SELECT 1 FROM pg_attribute a
                    WHERE a.attrelid = (SELECT relid FROM t)::oid
                      AND a.attname = 'joined_on'
                      AND NOT a.attisdropped
                      AND a.attnotnull
                      AND a.atttypid = 'date'::regtype),
           'joined_on date NOT NULL のように書いてください'
)
-- 通った項目には detail を出さない（学習者の画面が読みやすくなる）
SELECT name, pass, CASE WHEN pass THEN NULL ELSE detail END AS detail
FROM checks;
