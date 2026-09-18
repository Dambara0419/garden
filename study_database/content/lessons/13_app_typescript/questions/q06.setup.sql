-- 採点の流れを手で再現するための小さな表。
-- id は連番。巻き戻しても連番が戻らないことを確かめる材料になる。
DROP TABLE IF EXISTS lab.grade_log CASCADE;
CREATE TABLE lab.grade_log (
    id   integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    note text NOT NULL
);

-- この表は追記専用にする。入れた行を手で消して回ることはできない、という状況を作る。
CREATE OR REPLACE FUNCTION lab.grade_log_append_only() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    RAISE EXCEPTION 'lab.grade_log は追記専用です。入れた行を手で消すことはできません';
END;
$$;

CREATE TRIGGER grade_log_append_only
    BEFORE UPDATE OR DELETE ON lab.grade_log
    FOR EACH ROW EXECUTE FUNCTION lab.grade_log_append_only();

CREATE TRIGGER grade_log_no_truncate
    BEFORE TRUNCATE ON lab.grade_log
    FOR EACH STATEMENT EXECUTE FUNCTION lab.grade_log_append_only();
