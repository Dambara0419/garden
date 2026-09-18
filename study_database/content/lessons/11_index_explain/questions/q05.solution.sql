-- 主キー (film_id, category_id) は 1 列目が film_id なので、ジャンル側からは引けない。
-- 外部キーの向きに合わせて category_id の索引を足すと、内側を索引で引く Nested Loop になる。
CREATE INDEX idx_fk_film_category_category_id ON film_category (category_id);
