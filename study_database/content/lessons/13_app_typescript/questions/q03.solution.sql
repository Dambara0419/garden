-- 届いた文字列は「画面から来る名前」でしかない。対応表に載っているものだけを、
-- あらかじめ用意しておいた列の名前に置き換える。載っていなければ NULL。
-- format('%I', ...) は識別子として正しく引用する。releaseYear は大文字が入るので囲まれる。
WITH allowlist(key, column_name) AS (
    VALUES ('title', 'title'), ('len', 'length'), ('year', 'releaseYear')
)
SELECT r.seq,
       r.requested,
       a.column_name IS NOT NULL AS allowed,
       CASE WHEN a.column_name IS NOT NULL THEN format('%I', a.column_name) END AS order_by
FROM lab.sort_request r
LEFT JOIN allowlist a ON a.key = r.requested
ORDER BY r.seq;
