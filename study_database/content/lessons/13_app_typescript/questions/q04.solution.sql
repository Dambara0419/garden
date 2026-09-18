-- float8（JavaScript の number と同じ倍精度）が整数を正確に持てるのは 9007199254740991 まで。
-- それを超えると偶数しか表せなくなるので、奇数だけが近い偶数へ丸められる。
-- 丸め先は「偶数側へ」なので 9007199254740995 と 9007199254740999 は 1 増える。
SELECT v AS exact,
       v::float8::bigint AS via_double
FROM generate_series(9007199254740990::bigint, 9007199254740999::bigint) AS g(v)
WHERE v <> v::float8::bigint
ORDER BY v;
