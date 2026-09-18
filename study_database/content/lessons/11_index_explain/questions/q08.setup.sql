-- 採点で「結果」と「実行計画」の両方を見るための道具を 2 つ作る。
-- どちらも lab に作るだけで、採点が終われば巻き戻って消える。
-- まだ lab.monthly_rentals が無い状態でも落ちないように、失敗したら NULL を返す。

CREATE FUNCTION lab.q_rows(sql text) RETURNS text
LANGUAGE plpgsql AS $fn$
DECLARE
    r record;
    whole text := '';
BEGIN
    FOR r IN EXECUTE sql LOOP
        whole := whole || r::text || E'\n';
    END LOOP;
    RETURN whole;
EXCEPTION WHEN OTHERS THEN
    RETURN NULL;
END;
$fn$;

CREATE FUNCTION lab.q_plan(sql text) RETURNS text
LANGUAGE plpgsql AS $fn$
DECLARE
    line text;
    whole text := '';
BEGIN
    FOR line IN EXECUTE 'EXPLAIN ' || sql LOOP
        whole := whole || line || E'\n';
    END LOOP;
    RETURN whole;
EXCEPTION WHEN OTHERS THEN
    RETURN NULL;
END;
$fn$;
