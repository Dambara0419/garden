-- この演習だけで使う商品表と設定表。学習者の SQL と同じトランザクションで作られ、
-- 採点が終わると巻き戻って消える。lab に残ることはない。
DROP FUNCTION IF EXISTS lab.tidy_code(text) CASCADE;
DROP FUNCTION IF EXISTS lab.cutoff() CASCADE;
DROP TABLE    IF EXISTS lab.item CASCADE;
DROP TABLE    IF EXISTS lab.setting CASCADE;

CREATE TABLE lab.item AS
SELECT g AS item_id,
       '  sku-' || lpad(g::text, 6, '0') || '  ' AS code
FROM generate_series(1, 100000) g;

ALTER TABLE lab.item ADD PRIMARY KEY (item_id);
ANALYZE lab.item;

CREATE TABLE lab.setting (name text PRIMARY KEY, value integer NOT NULL);
INSERT INTO lab.setting (name, value) VALUES ('cutoff', 100);

-- どちらも印を付けずに作る。既定は VOLATILE になる。
CREATE FUNCTION lab.tidy_code(p_code text) RETURNS text
LANGUAGE plpgsql
AS $$ BEGIN RETURN upper(btrim(p_code)); END $$;

CREATE FUNCTION lab.cutoff() RETURNS integer
LANGUAGE plpgsql
AS $$ BEGIN RETURN (SELECT value FROM lab.setting WHERE name = 'cutoff'); END $$;
