-- ぶつかった行は EXCLUDED（入れようとして弾かれた行）の値で上書きする。
INSERT INTO lab.shelf (film_id, title, price)
SELECT film_id, title, price
FROM lab.shelf_import
ON CONFLICT (film_id) DO UPDATE
    SET title = EXCLUDED.title,
        price = EXCLUDED.price;
