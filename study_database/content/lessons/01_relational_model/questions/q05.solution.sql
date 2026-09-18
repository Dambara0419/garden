-- 手でたどった結果。
--   customer 42 → address_id 46
--   address  46 → city_id 394
--   city    394 → country_id 94
--   country  94 → Thailand
SELECT country
FROM country
WHERE country_id = 94;
