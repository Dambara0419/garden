-- Playground に同じ名前の関数が残っていても、必ず同じ状態から始まるようにする。
-- 採点は全体が巻き戻るので、ここで消しても学習者の関数は消えない。
DROP FUNCTION IF EXISTS lab.unreturned_count(integer);
