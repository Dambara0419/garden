-- 枝は上から順に見られる。条件付きの WHEN MATCHED を、条件の無い WHEN MATCHED より先に書く。
-- どの枝にも当てはまらない行（99 番）は何も起きない。
MERGE INTO lab.shelf t
USING lab.shelf_plan s ON t.film_id = s.film_id
WHEN MATCHED AND s.price IS NULL THEN
    DELETE
WHEN MATCHED THEN
    UPDATE SET title = s.title, price = s.price
WHEN NOT MATCHED AND s.price IS NOT NULL THEN
    INSERT (film_id, title, price) VALUES (s.film_id, s.title, s.price);
