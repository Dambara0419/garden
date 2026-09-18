-- トリガーが「付いているか」ではなく「本当に記録するか」を確かめる。
-- 実際に UPDATE と INSERT を試し、その結果を文字列にして返してから巻き戻す。
-- PL/pgSQL の変数は巻き戻らないので、試した結果だけが手元に残る。
CREATE OR REPLACE FUNCTION pg_temp.probe(stmt text) RETURNS text AS $$
DECLARE
    r text;
BEGIN
    BEGIN
        EXECUTE stmt;
        SELECT coalesce(
                   string_agg(film_id || '/' || old_amount || '/' || new_amount, ',' ORDER BY film_id),
                   '(記録なし)')
          INTO r
          FROM lab.price_log;
        RAISE EXCEPTION 'probe rollback' USING ERRCODE = '90001';
    EXCEPTION
        WHEN sqlstate '90001' THEN RETURN r;
        WHEN others           THEN RETURN '(エラー)';
    END;
END;
$$ LANGUAGE plpgsql;

WITH probe AS (
    SELECT
        pg_temp.probe($q$UPDATE lab.price SET amount = 2.99 WHERE film_id = 1$q$)            AS after_update,
        pg_temp.probe($q$INSERT INTO lab.price VALUES (3, 'ADAPTATION HOLES', 2.99)$q$)      AS after_insert
),
trg AS (
    SELECT t.tgtype
    FROM pg_trigger t
    WHERE t.tgrelid = to_regclass('lab.price')
      AND NOT t.tgisinternal
      AND (t.tgtype & 16) <> 0     -- UPDATE で動く
),
checks(name, pass, detail) AS (
    SELECT 'lab.price に UPDATE のトリガーが付いている',
           EXISTS (SELECT 1 FROM trg),
           'CREATE TRIGGER ... AFTER UPDATE ON lab.price ... を実行してください'

    UNION ALL
    SELECT '行ごとに動くトリガーになっている',
           EXISTS (SELECT 1 FROM trg WHERE (tgtype & 1) <> 0),
           'FOR EACH ROW を付けてください。FOR EACH STATEMENT では OLD と NEW を使えません'

    UNION ALL
    SELECT '書き込みの後に動くトリガーになっている',
           EXISTS (SELECT 1 FROM trg WHERE (tgtype & 2) = 0),
           'AFTER UPDATE にしてください。記録は書き込みが確定した後に残します'

    UNION ALL
    SELECT 'UPDATE すると古い金額と新しい金額が記録される',
           (SELECT after_update FROM probe) = '1/0.99/2.99',
           'old_amount に OLD.amount、new_amount に NEW.amount を入れて 1 行だけ記録してください'

    UNION ALL
    SELECT 'INSERT では記録が増えない',
           (SELECT after_insert FROM probe) = '(記録なし)',
           'トリガーの対象を UPDATE だけにしてください'
)
SELECT name, pass, CASE WHEN pass THEN NULL ELSE detail END AS detail
FROM checks;
