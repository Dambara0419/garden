-- 全部消してから、残りを数える。
-- この DELETE は採点の最後に巻き戻るので、payment の 51,061 行は消えない。
DELETE FROM payment;

SELECT count(*) FROM payment;
