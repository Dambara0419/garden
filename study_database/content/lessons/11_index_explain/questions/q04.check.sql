-- rental に (customer_id, rental_date) の順の B-tree 索引ができているかを見る。
-- pg_index.indkey は 0 始まりの列番号の並びなので、indkey[0] が 1 列目、indkey[1] が 2 列目。
-- 本文の実験で作る tmp_ 付きの索引は、消し忘れても合格にならないように除く。
WITH rental_idx AS (
    SELECT i.indexrelid,
           i.indnatts,
           i.indpred IS NOT NULL AS is_partial,
           am.amname::text AS method,
           (SELECT a.attname::text FROM pg_attribute a
             WHERE a.attrelid = i.indrelid AND a.attnum = i.indkey[0]) AS col1,
           (SELECT a.attname::text FROM pg_attribute a
             WHERE a.attrelid = i.indrelid AND a.attnum = i.indkey[1]) AS col2
    FROM pg_index i
    JOIN pg_class ic ON ic.oid = i.indexrelid
    JOIN pg_am am ON am.oid = ic.relam
    WHERE i.indrelid = 'public.rental'::regclass
      AND ic.relname NOT LIKE 'tmp\_%'
),
checks(name, pass, detail) AS (
    SELECT 'rental に customer_id を 1 列目とする索引がある',
           EXISTS (SELECT 1 FROM rental_idx
                    WHERE col1 = 'customer_id' AND NOT is_partial AND method = 'btree'),
           '絞り込みに使う列を 1 列目に置いた B-tree 索引を作ってください'

    UNION ALL
    SELECT 'その索引の 2 列目が rental_date になっている',
           EXISTS (SELECT 1 FROM rental_idx
                    WHERE col1 = 'customer_id' AND col2 = 'rental_date'
                      AND NOT is_partial AND method = 'btree'),
           '並べ替えと表示に使う rental_date が索引に入っていないと、表を読みに行きます'

    UNION ALL
    SELECT '索引は 2 列で足りている',
           EXISTS (SELECT 1 FROM rental_idx
                    WHERE col1 = 'customer_id' AND col2 = 'rental_date'
                      AND NOT is_partial AND method = 'btree' AND indnatts = 2),
           'この問い合わせに出てくる列は customer_id と rental_date だけです。余分な列は索引を太らせるだけです'

    UNION ALL
    SELECT '貸出の行は 1 行も変えていない',
           (SELECT count(*) FROM rental) = 51805,
           '索引を作るだけでよく、行を足したり消したりする必要はありません'
)
SELECT name, pass, CASE WHEN pass THEN NULL ELSE detail END AS detail
FROM checks;
