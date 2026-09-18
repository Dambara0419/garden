-- 数え方を 1 か所にまとめる。呼ぶ側は条件を知らなくてよくなる。
CREATE FUNCTION lab.unreturned_count(p_customer_id integer) RETURNS bigint
LANGUAGE sql
AS $$
    SELECT count(*)
    FROM rental
    WHERE customer_id = p_customer_id
      AND return_date IS NULL;
$$;
