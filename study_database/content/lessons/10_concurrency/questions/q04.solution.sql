-- 同じ作品・同じ受け取り日の組は 1 件だけ。DB が必ず守る
ALTER TABLE lab.booking
    ADD CONSTRAINT booking_film_pickup_key UNIQUE (film_id, pickup_on);
