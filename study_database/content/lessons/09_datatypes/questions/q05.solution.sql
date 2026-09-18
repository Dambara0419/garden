-- 特典は 4 種類しかないので、要素が 4 つあれば全部そろっている。
-- 種類を明示するなら
--   WHERE special_features @> ARRAY['Trailers','Commentaries','Deleted Scenes','Behind the Scenes']
-- と書いても同じ 61 行になる。
SELECT title
FROM film
WHERE array_length(special_features, 1) = 4
ORDER BY title;
