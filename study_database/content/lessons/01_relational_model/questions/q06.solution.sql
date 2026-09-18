-- 1003 行に対して address は 1000 種類、(address, city_id) の組も 1000 種類。
-- 市まで足しても行を一意に決められないので、どちらも候補キーにならない。
SELECT count(*)                            AS gyo_su,
       count(DISTINCT address)             AS address_shurui,
       count(DISTINCT (address, city_id))  AS kumi_shurui
FROM address;
