-- CONCURRENTLY での作り直しには、条件の付いていない一意索引が要る。
CREATE UNIQUE INDEX film_by_rating_rating ON lab.film_by_rating (rating);

-- 1 回目は普通の REFRESH で中身を作る。
-- 中身が無い状態では CONCURRENTLY を使えない。
REFRESH MATERIALIZED VIEW lab.film_by_rating;
