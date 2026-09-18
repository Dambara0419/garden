-- 有効にするのと、ポリシーを書くのは別の操作。
-- 有効にしただけだとポリシーが 1 つも無いので、所有者以外には何も見えなくなる。
ALTER TABLE lab.staff_memo ENABLE ROW LEVEL SECURITY;

CREATE POLICY staff_memo_own ON lab.staff_memo
FOR SELECT
USING (owner = current_user);
