-- 主キーは意味を持たない代理キー。再発行で変わらないので、過去の記録との対応が切れない。
-- card_no は自然キー。主キーにはしないが、一意であることは UNIQUE で宣言しておく。
CREATE TABLE lab.member_card (
    member_id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    card_no   text NOT NULL UNIQUE,
    full_name text NOT NULL
);
