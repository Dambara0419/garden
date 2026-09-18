WITH uniq AS (
    SELECT conname::text AS name
    FROM pg_constraint
    WHERE conrelid = 'lab.member'::regclass AND contype = 'u'
),
state AS (
    SELECT (SELECT count(*)          FROM lab.signup_log) AS log_rows,
           (SELECT count(*)          FROM lab.member)     AS member_rows,
           (SELECT min(sqlstate)     FROM lab.signup_log) AS code,
           (SELECT min(message)      FROM lab.signup_log) AS msg,
           (SELECT min(pg_message)   FROM lab.signup_log) AS pg_msg,
           pg_sequence_last_value(
               pg_get_serial_sequence('lab.member', 'member_id')::regclass) AS seq_last
),
checks(name, pass, detail) AS (
    SELECT 'lab.member への INSERT を本当に試みた',
           coalesce((SELECT seq_last FROM state) = 2, false),
           '連番が進んでいません。記録を手で入れるのではなく、実際に登録を試みてエラーを起こしてください'

    UNION ALL
    SELECT 'lab.signup_log に 1 行だけ記録されている',
           (SELECT log_rows FROM state) = 1,
           'エラーを捕まえて、記録を 1 行だけ入れてください'

    UNION ALL
    SELECT '記録された SQLSTATE が 23505',
           (SELECT code FROM state) = '23505',
           '一意制約違反の SQLSTATE は 23505 です。ハンドラの中の SQLSTATE をそのまま入れてください'

    UNION ALL
    SELECT '記録されたメッセージが指定どおり',
           (SELECT msg FROM state) = 'このメールアドレスはもう使われています',
           'message は「このメールアドレスはもう使われています」にしてください'

    UNION ALL
    SELECT 'pg_message に PostgreSQL のメッセージが入っている',
           coalesce((SELECT pg_msg FROM state) LIKE '%' || (SELECT name FROM uniq) || '%', false),
           'pg_message にはハンドラの SQLERRM をそのまま入れてください。違反した制約の名前が含まれます'

    UNION ALL
    SELECT 'lab.member は 1 行のまま',
           (SELECT member_rows FROM state) = 1,
           '重複した行が入らないようにしてください'
)
SELECT name, pass, CASE WHEN pass THEN NULL ELSE detail END AS detail
FROM checks;
