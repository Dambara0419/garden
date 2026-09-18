-- 支店ごとの在庫。支店のあいだで在庫を振り替える処理に使う。
-- 振替は 2 つの支店を 1 つのトランザクションで触るので、触る順番が食い違うと輪ができる。
DROP TABLE IF EXISTS lab.branch_stock CASCADE;

CREATE TABLE lab.branch_stock (
    branch_id   integer PRIMARY KEY,
    branch_name text    NOT NULL,
    on_hand     integer NOT NULL CHECK (on_hand >= 0)
);

INSERT INTO lab.branch_stock (branch_id, branch_name, on_hand) VALUES
    (1, '本店',     12),
    (2, '駅前店',    8),
    (5, '郊外店',   20),
    (7, '空港店',    4);
