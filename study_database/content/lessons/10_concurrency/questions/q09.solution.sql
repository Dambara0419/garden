-- 支店番号の小さい順に触る。先に 2 番、次に 5 番。
-- 逆向きの振替（5 番から 2 番へ）が同時に走っても、どちらも 2 番から触るので輪にならない。
UPDATE lab.branch_stock SET on_hand = on_hand + 3 WHERE branch_id = 2;

UPDATE lab.branch_stock SET on_hand = on_hand - 3 WHERE branch_id = 5;
