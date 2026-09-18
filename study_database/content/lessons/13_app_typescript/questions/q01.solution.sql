-- 設定は current_setting で読む。返るのは文字列なので整数に直してから計算する。
-- 予約は superuser_reserved_connections と reserved_connections の 2 つを足して引く。
-- 割り算は整数どうしなので端数が切り捨てられ、「何台まで」の答えになる。
SELECT current_setting('max_connections')::int AS max_connections,
       current_setting('superuser_reserved_connections')::int
         + current_setting('reserved_connections')::int        AS reserved,
       current_setting('max_connections')::int
         - current_setting('superuser_reserved_connections')::int
         - current_setting('reserved_connections')::int        AS usable,
       (current_setting('max_connections')::int
         - current_setting('superuser_reserved_connections')::int
         - current_setting('reserved_connections')::int) / 10  AS instances;
