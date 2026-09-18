-- 導出した値を普通の列に保存するとズレる。生成列にすれば、人は書き込めず、必ず追随する。
-- PostgreSQL 18 では STORED を付けなければ仮想生成列になり、読むたびに計算される。
CREATE TABLE lab.disc (
    disc_id      integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    title        text    NOT NULL,
    length_min   integer NOT NULL,
    length_hours numeric(4,2) GENERATED ALWAYS AS (round(length_min / 60.0, 2))
);
