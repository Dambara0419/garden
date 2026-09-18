-- 絞り込みの customer_id を 1 列目、並べ替えの rental_date を 2 列目に置く。
-- SELECT に出るのも rental_date だけなので、必要な列がすべて索引に入る。
-- 1 列目で絞ったあと 2 列目が並んでいるので、Sort も要らなくなる。
CREATE INDEX idx_rental_customer_id_rental_date ON rental (customer_id, rental_date);
