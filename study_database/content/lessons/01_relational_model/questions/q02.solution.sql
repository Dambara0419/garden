-- 行数と、重複を除いたメールアドレスの数を並べて出す。
-- 2 つが同じなら、今のデータでは email が行を一意に決めている。
SELECT count(*)              AS gyo_su,
       count(DISTINCT email) AS email_shurui
FROM customer;
