-- tidy_code は引数だけで答えが決まる。だから IMMUTABLE と約束できる。
-- 式に索引を張れるのは IMMUTABLE だけなので、これで CREATE INDEX が通る。
ALTER FUNCTION lab.tidy_code(text) IMMUTABLE;

-- cutoff は表を読むので IMMUTABLE とは約束できない。書きはしないので STABLE。
-- STABLE なら 1 つの文の実行中は値が変わらないので、索引を引く範囲に使える。
ALTER FUNCTION lab.cutoff() STABLE;

CREATE INDEX item_tidy_code_idx ON lab.item (lab.tidy_code(code));
