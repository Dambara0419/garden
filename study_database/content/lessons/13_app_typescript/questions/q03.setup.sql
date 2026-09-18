-- 画面が読んでいる一覧。列名は TypeScript 側の名前に合わせて作られたので、
-- releaseYear だけ大文字が入っている（引用符が無いと小文字に畳まれる）。
DROP TABLE IF EXISTS lab.film_card CASCADE;
CREATE TABLE lab.film_card (
    title         text NOT NULL,
    length        smallint,
    "releaseYear" integer
);
INSERT INTO lab.film_card (title, length, "releaseYear")
SELECT title, length, release_year::text::int FROM film ORDER BY film_id LIMIT 5;

-- 画面から届いた「並べ替え」の要求。4 件目は攻撃を想定した文字列。
DROP TABLE IF EXISTS lab.sort_request CASCADE;
CREATE TABLE lab.sort_request (
    seq       integer PRIMARY KEY,
    requested text NOT NULL
);
INSERT INTO lab.sort_request (seq, requested) VALUES
    (1, 'title'),
    (2, 'len'),
    (3, 'rating'),
    (4, 'title; DROP TABLE film'),
    (5, 'year');
