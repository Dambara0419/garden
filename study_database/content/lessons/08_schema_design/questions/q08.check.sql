-- 宣言そのものと、宣言が実際に効いているかの両方を確かめる。
-- 文を実行して例外を捕まえる関数。入れば true、断られれば false を返す。
CREATE FUNCTION pg_temp.tameshi(bun text) RETURNS boolean AS $fn$
BEGIN
    EXECUTE bun;
    RETURN true;
EXCEPTION WHEN others THEN
    RETURN false;
END;
$fn$ LANGUAGE plpgsql;

WITH t AS (
    SELECT to_regclass('lab.reservation')  AS res,
           to_regclass('lab.res_customer') AS cus,
           to_regclass('lab.res_film')     AS flm
),
checks(name, pass, detail) AS (
    SELECT '表 lab.reservation がある',
           (SELECT res FROM t) IS NOT NULL,
           'CREATE TABLE lab.reservation (...) を lab スキーマに作ってください'

    UNION ALL
    SELECT '主キーが reservation_id で、番号は自動で振られる',
           EXISTS (SELECT 1 FROM pg_constraint
                    WHERE conrelid = (SELECT res FROM t) AND contype = 'p'
                      AND pg_get_constraintdef(oid) = 'PRIMARY KEY (reservation_id)')
             AND EXISTS (SELECT 1 FROM pg_attribute
                          WHERE attrelid = (SELECT res FROM t) AND attname = 'reservation_id'
                            AND NOT attisdropped AND attidentity <> ''),
           'reservation_id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY のように書いてください'

    UNION ALL
    SELECT '顧客を消したら予約も消える（ON DELETE CASCADE）',
           EXISTS (SELECT 1 FROM pg_constraint
                    WHERE conrelid = (SELECT res FROM t) AND confrelid = (SELECT cus FROM t)
                      AND contype = 'f' AND confdeltype = 'c'
                      AND pg_get_constraintdef(oid) LIKE 'FOREIGN KEY (customer_email)%'),
           'REFERENCES lab.res_customer (email) ON DELETE CASCADE と書いてください'

    UNION ALL
    SELECT '予約のある作品は消せない（ON DELETE RESTRICT / NO ACTION）',
           EXISTS (SELECT 1 FROM pg_constraint
                    WHERE conrelid = (SELECT res FROM t) AND confrelid = (SELECT flm FROM t)
                      AND contype = 'f' AND confdeltype IN ('r','a')
                      AND pg_get_constraintdef(oid) LIKE 'FOREIGN KEY (film_title)%'),
           'REFERENCES lab.res_film (title) ON DELETE RESTRICT と書いてください'

    UNION ALL
    SELECT '正しい予約は入る（3 本）',
           (SELECT res FROM t) IS NOT NULL
             AND pg_temp.tameshi($q$INSERT INTO lab.reservation (customer_email, film_title, reserved_on, copies)
                                    VALUES ('MARY.SMITH@sakilacustomer.org', 'ZORRO ARK', DATE '2026-03-01', 3)$q$),
           '列の名前と型を表のとおりにしてください。正しい行まで断られています'

    UNION ALL
    SELECT '0 本の予約を断る',
           (SELECT res FROM t) IS NOT NULL
             AND NOT pg_temp.tameshi($q$INSERT INTO lab.reservation (customer_email, film_title, reserved_on, copies)
                                        VALUES ('MARY.SMITH@sakilacustomer.org', 'ZORRO ARK', DATE '2026-03-01', 0)$q$),
           'copies integer NOT NULL CHECK (copies BETWEEN 1 AND 5) のように下限を宣言してください'

    UNION ALL
    SELECT '6 本の予約を断る',
           (SELECT res FROM t) IS NOT NULL
             AND NOT pg_temp.tameshi($q$INSERT INTO lab.reservation (customer_email, film_title, reserved_on, copies)
                                        VALUES ('KARL.SEAL@sakilacustomer.org', 'ACADEMY DINOSAUR', DATE '2026-03-02', 6)$q$),
           'CHECK の上限も宣言してください。5 本までです'

    UNION ALL
    SELECT '知らない顧客の予約を断る',
           (SELECT res FROM t) IS NOT NULL
             AND NOT pg_temp.tameshi($q$INSERT INTO lab.reservation (customer_email, film_title, reserved_on, copies)
                                        VALUES ('dare@example.com', 'ZORRO ARK', DATE '2026-03-03', 1)$q$),
           'customer_email に lab.res_customer への外部キーを張ってください'
)
SELECT name, pass, CASE WHEN pass THEN NULL ELSE detail END AS detail
FROM checks;
