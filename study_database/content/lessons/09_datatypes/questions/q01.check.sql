-- 学習者が作った表を、システムカタログを見て確かめる。
-- 表そのものには問い合わせない。表が無いときに文が実行できず、
-- 採点が「不合格」ではなく「check.sql の失敗」になってしまうため。
-- to_regclass はその名前の表が無ければ NULL を返すだけでエラーにならない。
WITH target AS (
    SELECT to_regclass('lab.invoice_line') AS rel
),
col AS (
    SELECT a.attname,
           a.attnum,
           format_type(a.atttypid, a.atttypmod) AS typ,
           a.attnotnull,
           pg_get_expr(d.adbin, d.adrelid) AS defexpr
    FROM pg_attribute a
    LEFT JOIN pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum
    WHERE a.attrelid = (SELECT rel FROM target)
      AND a.attnum > 0 AND NOT a.attisdropped
),
checks(name, pass, detail) AS (
    SELECT '表 lab.invoice_line がある',
           (SELECT rel FROM target) IS NOT NULL,
           'CREATE TABLE lab.invoice_line (...) を lab スキーマに作ってください'

    UNION ALL
    SELECT 'line_id が uuid 型',
           EXISTS (SELECT 1 FROM col WHERE attname = 'line_id' AND typ = 'uuid'),
           'line_id の型は uuid です。text や character(36) では採点に通りません'

    UNION ALL
    SELECT 'line_id が主キー',
           EXISTS (SELECT 1 FROM pg_constraint c
                    WHERE c.conrelid = (SELECT rel FROM target)
                      AND c.contype = 'p'
                      AND c.conkey = ARRAY[(SELECT attnum FROM col WHERE attname = 'line_id')]::smallint[]),
           'line_id の型の後ろに PRIMARY KEY を付けてください'

    UNION ALL
    SELECT 'line_id の既定値が uuidv7()',
           EXISTS (SELECT 1 FROM col WHERE attname = 'line_id' AND defexpr = 'uuidv7()'),
           '省いたときに自動で入るよう DEFAULT uuidv7() を付けてください。uuidv4() は生成時刻順になりません'

    UNION ALL
    SELECT 'item が text で NOT NULL',
           EXISTS (SELECT 1 FROM col WHERE attname = 'item' AND typ = 'text' AND attnotnull),
           'item text NOT NULL のように書いてください'

    UNION ALL
    SELECT 'amount が numeric(10,2) で NOT NULL',
           EXISTS (SELECT 1 FROM col
                    WHERE attname = 'amount' AND typ = 'numeric(10,2)' AND attnotnull),
           'amount numeric(10,2) NOT NULL です。double precision は合計に誤差が出るので使えません'
)
-- 通った項目には detail を出さない（学習者の画面が読みやすくなる）
SELECT name, pass, CASE WHEN pass THEN NULL ELSE detail END AS detail
FROM checks;
