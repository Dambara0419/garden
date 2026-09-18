-- Playground で同じ名前のビューを作っていても、この演習が必ず同じ状態から始まるようにする。
-- 採点は全体が巻き戻るので、ここで消しても学習者のビューは消えない。
DROP VIEW IF EXISTS lab.lock_wait;
