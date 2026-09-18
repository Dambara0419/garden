-- email 1 列の B-tree 索引。等値で 1 行引くだけなので、これで十分。
CREATE INDEX idx_customer_email ON customer (email);
