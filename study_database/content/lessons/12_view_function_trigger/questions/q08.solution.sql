-- SECURITY DEFINER にすると、呼んだ人ではなく作った人（postgres）の権限で動く。
-- だから apprentice は lab.salary を読めないまま、合計だけを受け取れる。
-- SECURITY DEFINER には SET search_path を必ず添える。
-- 書かないと、関数の中の表の名前を呼び出し側がすり替えられる。
CREATE FUNCTION lab.dept_total(p_dept text) RETURNS numeric
LANGUAGE sql
SECURITY DEFINER
SET search_path = lab, pg_temp
AS $$
    SELECT sum(amount) FROM lab.salary WHERE dept = p_dept;
$$;
