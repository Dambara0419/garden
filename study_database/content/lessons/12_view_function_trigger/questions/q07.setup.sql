-- この演習だけで使うレポート表。apprentice の権限も必ず「何も無い」状態から始める。
-- 採点は全体が巻き戻るので、ここでの REVOKE も GRANT も後に残らない。
DROP TABLE IF EXISTS lab.weekly_report CASCADE;

CREATE TABLE lab.weekly_report (
    id   integer PRIMARY KEY,
    body text    NOT NULL
);

INSERT INTO lab.weekly_report (id, body) VALUES
    (1, '今週の売上は前週比 103%'),
    (2, '延滞は 241 件');

REVOKE ALL ON ALL TABLES IN SCHEMA lab FROM apprentice;
REVOKE ALL ON SCHEMA lab FROM apprentice;
