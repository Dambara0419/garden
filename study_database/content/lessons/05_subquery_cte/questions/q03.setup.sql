-- この演習だけで使う表。本部から届いた「取り扱い中止ジャンル」の一覧を
-- そのまま取り込んだ、という想定で作る。採点と「実行」のたびに学習者の SQL と
-- 同じトランザクションで作られ、終わると巻き戻って消える。
--
-- 3 行目は本部の記入漏れで category_id が空欄のまま届いた行。
-- この 1 つの NULL が NOT IN を壊す。
DROP TABLE IF EXISTS lab.discontinued;

CREATE TABLE lab.discontinued (
    row_no      integer PRIMARY KEY,
    category_id integer,
    reason      text NOT NULL
);

INSERT INTO lab.discontinued (row_no, category_id, reason) VALUES
    (1,   10, '権利元との契約が今期で終了'),
    (2,   16, '需要が落ちたため他店に集約'),
    (3, NULL, '対象ジャンル未記入のまま届いた行'),
    (4,   12, '配信サービスへ移行');
