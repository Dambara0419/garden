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

WITH t AS (SELECT to_regclass('lab.room_booking') AS rel),
checks(name, pass, detail) AS (
    SELECT '表 lab.room_booking がある',
           (SELECT rel FROM t) IS NOT NULL,
           'CREATE TABLE lab.room_booking (...) を lab スキーマに作ってください'

    UNION ALL
    SELECT '主キーが booking_id で、番号は自動で振られる',
           EXISTS (SELECT 1 FROM pg_constraint
                    WHERE conrelid = (SELECT rel FROM t) AND contype = 'p'
                      AND pg_get_constraintdef(oid) = 'PRIMARY KEY (booking_id)')
             AND EXISTS (SELECT 1 FROM pg_attribute
                          WHERE attrelid = (SELECT rel FROM t) AND attname = 'booking_id'
                            AND NOT attisdropped AND attidentity <> ''),
           'booking_id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY のように書いてください'

    UNION ALL
    SELECT 'span が日付の範囲で、空にできない',
           EXISTS (SELECT 1 FROM pg_attribute
                    WHERE attrelid = (SELECT rel FROM t) AND attname = 'span'
                      AND NOT attisdropped AND attnotnull
                      AND atttypid = 'daterange'::regtype),
           'span daterange NOT NULL のように、期間を 1 つの値として持つ列にしてください'

    UNION ALL
    SELECT '排他制約が宣言されている',
           EXISTS (SELECT 1 FROM pg_constraint
                    WHERE conrelid = (SELECT rel FROM t) AND contype = 'x'),
           'EXCLUDE USING gist (span WITH &&) を、列の定義のあとに書いてください'

    UNION ALL
    SELECT '最初の予約は入る（3/01 から 3/05）',
           (SELECT rel FROM t) IS NOT NULL
             AND pg_temp.tameshi($q$INSERT INTO lab.room_booking (span)
                                    VALUES (daterange('2026-03-01','2026-03-05'))$q$),
           '列の名前と型を表のとおりにしてください。最初の予約まで断られています'

    UNION ALL
    SELECT '重ならない予約は入る（3/05 から 3/08）',
           (SELECT rel FROM t) IS NOT NULL
             AND pg_temp.tameshi($q$INSERT INTO lab.room_booking (span)
                                    VALUES (daterange('2026-03-05','2026-03-08'))$q$),
           '隣り合うだけの期間まで断っています。&& は重なりだけを見る演算子です'

    UNION ALL
    SELECT '重なる予約を断る（3/04 から 3/06）',
           (SELECT rel FROM t) IS NOT NULL
             AND NOT pg_temp.tameshi($q$INSERT INTO lab.room_booking (span)
                                        VALUES (daterange('2026-03-04','2026-03-06'))$q$),
           'EXCLUDE USING gist (span WITH &&) を宣言してください。UNIQUE では重なりを止められません'
)
SELECT name, pass, CASE WHEN pass THEN NULL ELSE detail END AS detail
FROM checks;
