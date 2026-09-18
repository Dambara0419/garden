-- 控えに混ざっていた 3 種類の事実を、3 つの表に分ける。
-- 参照される側（supplier と item）を先に作る。
CREATE TABLE lab.supplier (
    supplier_code text PRIMARY KEY,
    name          text NOT NULL,
    email         text NOT NULL
);

CREATE TABLE lab.item (
    item_code text PRIMARY KEY,
    item_name text NOT NULL
);

-- 商品名は item_code が決めるので item へ移す。
-- 単価はどの列にも決められていない、その発注ごとの事実なので purchase_line に残す。
CREATE TABLE lab.purchase_line (
    line_no       integer      PRIMARY KEY,
    ordered_on    date         NOT NULL,
    supplier_code text         NOT NULL REFERENCES lab.supplier (supplier_code),
    item_code     text         NOT NULL REFERENCES lab.item (item_code),
    unit_price    numeric(6,2) NOT NULL,
    qty           integer      NOT NULL
);
