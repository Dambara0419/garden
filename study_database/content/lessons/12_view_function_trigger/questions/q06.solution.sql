-- 書き込みが終わった後に別の表へ記録するので AFTER。
-- 行ごとの値が要るので FOR EACH ROW。
CREATE FUNCTION lab.log_price() RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
    INSERT INTO lab.price_log (film_id, old_amount, new_amount)
    VALUES (OLD.film_id, OLD.amount, NEW.amount);
    RETURN NULL;
END
$$;

CREATE TRIGGER price_logged
AFTER UPDATE ON lab.price
FOR EACH ROW
EXECUTE FUNCTION lab.log_price();
