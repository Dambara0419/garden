-- 弁償額で行を絞り（選択）、3 列だけを残す（射影）。94 行。
--
-- SELECT * と書くと 15 列返ってしまい、貼り紙には使えない。
-- 行数が合わないなら WHERE、列が合わないなら列リスト。直す場所は別々にある。
SELECT title, replacement_cost, rating
FROM film
WHERE replacement_cost >= 28.99
ORDER BY replacement_cost DESC, title;
