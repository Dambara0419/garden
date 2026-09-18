-- 「2 つの行のあいだで、ある関係が成り立ってはいけない」は EXCLUDE で書く。
-- daterange は期間を 1 つの値として持つ型。&& は「重なる」という演算子。
CREATE TABLE lab.room_booking (
    booking_id integer   GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    span       daterange NOT NULL,
    EXCLUDE USING gist (span WITH &&)
);
