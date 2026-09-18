-- pg_trgm の演算子クラスを指定した GIN 索引。
-- 題名を 3 文字ずつの断片にして索引にするので、途中の文字列からでも候補を絞れる。
CREATE INDEX idx_film_title_trgm ON film USING gin (title gin_trgm_ops);
