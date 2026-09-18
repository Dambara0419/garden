-- 宣言そのものと、宣言が実際に効いているかの両方を確かめる。
-- 文を実行して例外を捕まえる関数。通れば true、断られれば false を返す。
CREATE FUNCTION pg_temp.tameshi(bun text) RETURNS boolean AS $fn$
BEGIN
    EXECUTE bun;
    RETURN true;
EXCEPTION WHEN others THEN
    RETURN false;
END;
$fn$ LANGUAGE plpgsql;

-- 86 分の行を 1 行入れて、時間表示を読み取る。入らなければ NULL を返す。
CREATE FUNCTION pg_temp.jikan() RETURNS numeric AS $fn$
DECLARE
    kekka numeric;
BEGIN
    INSERT INTO lab.disc (title, length_min) VALUES ('SAITEN DISC', 86);
    SELECT length_hours INTO kekka FROM lab.disc WHERE title = 'SAITEN DISC';
    RETURN kekka;
EXCEPTION WHEN others THEN
    RETURN NULL;
END;
$fn$ LANGUAGE plpgsql;

WITH t AS (SELECT to_regclass('lab.disc') AS rel),
checks(name, pass, detail) AS (
    SELECT '表 lab.disc がある',
           (SELECT rel FROM t) IS NOT NULL,
           'CREATE TABLE lab.disc (...) を lab スキーマに作ってください'

    UNION ALL
    SELECT '主キーが disc_id で、番号は自動で振られる',
           EXISTS (SELECT 1 FROM pg_constraint
                    WHERE conrelid = (SELECT rel FROM t) AND contype = 'p'
                      AND pg_get_constraintdef(oid) = 'PRIMARY KEY (disc_id)')
             AND EXISTS (SELECT 1 FROM pg_attribute
                          WHERE attrelid = (SELECT rel FROM t) AND attname = 'disc_id'
                            AND NOT attisdropped AND attidentity <> ''),
           'disc_id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY のように書いてください'

    UNION ALL
    SELECT 'title と length_min が空にできない',
           (SELECT count(*) FROM pg_attribute
             WHERE attrelid = (SELECT rel FROM t)
               AND attname IN ('title','length_min')
               AND NOT attisdropped AND attnotnull) = 2,
           'title text NOT NULL / length_min integer NOT NULL のように NOT NULL を付けてください'

    UNION ALL
    SELECT 'length_hours が生成列で numeric(4,2)',
           EXISTS (SELECT 1 FROM pg_attribute
                    WHERE attrelid = (SELECT rel FROM t) AND attname = 'length_hours'
                      AND NOT attisdropped AND attgenerated <> ''
                      AND format_type(atttypid, atttypmod) = 'numeric(4,2)'),
           'length_hours numeric(4,2) GENERATED ALWAYS AS (round(length_min / 60.0, 2)) のように書いてください'

    UNION ALL
    SELECT '86 分の行で length_hours が 1.43 になる',
           (SELECT rel FROM t) IS NOT NULL AND pg_temp.jikan() = 1.43,
           '式を round(length_min / 60.0, 2) にしてください。60 で割ると整数の割り算になり 1 になります'

    UNION ALL
    SELECT 'length_hours への書き込みを断る',
           (SELECT rel FROM t) IS NOT NULL
             AND NOT pg_temp.tameshi($q$INSERT INTO lab.disc (title, length_min, length_hours)
                                        VALUES ('SAITEN DISC 2', 120, 9.99)$q$),
           '普通の列にすると人が値を書き込めてしまいます。GENERATED ALWAYS AS (...) で宣言してください'
)
SELECT name, pass, CASE WHEN pass THEN NULL ELSE detail END AS detail
FROM checks;
