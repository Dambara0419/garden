-- WHERE が無いと 6 行すべてが 1.49 になる。絞り込みが要る。
UPDATE lab.shelf
SET price = 1.49
WHERE price = 0.99;
