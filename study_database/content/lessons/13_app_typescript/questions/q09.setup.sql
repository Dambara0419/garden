-- 001 と 002 まで当たっている状態を作る。003 はまだ当たっていない。
DROP TABLE IF EXISTS lab.schema_migrations CASCADE;
CREATE TABLE lab.schema_migrations (
    version    text PRIMARY KEY,
    applied_at timestamptz NOT NULL DEFAULT now()
);

DROP TABLE IF EXISTS lab.member CASCADE;
CREATE TABLE lab.member (
    member_id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    email     text NOT NULL UNIQUE
);
ALTER TABLE lab.member ADD COLUMN nickname text;

INSERT INTO lab.schema_migrations (version) VALUES
    ('001_create_member'),
    ('002_add_nickname');
