-- character(8) は短い値を空白で埋める。text は埋めない。
-- length() は character(n) の末尾の空白を無視するので、octet_length() で数える。
CREATE TABLE lab.code_demo (
    code_text text,
    code_char character(8)
);

INSERT INTO lab.code_demo (code_text, code_char) VALUES ('A1', 'A1');

SELECT length(code_char)       AS char_length,   -- 2 … 空白は数えない
       octet_length(code_char) AS char_bytes,    -- 8 … 実際にはこれだけ入っている
       octet_length(code_text) AS text_bytes     -- 2 … text は埋められない
FROM lab.code_demo;
