-- 学習者が同じ名前の表を Playground で作っていても CREATE TABLE が失敗しないようにする。
-- 採点は全体をトランザクションで包んで巻き戻すので、この DROP も残らない。
DROP TABLE IF EXISTS lab.code_demo;
