-- 記録を見てから当てる。002 はすでに記録にあるので飛ばされ、003 だけが当たる。
-- 何度流しても結果が同じになるのが、この形の目的。
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM lab.schema_migrations WHERE version = '002_add_nickname') THEN
        ALTER TABLE lab.member ADD COLUMN nickname text;
        INSERT INTO lab.schema_migrations (version) VALUES ('002_add_nickname');
    END IF;

    IF NOT EXISTS (SELECT 1 FROM lab.schema_migrations WHERE version = '003_add_joined_on') THEN
        ALTER TABLE lab.member ADD COLUMN joined_on date;
        INSERT INTO lab.schema_migrations (version) VALUES ('003_add_joined_on');
    END IF;
END;
$$;

-- 2 回目。003 も記録に入ったので、今度は 2 つとも飛ばされて何も起きない。
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM lab.schema_migrations WHERE version = '002_add_nickname') THEN
        ALTER TABLE lab.member ADD COLUMN nickname text;
        INSERT INTO lab.schema_migrations (version) VALUES ('002_add_nickname');
    END IF;

    IF NOT EXISTS (SELECT 1 FROM lab.schema_migrations WHERE version = '003_add_joined_on') THEN
        ALTER TABLE lab.member ADD COLUMN joined_on date;
        INSERT INTO lab.schema_migrations (version) VALUES ('003_add_joined_on');
    END IF;
END;
$$;
