WITH state AS (
    SELECT count(*)                       AS n,
           min(id)                        AS min_id,
           bool_and(note = '学習者')       AS all_learner
    FROM lab.grade_log
),
seq AS (
    SELECT pg_sequence_last_value(
               pg_get_serial_sequence('lab.grade_log', 'id')::regclass) AS last_value
),
trg AS (
    SELECT count(*) AS n
    FROM pg_trigger
    WHERE tgrelid = 'lab.grade_log'::regclass
      AND NOT tgisinternal
      AND tgenabled = 'O'
),
checks(name, pass, detail) AS (
    SELECT '模範解答のつもりの INSERT を本当に実行した',
           coalesce((SELECT last_value FROM seq) = 2, false),
           '連番が 2 まで進んでいません。1 行目の INSERT を省かずに実行してください'

    UNION ALL
    SELECT '追記専用のトリガを外していない',
           (SELECT n FROM trg) = 2,
           'この表の DELETE と UPDATE と TRUNCATE は禁じたままにしてください'

    UNION ALL
    SELECT '残っている行が 1 行だけ',
           (SELECT n FROM state) = 1,
           '模範解答のつもりで入れた行が残っています。印まで戻して消してください'

    UNION ALL
    SELECT '残った行は note が「学習者」の行',
           (SELECT n FROM state) = 1 AND coalesce((SELECT all_learner FROM state), false),
           'note が「学習者」の行だけが残る状態にしてください'

    UNION ALL
    SELECT 'その行の id が 2 になっている',
           (SELECT n FROM state) = 1 AND (SELECT min_id FROM state) = 2,
           '模範解答のつもりの INSERT を先に実行してください。巻き戻しても連番は戻らないので、残る行の id は 2 になります'
)
SELECT name, pass, CASE WHEN pass THEN NULL ELSE detail END AS detail
FROM checks;
