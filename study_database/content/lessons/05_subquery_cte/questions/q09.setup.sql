-- この演習だけで使う階層データ。Pagila には親子関係を持つ表が無いので、
-- 採点と「実行」のたびに学習者の SQL と同じトランザクションで作り、終わると巻き戻って消える。
--
--   本社
--   ├─ 営業本部
--   │   ├─ 東日本営業部 ── 東京支店 ── 渋谷営業所 / 新宿営業所
--   │   │                └─ 横浜支店
--   │   └─ 西日本営業部 ── 大阪支店
--   ├─ 商品本部 ── 仕入部 / 品質管理部
--   └─ 管理本部 ── 経理部 / 人事部
DROP TABLE IF EXISTS lab.department;

CREATE TABLE lab.department (
    id        integer PRIMARY KEY,
    name      text    NOT NULL,
    parent_id integer REFERENCES lab.department (id)
);

INSERT INTO lab.department (id, name, parent_id) VALUES
    ( 1, '本社',         NULL),
    ( 2, '営業本部',      1),
    ( 3, '商品本部',      1),
    ( 4, '管理本部',      1),
    ( 5, '東日本営業部',  2),
    ( 6, '西日本営業部',  2),
    ( 7, '東京支店',      5),
    ( 8, '横浜支店',      5),
    ( 9, '大阪支店',      6),
    (10, '仕入部',        3),
    (11, '品質管理部',    3),
    (12, '経理部',        4),
    (13, '人事部',        4),
    (14, '渋谷営業所',    7),
    (15, '新宿営業所',    7);
