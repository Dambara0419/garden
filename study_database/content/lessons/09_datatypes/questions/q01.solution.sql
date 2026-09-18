-- 金額は numeric。double precision にすると合計に誤差が積み上がる。
-- ID は uuid。text にすると 37 バイトになり、形の検査も効かない。
-- uuidv7() は PostgreSQL 18 の組み込み関数で、生成した順に値が大きくなる。
CREATE TABLE lab.invoice_line (
    line_id uuid         PRIMARY KEY DEFAULT uuidv7(),
    item    text         NOT NULL,
    amount  numeric(10,2) NOT NULL
);
