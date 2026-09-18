-- 連結された場合。入力のシングルクォートがこちらの引用を閉じ、OR 以降が条件として読まれる。
-- 全件ではなく、email が B で始まる顧客だけが返る。
-- 値として渡した場合。入力の 19 文字がまるごと 1 つのメールアドレスとして比較される。
SELECT
  (SELECT count(*) FROM customer WHERE email = '' OR email LIKE 'B%')     AS concatenated,
  (SELECT count(*) FROM customer WHERE email = ''' OR email LIKE ''B%')   AS as_value;
