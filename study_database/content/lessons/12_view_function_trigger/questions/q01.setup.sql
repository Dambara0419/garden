-- Playground に同じ名前のビューが残っていても、必ず同じ状態から始まるようにする。
-- 採点は全体が巻き戻るので、ここで消しても学習者のビューは消えない。
DROP VIEW IF EXISTS lab.unreturned CASCADE;
