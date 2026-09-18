-- 同じ名前の表が Playground に残っていても、この演習が必ず同じ状態から始まるようにする。
-- 採点は全体が巻き戻るので、ここで消しても学習者の表は消えない。
DROP TABLE IF EXISTS lab.member CASCADE;
