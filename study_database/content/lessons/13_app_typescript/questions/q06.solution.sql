-- grader.ts と同じ流れ。SAVEPOINT で戻り先を作り、模範解答の副作用だけを消してから
-- 学習者の SQL にあたる INSERT を流す。
SAVEPOINT s;
INSERT INTO lab.grade_log (note) VALUES ('模範解答');
ROLLBACK TO SAVEPOINT s;
INSERT INTO lab.grade_log (note) VALUES ('学習者');
