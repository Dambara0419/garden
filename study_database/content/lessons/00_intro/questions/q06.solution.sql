-- 読みたい本を控えておく表
CREATE TABLE lab.reading_list (
    id    integer PRIMARY KEY,
    title text    NOT NULL,
    done  boolean NOT NULL DEFAULT false
);
