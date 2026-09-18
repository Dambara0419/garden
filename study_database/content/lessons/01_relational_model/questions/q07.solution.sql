-- (store_id, sales_on) の組が主キー。これで同じ店舗の同じ日は 1 行しか入らない。
-- memo にだけ NOT NULL を付けない。「メモが無い」を NULL で表すため。
CREATE TABLE lab.daily_sales (
    store_id integer       NOT NULL,
    sales_on date          NOT NULL,
    amount   numeric(10,2) NOT NULL CHECK (amount >= 0),
    memo     text,
    PRIMARY KEY (store_id, sales_on)
);
