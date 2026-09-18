// ============================================================================
// splitStatements のテスト。
//
//   npx tsx --test src/sql-split.test.ts
//
// セミコロンで区切るだけに見えて、文字列・識別子・ドル引用符・コメントの中の
// セミコロンで間違えやすい。壊れると「関数が作れない」「文字列が途中で切れる」
// といった分かりにくい不具合になるので、요素ごとにテストを置いておく。
// ============================================================================

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { splitStatements } from './runner.js';

test('ふつうの 2 文を分ける', () => {
  assert.deepEqual(splitStatements('SELECT 1; SELECT 2;'), ['SELECT 1', 'SELECT 2']);
});

test('末尾のセミコロンが無くても最後の文を拾う', () => {
  assert.deepEqual(splitStatements('SELECT 1; SELECT 2'), ['SELECT 1', 'SELECT 2']);
});

test('空文や空白だけの文は捨てる', () => {
  assert.deepEqual(splitStatements(';;  SELECT 1;;\n  \n;'), ['SELECT 1']);
});

test('前後の空白と改行を落とす', () => {
  assert.deepEqual(splitStatements('\n  SELECT 1\n  FROM film ;\n'), ['SELECT 1\n  FROM film']);
});

test('シングルクォート文字列の中のセミコロンでは切らない', () => {
  assert.deepEqual(splitStatements("SELECT 'a;b'; SELECT 2;"), ["SELECT 'a;b'", 'SELECT 2']);
});

test("'' は引用符自身を表すので文字列は続いている", () => {
  assert.deepEqual(splitStatements("SELECT 'it''s; here'; SELECT 2;"), [
    "SELECT 'it''s; here'",
    'SELECT 2',
  ]);
});

test("E'...' の中ではバックスラッシュで引用符をエスケープできる", () => {
  // E'\';'  は 「'」と「;」の 2 文字からなる 1 つの文字列
  assert.deepEqual(splitStatements(String.raw`SELECT E'\';', 2; SELECT 3;`), [
    String.raw`SELECT E'\';', 2`,
    'SELECT 3',
  ]);
});

test('識別子の途中の e は E 文字列の始まりではない', () => {
  // cafe'...' は識別子 cafe に続く普通の文字列なので \ はエスケープにならない。
  // E 文字列と取り違えると \' で文字列が閉じず、後ろのセミコロンを飲み込んでしまう
  assert.deepEqual(splitStatements(String.raw`SELECT cafe'a\'; SELECT 2;`), [
    String.raw`SELECT cafe'a\'`,
    'SELECT 2',
  ]);
});

test('ダブルクォートの識別子の中のセミコロンでは切らない', () => {
  assert.deepEqual(splitStatements('SELECT "a;b" FROM t; SELECT 2;'), [
    'SELECT "a;b" FROM t',
    'SELECT 2',
  ]);
});

test('"" は二重引用符自身を表すので識別子は続いている', () => {
  assert.deepEqual(splitStatements('SELECT "a""b;c" FROM t; SELECT 2;'), [
    'SELECT "a""b;c" FROM t',
    'SELECT 2',
  ]);
});

test('$$ ... $$ のドル引用符の中では切らない', () => {
  const sql = `CREATE FUNCTION f() RETURNS int AS $$ BEGIN RETURN 1; END; $$ LANGUAGE plpgsql; SELECT f();`;
  assert.deepEqual(splitStatements(sql), [
    'CREATE FUNCTION f() RETURNS int AS $$ BEGIN RETURN 1; END; $$ LANGUAGE plpgsql',
    'SELECT f()',
  ]);
});

test('$tag$ ... $tag$ は中に $$ を含んでいても閉じタグまで続く', () => {
  const sql = `DO $body$ BEGIN RAISE NOTICE '$$ ; $$'; END $body$; SELECT 1;`;
  assert.deepEqual(splitStatements(sql), [
    `DO $body$ BEGIN RAISE NOTICE '$$ ; $$'; END $body$`,
    'SELECT 1',
  ]);
});

test('$1 のようなパラメータ記号はドル引用符と取り違えない', () => {
  assert.deepEqual(splitStatements('SELECT $1, $2; SELECT 3;'), ['SELECT $1, $2', 'SELECT 3']);
});

test('行コメントの中のセミコロンでは切らない', () => {
  const sql = 'SELECT 1 -- ここで ; 切らない\n; SELECT 2;';
  assert.deepEqual(splitStatements(sql), ['SELECT 1 -- ここで ; 切らない', 'SELECT 2']);
});

test('ブロックコメントの中のセミコロンでは切らない', () => {
  assert.deepEqual(splitStatements('SELECT /* a ; b */ 1; SELECT 2;'), [
    'SELECT /* a ; b */ 1',
    'SELECT 2',
  ]);
});

test('ブロックコメントは入れ子にできる', () => {
  // PostgreSQL のブロックコメントは入れ子になる。最初の */ では閉じない
  assert.deepEqual(splitStatements('SELECT /* 外 /* 内 ; */ まだ中 ; */ 1; SELECT 2;'), [
    'SELECT /* 外 /* 内 ; */ まだ中 ; */ 1',
    'SELECT 2',
  ]);
});

test('コメントだけの文は結果に含めない', () => {
  assert.deepEqual(splitStatements('SELECT 1; -- おしまい\n'), ['SELECT 1']);
  assert.deepEqual(splitStatements('-- 何も書いていない\n/* ここも */\n'), []);
});

test('空文字列と空白だけの入力は空配列になる', () => {
  assert.deepEqual(splitStatements(''), []);
  assert.deepEqual(splitStatements('   \n\t '), []);
});

test('閉じていない引用符やコメントでも落ちない', () => {
  assert.deepEqual(splitStatements("SELECT 'abc"), ["SELECT 'abc"]);
  assert.deepEqual(splitStatements('SELECT /* abc'), ['SELECT /* abc']);
  assert.deepEqual(splitStatements('SELECT $$abc'), ['SELECT $$abc']);
});

test('実際に学習者が書きそうな複数文をまとめて分ける', () => {
  const sql = `
-- 練習用の表を作る
CREATE TABLE lab.memo (id int, body text);
INSERT INTO lab.memo VALUES (1, 'セミコロン ; を含む文字列');
DO $$
BEGIN
  RAISE NOTICE 'いま % 行', (SELECT count(*) FROM lab.memo);
END
$$;
SELECT * FROM lab.memo`;
  const statements = splitStatements(sql);
  assert.equal(statements.length, 4);
  // 文の前に書かれたコメントはその文の一部として残る
  assert.equal(statements[0], '-- 練習用の表を作る\nCREATE TABLE lab.memo (id int, body text)');
  assert.ok(statements[1]?.includes('セミコロン ; を含む文字列'));
  assert.ok(statements[2]?.startsWith('DO $$'));
  assert.equal(statements[3], 'SELECT * FROM lab.memo');
});
