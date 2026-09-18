-- 表計算ソフトから取り込んだつもりの料金表。price をわざと text で持たせている。
-- 学習者の SQL と同じトランザクションで作られ、採点が終わると巻き戻って消える。
DROP TABLE IF EXISTS lab.import_price CASCADE;

CREATE TABLE lab.import_price (
    item_no integer PRIMARY KEY,
    item    text    NOT NULL,
    price   text    NOT NULL
);

INSERT INTO lab.import_price (item_no, item, price) VALUES
    (1, 'クリーニングクロス', '480'),
    (2, 'ディスクの修復',     '1200'),
    (3, '空ケース',           '90'),
    (4, '会員証の再発行',     '550'),
    (5, 'プレーヤーの貸出',   '9800'),
    (6, '宅配便での返却',     '1500');
