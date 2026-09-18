-- price は text なので、そのまま比べると文字列の規則で比べられる。
-- '90' >= '1000' も '480' >= '1000' も真になるため、素直に書くと 6 行全部が返る。
-- 整数として比べ直すと 3 行になり、並び順も金額の順になる。
SELECT item, price
FROM lab.import_price
WHERE price::integer >= 1000
ORDER BY price::integer DESC;
