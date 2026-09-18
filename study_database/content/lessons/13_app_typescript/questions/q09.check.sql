WITH cols AS (
    SELECT a.attname::text AS name, format_type(a.atttypid, a.atttypmod) AS typ
    FROM pg_attribute a
    WHERE a.attrelid = 'lab.member'::regclass AND a.attnum > 0 AND NOT a.attisdropped
),
mig AS (
    SELECT count(*) AS n,
           count(*) FILTER (WHERE version = '003_add_joined_on') AS has_003
    FROM lab.schema_migrations
),
checks(name, pass, detail) AS (
    SELECT 'lab.member に nickname 列がある',
           EXISTS (SELECT 1 FROM cols WHERE name = 'nickname' AND typ = 'text'),
           '002 で足した列を消さないでください'

    UNION ALL
    SELECT 'lab.member に joined_on 列がある',
           EXISTS (SELECT 1 FROM cols WHERE name = 'joined_on' AND typ = 'date'),
           '003 がまだ当たっていません。joined_on date を足してください'

    UNION ALL
    SELECT 'lab.member の列が 4 つのまま',
           (SELECT count(*) FROM cols) = 4,
           '列は member_id・email・nickname・joined_on の 4 つです。余計な列を足さないでください'

    UNION ALL
    SELECT '003_add_joined_on が記録されている',
           (SELECT has_003 FROM mig) = 1,
           '当てたら lab.schema_migrations に version を 1 行足してください'

    UNION ALL
    SELECT '記録が 3 行（二重に当てていない）',
           (SELECT n FROM mig) = 3,
           'すでに当たっている 002 を当て直さないでください。記録は 001・002・003 の 3 行です'
)
SELECT name, pass, CASE WHEN pass THEN NULL ELSE detail END AS detail
FROM checks;
