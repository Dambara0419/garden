-- ロールはクラスタ全体のもので pg_dump には入らない。復元先に手で作り直す。
-- pg_dumpall --globals-only が出すのと同じ顔ぶれになる。
SELECT rolname, rolsuper
FROM pg_roles
WHERE rolcanlogin
ORDER BY rolname;
