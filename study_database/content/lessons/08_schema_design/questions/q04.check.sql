-- 学習者が作った 3 つの表を、システムカタログを見て確かめる。
-- 表そのものには問い合わせない。表が無いときに文が実行できなくなるのを避けるため。
WITH t AS (
    SELECT to_regclass('lab.supplier')      AS sup,
           to_regclass('lab.item')          AS itm,
           to_regclass('lab.purchase_line') AS lin
),
checks(name, pass, detail) AS (
    SELECT '3 つの表がそろっている',
           (SELECT sup IS NOT NULL AND itm IS NOT NULL AND lin IS NOT NULL FROM t),
           'lab.supplier / lab.item / lab.purchase_line の 3 つを lab スキーマに作ってください'

    UNION ALL
    SELECT 'lab.supplier の主キーが supplier_code',
           EXISTS (SELECT 1 FROM pg_constraint
                    WHERE conrelid = (SELECT sup FROM t) AND contype = 'p'
                      AND pg_get_constraintdef(oid) = 'PRIMARY KEY (supplier_code)'),
           'supplier_code text PRIMARY KEY のように、仕入れ先コードを主キーにしてください'

    UNION ALL
    SELECT 'lab.item の主キーが item_code',
           EXISTS (SELECT 1 FROM pg_constraint
                    WHERE conrelid = (SELECT itm FROM t) AND contype = 'p'
                      AND pg_get_constraintdef(oid) = 'PRIMARY KEY (item_code)'),
           'item_code text PRIMARY KEY のように、商品コードを主キーにしてください'

    UNION ALL
    SELECT 'lab.purchase_line の主キーが line_no',
           EXISTS (SELECT 1 FROM pg_constraint
                    WHERE conrelid = (SELECT lin FROM t) AND contype = 'p'
                      AND pg_get_constraintdef(oid) = 'PRIMARY KEY (line_no)'),
           'line_no integer PRIMARY KEY のように、行番号を主キーにしてください'

    UNION ALL
    SELECT 'supplier_code が lab.supplier を参照している',
           EXISTS (SELECT 1 FROM pg_constraint
                    WHERE conrelid = (SELECT lin FROM t)
                      AND confrelid = (SELECT sup FROM t)
                      AND contype = 'f'
                      AND pg_get_constraintdef(oid) LIKE 'FOREIGN KEY (supplier_code)%'),
           'supplier_code text NOT NULL REFERENCES lab.supplier (supplier_code) のように外部キーを張ってください'

    UNION ALL
    SELECT 'item_code が lab.item を参照している',
           EXISTS (SELECT 1 FROM pg_constraint
                    WHERE conrelid = (SELECT lin FROM t)
                      AND confrelid = (SELECT itm FROM t)
                      AND contype = 'f'
                      AND pg_get_constraintdef(oid) LIKE 'FOREIGN KEY (item_code)%'),
           'item_code text NOT NULL REFERENCES lab.item (item_code) のように外部キーを張ってください'

    UNION ALL
    SELECT 'lab.supplier の name と email が空にできない',
           (SELECT count(*) FROM pg_attribute
             WHERE attrelid = (SELECT sup FROM t)
               AND attname IN ('name','email')
               AND NOT attisdropped AND attnotnull) = 2,
           'name text NOT NULL / email text NOT NULL のように NOT NULL を付けてください'

    UNION ALL
    SELECT 'lab.item の item_name が空にできない',
           EXISTS (SELECT 1 FROM pg_attribute
                    WHERE attrelid = (SELECT itm FROM t) AND attname = 'item_name'
                      AND NOT attisdropped AND attnotnull),
           'item_name text NOT NULL のように NOT NULL を付けてください'

    UNION ALL
    SELECT 'lab.purchase_line の 5 列が空にできない',
           (SELECT count(*) FROM pg_attribute
             WHERE attrelid = (SELECT lin FROM t)
               AND attname IN ('ordered_on','supplier_code','item_code','unit_price','qty')
               AND NOT attisdropped AND attnotnull) = 5,
           'ordered_on / supplier_code / item_code / unit_price / qty のすべてに NOT NULL を付けてください'

    UNION ALL
    SELECT '商品名が lab.purchase_line に残っていない',
           (SELECT lin FROM t) IS NOT NULL
             AND NOT EXISTS (SELECT 1 FROM pg_attribute
                              WHERE attrelid = (SELECT lin FROM t)
                                AND attname = 'item_name' AND NOT attisdropped),
           '商品名は item_code が決める事実なので lab.item だけに置きます。lab.purchase_line からは外してください'

    UNION ALL
    SELECT '単価が lab.purchase_line に numeric(6,2) で残っている',
           EXISTS (SELECT 1 FROM pg_attribute
                    WHERE attrelid = (SELECT lin FROM t) AND attname = 'unit_price'
                      AND NOT attisdropped
                      AND format_type(atttypid, atttypmod) = 'numeric(6,2)'),
           '単価はその発注で支払った金額なので lab.purchase_line に unit_price numeric(6,2) として残してください'

    UNION ALL
    SELECT '単価を lab.item に移していない',
           (SELECT itm FROM t) IS NOT NULL
             AND NOT EXISTS (SELECT 1 FROM pg_attribute
                              WHERE attrelid = (SELECT itm FROM t)
                                AND attname = 'unit_price' AND NOT attisdropped),
           '単価は商品では決まりません。lab.item に移すと、値上げのたびに過去の発注の金額が変わってしまいます'
)
SELECT name, pass, CASE WHEN pass THEN NULL ELSE detail END AS detail
FROM checks;
