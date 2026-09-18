-- 外部システムから取り込んだ明細。取り込みツールは何回かに分けて書き込んでいる。
-- SAVEPOINT で区切ると、その中の書き込みには別のトランザクション番号が付く。
-- （本番では「別々のトランザクションで取り込まれた」状態を、ここでは 1 つの採点の中で再現している）
DROP TABLE IF EXISTS lab.import_log CASCADE;

CREATE TABLE lab.import_log (
    line_no  integer PRIMARY KEY,
    item     text    NOT NULL,
    amount   numeric(8,2) NOT NULL
);

INSERT INTO lab.import_log (line_no, item, amount) VALUES
    (1, 'クリーニングクロス', 480.00),
    (2, 'ディスクの修復',     1200.00),
    (3, '空ケース',           90.00);

SAVEPOINT batch2;
INSERT INTO lab.import_log (line_no, item, amount) VALUES
    (4, '会員証の再発行', 550.00),
    (5, '宅配便での返却', 1500.00);
RELEASE SAVEPOINT batch2;

SAVEPOINT batch3;
INSERT INTO lab.import_log (line_no, item, amount) VALUES
    (6, 'プレーヤーの貸出', 9800.00),
    (7, 'リモコンの交換',   2200.00),
    (8, 'ケーブルの販売',   700.00),
    (9, '延滞金の精算',     300.00);
RELEASE SAVEPOINT batch3;
