-- fulltext は title と description の両方から作られているので、これ 1 つで両方を探せる。
-- to_tsquery は検索語も語幹化するので、cars は car に直ってから照合される。
-- ILIKE '%cars%' では 0 件、ILIKE '%car%' では SCARFACE や CAROL まで拾って本数がずれる。
-- special_features は配列なので unnest で行に開いてから数える。
SELECT t AS tokuten, count(*) AS honsu
FROM film f, unnest(f.special_features) AS t
WHERE f.fulltext @@ to_tsquery('english', 'cars')
GROUP BY t;
