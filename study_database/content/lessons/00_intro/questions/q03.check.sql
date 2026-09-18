-- 学習者が作った表を、システムカタログ（pg_catalog）を見て確かめる。
--
-- 表そのものには問い合わせないこと。SELECT ... FROM lab.reading_list と書くと、
-- 表がまだ無いときに文そのものが実行できず、採点が「不合格」ではなく
-- 「check.sql の失敗」になってしまう。
-- to_regclass は、その名前の表が無ければ NULL を返すだけでエラーにならない。
WITH target AS (
    SELECT to_regclass('lab.reading_list') AS rel
),
checks(name, pass, detail) AS (
    SELECT '表 lab.reading_list がある',
           (SELECT rel FROM target) IS NOT NULL,
           'CREATE TABLE lab.reading_list (...) を lab スキーマに作ってください'

    UNION ALL
    SELECT '主キーがある',
           EXISTS (SELECT 1 FROM pg_constraint
                    WHERE conrelid = (SELECT rel FROM target)
                      AND contype = 'p'),
           'id の型の後ろに PRIMARY KEY を付けてください'

    UNION ALL
    SELECT 'title があり、空にできない',
           EXISTS (SELECT 1 FROM pg_attribute
                    WHERE attrelid = (SELECT rel FROM target)
                      AND attname = 'title'
                      AND NOT attisdropped
                      AND attnotnull),
           'title text NOT NULL のように NOT NULL を付けてください'

    UNION ALL
    SELECT 'done が boolean で、既定値が false',
           EXISTS (SELECT 1 FROM pg_attribute a
                     JOIN pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum
                    WHERE a.attrelid = (SELECT rel FROM target)
                      AND a.attname = 'done'
                      AND NOT a.attisdropped
                      AND format_type(a.atttypid, a.atttypmod) = 'boolean'
                      AND pg_get_expr(d.adbin, d.adrelid) = 'false'),
           'done boolean NOT NULL DEFAULT false のように既定値を付けてください'
)
-- 通った項目には detail を出さない（学習者の画面が読みやすくなる）
SELECT name,
       pass,
       CASE WHEN pass THEN NULL ELSE detail END AS detail
FROM checks;
