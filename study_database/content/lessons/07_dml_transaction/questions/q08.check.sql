-- 印より前の変更が残り、印より後の変更が消えているかを見る。
-- 最後の 1 項目は「メモを実際に書き換えてから取り消したか」。
-- 記録の行は巻き戻って消えるが、採番した番号は巻き戻らないので、その差で分かる。
WITH checks(name, pass, detail) AS (
    SELECT '57 番の値段が 3.99 になっている',
           EXISTS (SELECT 1 FROM lab.shelf WHERE film_id = 57 AND price = 3.99),
           'この UPDATE は SAVEPOINT より前に書いてください。後ろに書くと一緒に取り消されます'

    UNION ALL
    SELECT 'メモが 5 行とも元のまま',
           (SELECT count(*) FROM lab.shelf
             WHERE (film_id, note) IN (
                 ( 36, '確認済み'),
                 ( 47, '破損あり'),
                 ( 57, '確認済み'),
                 ( 70, '店長の推し'),
                 (168, '取り寄せ中'))) = 5,
           'メモの書き換えは SAVEPOINT の後に置き、ROLLBACK TO SAVEPOINT で取り消してください'

    UNION ALL
    SELECT '57 番以外の値段が動いていない',
           (SELECT count(*) FROM lab.shelf
             WHERE (film_id, price) IN (
                 ( 36, 0.99),
                 ( 47, 4.99),
                 ( 70, 4.99),
                 (168, 0.99))) = 4,
           '値段を変えるのは film_id 57 の 1 行だけです'

    UNION ALL
    SELECT '行が 5 行のまま',
           (SELECT count(*) FROM lab.shelf) = 5,
           'この演習で行を足したり消したりはしません'

    UNION ALL
    SELECT 'メモを書き換えてから取り消している',
           (SELECT CASE WHEN is_called THEN last_value ELSE 0 END FROM lab.stmt_seq)
             > (SELECT count(*) FROM lab.stmt_log),
           '台帳を変えた文が 1 つも取り消されていません。メモの書き換えを飛ばさずに実行し、SAVEPOINT と ROLLBACK TO SAVEPOINT で戻してください'
)
SELECT name, pass, CASE WHEN pass THEN NULL ELSE detail END AS detail
FROM checks;
