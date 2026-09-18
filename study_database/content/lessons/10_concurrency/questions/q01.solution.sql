-- 今の値から引く。読んで書き戻すのではないので、間に入った貸出を消さない。
-- 1 文で済ませるので、文と文の隙間もできない
UPDATE lab.shelf
   SET on_hand = on_hand - 1
 WHERE on_hand > 0;
