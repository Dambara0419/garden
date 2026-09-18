-- 制約が「書かれているか」ではなく「本当に効くか」を確かめる。
-- pg_temp.accepts は、渡した文が通れば true、PostgreSQL に止められれば false を返す。
-- 例外ブロックの内側は失敗すると巻き戻るので、試しに入れた行は必ず消える。
CREATE OR REPLACE FUNCTION pg_temp.accepts(rel text, stmt text) RETURNS boolean AS $$
BEGIN
    IF to_regclass(rel) IS NULL THEN
        RETURN false;
    END IF;
    BEGIN
        EXECUTE stmt;
        -- 通った。入った行を残さないよう、わざと失敗させて巻き戻す
        RAISE EXCEPTION 'probe rollback' USING ERRCODE = '90001';
    EXCEPTION
        WHEN sqlstate '90001' THEN RETURN true;
        WHEN others           THEN RETURN false;
    END;
END;
$$ LANGUAGE plpgsql;

WITH t AS (
    SELECT to_regclass('lab.booking') AS relid
),
-- (film_id, pickup_on) の 2 列を鍵にした一意のインデックスがあるか。
-- UNIQUE 制約でも CREATE UNIQUE INDEX でも、ここに現れる。
uniq AS (
    SELECT EXISTS (
        SELECT 1
        FROM pg_index i
        WHERE i.indrelid = (SELECT relid FROM t)::oid
          AND i.indisunique
          AND i.indnkeyatts = 2
          AND (SELECT array(
                   SELECT a.attname::text
                   FROM pg_attribute a
                   WHERE a.attrelid = i.indrelid AND a.attnum = ANY (i.indkey)
                   ORDER BY a.attname
               )) = ARRAY['film_id', 'pickup_on']
    ) AS ok
),
probe AS (
    SELECT
        pg_temp.accepts('lab.booking',
            $q$INSERT INTO lab.booking (film_id, pickup_on, customer_id)
               VALUES (1, DATE '2026-08-01', 99)$q$) AS nijuu,
        pg_temp.accepts('lab.booking',
            $q$INSERT INTO lab.booking (film_id, pickup_on, customer_id)
               VALUES (1, DATE '2026-09-09', 99)$q$) AS betsubi
),
checks(name, pass, detail) AS (
    SELECT '表 lab.booking がある',
           (SELECT relid FROM t) IS NOT NULL,
           '表を消してしまったときは、もう一度この演習を開き直してください'

    UNION ALL
    SELECT 'film_id と pickup_on の組に一意の制約がある',
           (SELECT ok FROM uniq),
           'ALTER TABLE lab.booking ADD CONSTRAINT ... UNIQUE (film_id, pickup_on) を実行してください'

    UNION ALL
    SELECT 'すでにあった 3 行が残っている',
           (SELECT count(*) FROM lab.booking) = 3,
           '表を作り直すと予約が消えます。ALTER TABLE で条件だけを足してください'

    UNION ALL
    SELECT '同じ作品の同じ日を 2 件目として入れられない',
           (SELECT NOT nijuu FROM probe),
           '(film_id, pickup_on) の組を UNIQUE にすると、2 件目が断られます'

    UNION ALL
    SELECT '別の日の予約は今までどおり入る',
           (SELECT betsubi FROM probe),
           '制約が厳しすぎます。film_id だけを UNIQUE にすると、別の日の予約まで断られます'
)
SELECT name, pass, CASE WHEN pass THEN NULL ELSE detail END AS detail
FROM checks;
