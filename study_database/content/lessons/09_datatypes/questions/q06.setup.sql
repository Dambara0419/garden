-- この演習だけで使う表。採点と「実行」のたびに学習者の SQL と同じトランザクションで
-- 作られ、終わると巻き戻って消える。lab スキーマに残ることはない。
--
-- スマートフォンアプリから届くイベントログを模した表。
-- アプリの版が上がるたびに payload の中身が増えるので、列に分けずに jsonb でまとめて受けている。
DROP TABLE IF EXISTS lab.app_event;

CREATE TABLE lab.app_event (
    event_id    integer     PRIMARY KEY,
    occurred_at timestamptz NOT NULL,
    payload     jsonb       NOT NULL
);

INSERT INTO lab.app_event (event_id, occurred_at, payload) VALUES
    (1,  '2026-07-20 09:12:00+00', '{"type":"search","device":{"os":"iOS","version":"17.5"},"words":["dinosaur","epic"]}'),
    (2,  '2026-07-20 09:15:30+00', '{"type":"search","device":{"os":"Android","version":"14"},"words":["horror"]}'),
    (3,  '2026-07-20 10:02:11+00', '{"type":"rental","device":{"os":"iOS","version":"17.5"},"film_id":1,"amount":"4.99"}'),
    (4,  '2026-07-20 10:40:05+00', '{"type":"login","device":{"os":"iOS","version":"18.0"}}'),
    (5,  '2026-07-21 08:30:00+00', '{"type":"search","words":["comedy"]}'),
    (6,  '2026-07-21 11:59:59+00', '{"type":"rental","device":{"os":"Android","version":"13"},"film_id":23,"amount":"0.99"}'),
    (7,  '2026-07-21 12:30:00+00', '{"type":"error","message":"timeout"}'),
    (8,  '2026-07-22 07:05:00+00', '{"type":"login","device":{"os":"Android","version":"14"}}'),
    (9,  '2026-07-22 19:20:00+00', '{"type":"rental","device":{"os":"iOS","version":"18.0"},"film_id":1,"amount":"2.99"}'),
    (10, '2026-07-23 06:44:00+00', '{"type":"search","device":{"os":"Android","version":"15"},"words":["dinosaur"]}'),
    (11, '2026-07-23 21:10:00+00', '{"type":"login","device":{"os":"iOS","version":"18.0"}}'),
    (12, '2026-07-24 13:00:00+00', '{"type":"error","message":"network unreachable"}');
