-- 値段が決まっている 2 本は 1 文でまとめて入れる。
INSERT INTO lab.shelf (film_id, title, price) VALUES
    (7, 'AIRPLANE SIERRA', 4.99),
    (8, 'AIRPORT POLLOCK', 4.99);

-- 値段が決まっていない 1 本は price を書かない。既定値の 0.99 が入る。
INSERT INTO lab.shelf (film_id, title) VALUES
    (9, 'ALABAMA DEVIL');
