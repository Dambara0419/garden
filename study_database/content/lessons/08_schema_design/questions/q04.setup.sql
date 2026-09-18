-- 仕入れの控えを 1 枚の表にしたもの。この演習ではこれを分割してもらう。
-- 学習者が前回作った表が残っていても採点が揺れないように、必ず作り直す。
DROP TABLE IF EXISTS lab.purchase_line;
DROP TABLE IF EXISTS lab.item;
DROP TABLE IF EXISTS lab.supplier;
DROP TABLE IF EXISTS lab.purchase_sheet;

CREATE TABLE lab.purchase_sheet (
    line_no        integer PRIMARY KEY,
    ordered_on     date         NOT NULL,
    supplier_code  text         NOT NULL,
    supplier_name  text         NOT NULL,
    supplier_email text         NOT NULL,
    item_code      text         NOT NULL,
    item_name      text         NOT NULL,
    unit_price     numeric(6,2) NOT NULL,
    qty            integer      NOT NULL
);

-- 4 行目の item_name が打ち間違い（DINOSUAR）。商品名は商品が決める事実なので、これは誤り。
-- 一方 D-001 の単価が 9.50 → 9.90 と変わっているのは誤りではなく、仕入値が上がっただけ。
INSERT INTO lab.purchase_sheet VALUES
 (1,'2026-01-12','S-01','Gamma Trading','gamma@example.com','D-001','ACADEMY DINOSAUR', 9.50,  4),
 (2,'2026-01-12','S-01','Gamma Trading','gamma@example.com','C-010','空ケース',         0.80, 50),
 (3,'2026-01-20','S-02','Delta Media',  'delta@example.com','D-002','ZORRO ARK',       12.00,  2),
 (4,'2026-02-03','S-01','Gamma Trading','gamma@example.com','D-001','ACADEMY DINOSUAR', 9.90,  6),
 (5,'2026-02-03','S-01','Gamma Trading','gamma@example.com','L-020','ラベルシール',     0.15,200),
 (6,'2026-02-14','S-02','Delta Media',  'delta@example.com','D-002','ZORRO ARK',       12.00,  3),
 (7,'2026-02-21','S-02','Delta Media',  'delta@example.com','C-010','空ケース',         0.80, 30),
 (8,'2026-03-02','S-01','Gamma Trading','gamma@example.com','D-001','ACADEMY DINOSAUR', 9.90,  5);
