-- 未返却の 241 行だけを対象にした部分索引。
-- 並べ替えのキーである rental_date を索引の列にすると、ORDER BY も索引の順で済む。
CREATE INDEX idx_rental_unreturned ON rental (rental_date) WHERE return_date IS NULL;
