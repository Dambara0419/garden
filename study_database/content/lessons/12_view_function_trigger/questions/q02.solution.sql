-- 在籍中の会員だけを映すビュー。
-- WITH CHECK OPTION を付けると、ビュー越しの書き込みが
-- 「書いた後もこのビューに映っているか」で検査される。
CREATE VIEW lab.active_member AS
SELECT member_id, name, active
FROM lab.member
WHERE active
WITH CHECK OPTION;
