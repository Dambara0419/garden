-- 取り置き棚。窓口が「これから書き換える」行を押さえる練習に使う。
--
-- pgrowlocks は「どの行が、どの強さのロックで押さえられているか」を見せてくれる拡張。
-- 行ロックは pg_locks には出ないので、FOR UPDATE と FOR SHARE を採点で区別するのに要る。
-- 採点は全体が巻き戻るので、ここで入れた拡張は採点が終わると消える。
CREATE EXTENSION IF NOT EXISTS pgrowlocks SCHEMA lab;

DROP TABLE IF EXISTS lab.hold CASCADE;

CREATE TABLE lab.hold (
    hold_id  integer PRIMARY KEY,
    film_id  integer NOT NULL,
    taken_by text
);

INSERT INTO lab.hold (hold_id, film_id, taken_by) VALUES
    (1,  42, NULL),
    (2,  77, NULL),
    (3, 105, NULL),
    (4, 250, NULL);
