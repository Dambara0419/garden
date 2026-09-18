// ============================================================================
// 章末演習の採点。
//
// docs/CONTRACT.md「採点の手順」と「比較のしかた」をそのまま実装する。
//
//   BEGIN
//     SET LOCAL statement_timeout = '5s'
//     setup.sql があれば実行
//     SAVEPOINT s
//     -- query 型
//       模範解答を実行して expected を得る
//       ROLLBACK TO s          … 模範解答の副作用を消す
//       学習者の SQL を実行して actual を得る
//       最後に結果集合を返した文どうしを比較する
//     -- mutation 型
//       学習者の SQL を実行
//       check.sql を実行して (name, pass, detail) を得る
//   ROLLBACK                   … 何を書かれても題材データは元のまま
//
// 比較の要点。
//   - 列名は見ない。列数と値だけを見る（別名の付け方は自由）
//   - ordered: false なら両側をソートしてから比べる
//   - 12.00 と 12 は同じ値として扱う。前後の空白は落とす
// ============================================================================

import type { PoolClient } from 'pg';
import type { QuestionContent } from './content.js';
import { withRollback } from './db.js';
import { applyStatementTimeout, executeSql, DEFAULT_MAX_ROWS } from './runner.js';
import type { CellValue, GradeResult, ResultDiff, RunResult, StatementResult } from './types.js';

/** 採点で 1 文にかけてよい時間 */
const STATEMENT_TIMEOUT = '5s';

/**
 * 比較のために受け取る行数の上限。
 * 画面に返すのは 500 行までだが、500 行で切った結果どうしを比べると
 * 501 行目以降の違いを見逃す。比べるときだけ多めに受け取る。
 * （これを超える行数を答えにする演習は作らない）
 */
const COMPARE_MAX_ROWS = 20_000;

/** feedback は多すぎると読まれない。最大 5 件（CONTRACT.md） */
const MAX_FEEDBACK = 5;

/** diff に載せる行数の上限（CONTRACT.md） */
const MAX_DIFF_ROWS = 20;

// ============================================================================
// 入口
// ============================================================================

/**
 * 演習 1 問を採点する。
 * 全体を 1 つのトランザクションで行い、最後に必ず ROLLBACK する（withRollback）。
 */
export async function gradeQuestion(question: QuestionContent, sql: string): Promise<GradeResult> {
  return withRollback(async (client) => {
    await applyStatementTimeout(client, STATEMENT_TIMEOUT, 'local');

    // setup.sql は学習者の SQL と同じトランザクションで先に流す
    if (question.setupSql !== null) {
      const setup = await executeSql(client, question.setupSql, { rolledBack: true });
      if (!setup.ok) {
        return materialProblem(
          question,
          `この演習の setup.sql が失敗しました: ${setup.error?.message ?? '原因不明'}`,
        );
      }
    }

    // 模範解答の副作用を消すために戻る場所を作っておく
    await client.query('SAVEPOINT s');

    return question.type === 'query'
      ? gradeQuery(client, question, sql)
      : gradeMutation(client, question, sql);
  });
}

// ============================================================================
// query 型: 模範解答の結果と見比べる
// ============================================================================

async function gradeQuery(
  client: PoolClient,
  question: QuestionContent,
  sql: string,
): Promise<GradeResult> {
  if (question.solutionSql === null) {
    return materialProblem(question, `この演習には ${question.name}.solution.sql がありません。`);
  }

  // ---- 期待値（模範解答）
  const solutionRun = await executeSql(client, question.solutionSql, {
    rolledBack: true,
    maxRows: COMPARE_MAX_ROWS,
  });
  if (!solutionRun.ok) {
    return materialProblem(
      question,
      `この演習の模範解答が失敗しました: ${solutionRun.error?.message ?? '原因不明'}`,
    );
  }
  const expectedStatement = lastResultStatement(solutionRun);
  if (expectedStatement === null) {
    return materialProblem(question, 'この演習の模範解答が結果集合を返していません。');
  }
  const expected = {
    fields: expectedStatement.fields,
    rows: expectedStatement.rows.slice(0, DEFAULT_MAX_ROWS),
    rowCount: expectedStatement.rowCount ?? expectedStatement.rows.length,
    truncated: expectedStatement.truncated || expectedStatement.rows.length > DEFAULT_MAX_ROWS,
  };

  // 模範解答が残した変更を消してから学習者の SQL を実行する
  await client.query('ROLLBACK TO SAVEPOINT s');

  // ---- 学習者の SQL
  const run = await executeSql(client, sql, { rolledBack: true, maxRows: COMPARE_MAX_ROWS });
  if (!run.ok) {
    return {
      passed: false,
      type: 'query',
      run: trimForClient(run),
      expected,
      feedback: errorFeedback(run),
    };
  }

  const actualStatement = lastResultStatement(run);
  if (actualStatement === null) {
    return {
      passed: false,
      type: 'query',
      run: trimForClient(run),
      expected,
      feedback: ['結果を返す文がありません。答えになる SELECT 文を書いてください。'],
    };
  }

  const diff = compareResults(expectedStatement, actualStatement, question.ordered);
  const passed =
    !diff.columnCountMismatch &&
    diff.missing.length === 0 &&
    diff.unexpected.length === 0 &&
    !diff.orderOnly;

  return {
    passed,
    type: 'query',
    run: trimForClient(run),
    expected,
    diff,
    feedback: passed ? [] : queryFeedback(expectedStatement, actualStatement, diff),
  };
}

// ============================================================================
// mutation 型: check.sql の判定に任せる
// ============================================================================

async function gradeMutation(
  client: PoolClient,
  question: QuestionContent,
  sql: string,
): Promise<GradeResult> {
  if (question.checkSql === null) {
    return materialProblem(question, `この演習には ${question.name}.check.sql がありません。`);
  }

  // ---- 学習者の SQL
  const run = await executeSql(client, sql, { rolledBack: true });
  if (!run.ok) {
    // 失敗するとトランザクションが中断状態になり、check.sql も流せない。
    // savepoint まで戻して、エラーだけを伝える
    await client.query('ROLLBACK TO SAVEPOINT s');
    return {
      passed: false,
      type: 'mutation',
      run: trimForClient(run),
      feedback: [...errorFeedback(run), 'SQL がエラーになったので、確認項目は実行していません。'],
    };
  }

  // ---- check.sql
  const checkRun = await executeSql(client, question.checkSql, { rolledBack: true });
  if (!checkRun.ok) {
    return {
      passed: false,
      type: 'mutation',
      run: trimForClient(run),
      feedback: [
        `確認用の ${question.name}.check.sql が失敗しました: ${checkRun.error?.message ?? '原因不明'}`,
        'あなたの SQL が、確認に必要な表や列を作れていない可能性があります。',
      ],
    };
  }
  const checkStatement = lastResultStatement(checkRun);
  if (checkStatement === null || checkStatement.fields.length < 3) {
    return materialProblem(
      question,
      `${question.name}.check.sql は (name text, pass boolean, detail text) の 3 列を返してください。`,
    );
  }

  const checks = readChecks(checkStatement);
  const failed = checks.filter((check) => !check.pass);
  const feedback = failed.slice(0, MAX_FEEDBACK).map((check) => {
    const detail = check.detail === null ? '' : check.detail.trim();
    return `確認項目「${check.name}」が満たされていません。${detail}`;
  });
  if (failed.length > MAX_FEEDBACK) {
    feedback[MAX_FEEDBACK - 1] = `ほかにも ${failed.length - MAX_FEEDBACK + 1} 件の確認項目が残っています。`;
  }

  return {
    passed: checks.length > 0 && failed.length === 0,
    type: 'mutation',
    run: trimForClient(run),
    checks,
    feedback,
  };
}

/** check.sql が返した行を (name, pass, detail) として読む */
function readChecks(statement: StatementResult): CheckResult[] {
  return statement.rows.map((row) => ({
    name: row[0] ?? '(名前なし)',
    pass: isTrue(row[1] ?? null),
    detail: row[2] ?? null,
  }));
}

export type CheckResult = { name: string; pass: boolean; detail: string | null };

/**
 * 画面に返す分だけ行を切る。
 * 比較は多めに受け取った全行で済ませてあるので、ここで切っても採点結果は変わらない。
 */
function trimForClient(run: RunResult): RunResult {
  return {
    ...run,
    statements: run.statements.map((statement) =>
      statement.rows.length <= DEFAULT_MAX_ROWS
        ? statement
        : { ...statement, rows: statement.rows.slice(0, DEFAULT_MAX_ROWS), truncated: true },
    ),
  };
}

/** PostgreSQL の boolean は型変換を切ってあるので 't' / 'f' の文字列で返る */
function isTrue(value: CellValue): boolean {
  return value === 't' || value === 'true';
}

/**
 * 学習者が何もしていない状態で check.sql だけを流す。
 * 「何もしなくても通ってしまう採点」を見つけるために verify が使う（CONTRACT.md の 9 番目）。
 */
export async function runChecksOnly(
  question: QuestionContent,
): Promise<{ ok: boolean; message: string | null; checks: CheckResult[] }> {
  const checkSql = question.checkSql;
  if (checkSql === null) {
    return { ok: false, message: `${question.name}.check.sql がありません。`, checks: [] };
  }
  return withRollback(async (client) => {
    await applyStatementTimeout(client, STATEMENT_TIMEOUT, 'local');
    if (question.setupSql !== null) {
      const setup = await executeSql(client, question.setupSql, { rolledBack: true });
      if (!setup.ok) {
        return { ok: false, message: `setup.sql が失敗しました: ${setup.error?.message ?? ''}`, checks: [] };
      }
    }
    const run = await executeSql(client, checkSql, { rolledBack: true });
    if (!run.ok) {
      return { ok: false, message: `check.sql が失敗しました: ${run.error?.message ?? ''}`, checks: [] };
    }
    const statement = lastResultStatement(run);
    if (statement === null || statement.fields.length < 3) {
      return {
        ok: false,
        message: 'check.sql は (name text, pass boolean, detail text) の 3 列を返してください。',
        checks: [],
      };
    }
    return { ok: true, message: null, checks: readChecks(statement) };
  });
}

// ============================================================================
// predict クイズ（SQL の結果を予想させる）の実際の答え
// ============================================================================

/**
 * predict クイズの SQL を実行して「実際の答え」を文字列で得る。
 * 巻き戻すので、予想用の SQL に副作用があっても題材データは変わらない。
 *
 * 実際の答えの作り方。
 *   1 行 1 列なら       … そのセルの値（NULL は "NULL"）
 *   それ以外なら        … 行を (値, 値) の形にして " / " でつないだもの
 * 予想クイズは count(*) のような 1 つの値を問うのが基本なので、普通は前者になる。
 */
export async function runPredictSql(
  sql: string,
): Promise<{ run: RunResult; actual: string | null }> {
  const run = await withRollback(async (client) => {
    await applyStatementTimeout(client, STATEMENT_TIMEOUT, 'local');
    return executeSql(client, sql, { rolledBack: true });
  });
  if (!run.ok) return { run, actual: null };

  const statement = lastResultStatement(run);
  if (statement === null) return { run, actual: null };
  if (statement.rows.length === 1 && statement.fields.length === 1) {
    const cell = statement.rows[0]?.[0] ?? null;
    return { run, actual: cell === null ? 'NULL' : cell.trim() };
  }
  return { run, actual: statement.rows.map(formatRow).join(' / ') };
}

/** predict の予想が実際の結果と一致するか。数値の表記ゆれ（223 と 223.0）は吸収する */
export function matchesPredict(expected: string, actual: string): boolean {
  return normalizeCell(expected) === normalizeCell(actual);
}

// ============================================================================
// 結果の比較
// ============================================================================

/**
 * 「最後に結果集合を返した文」を探す。
 * SELECT だけでなく RETURNING 付きの INSERT / UPDATE / DELETE も結果集合を返すので、
 * コマンド名ではなく「列があるか」で判断する。
 */
export function lastResultStatement(run: RunResult): StatementResult | null {
  for (let i = run.statements.length - 1; i >= 0; i--) {
    const statement = run.statements[i]!;
    if (statement.fields.length > 0) return statement;
  }
  return null;
}

/** 期待と実際を比べて ResultDiff にする。列名は見ない */
export function compareResults(
  expected: StatementResult,
  actual: StatementResult,
  ordered: boolean,
): ResultDiff {
  if (expected.fields.length !== actual.fields.length) {
    return { columnCountMismatch: true, missing: [], unexpected: [], orderOnly: false };
  }

  const expectedKeys = expected.rows.map(rowKey);
  const actualKeys = actual.rows.map(rowKey);

  const missing = subtract(expected.rows, expectedKeys, actualKeys);
  const unexpected = subtract(actual.rows, actualKeys, expectedKeys);
  const sameSet = missing.length === 0 && unexpected.length === 0;

  // 集合として一致していても、順序を採点するなら並びまで見る
  let orderOnly = false;
  if (ordered && sameSet) {
    orderOnly = expectedKeys.some((key, i) => key !== actualKeys[i]);
  }

  return {
    columnCountMismatch: false,
    missing: missing.slice(0, MAX_DIFF_ROWS),
    unexpected: unexpected.slice(0, MAX_DIFF_ROWS),
    orderOnly,
  };
}

/** rows のうち、otherKeys に（個数も含めて）無い行を返す */
function subtract(rows: CellValue[][], keys: string[], otherKeys: string[]): CellValue[][] {
  const remaining = new Map<string, number>();
  for (const key of otherKeys) remaining.set(key, (remaining.get(key) ?? 0) + 1);

  const result: CellValue[][] = [];
  for (let i = 0; i < rows.length; i++) {
    const key = keys[i]!;
    const count = remaining.get(key) ?? 0;
    if (count > 0) remaining.set(key, count - 1);
    else result.push(rows[i]!);
  }
  return result;
}

/** 行を比較用の 1 つの文字列にする */
function rowKey(row: CellValue[]): string {
  return JSON.stringify(row.map(normalizeCell));
}

/** NULL を表す印。文字列の 'NULL' と区別するために普通は現れない文字を使う */
const NULL_KEY = ' NULL';

/**
 * セルの値を比較用に正規化する。
 *   - 前後の空白は落とす
 *   - 数値の表記ゆれを吸収する（12.00 と 12、007 と 7 は同じ）
 *   - 大文字小文字は区別する（CONTRACT.md）
 */
export function normalizeCell(value: CellValue): string {
  if (value === null) return NULL_KEY;
  const text = value.trim();

  // 10 進表記の数値。浮動小数点を経由せず桁をそろえる
  if (/^[+-]?\d+(\.\d+)?$/.test(text)) return normalizeDecimal(text);

  // 1e3 のような表記も数値として扱う（有限なら、が CONTRACT.md の決め）
  if (text !== '') {
    const numeric = Number(text);
    if (Number.isFinite(numeric)) return String(numeric);
  }
  return text;
}

/** "12.00" → "12"、"+007" → "7"、"-0.500" → "-0.5" */
function normalizeDecimal(text: string): string {
  const negative = text.startsWith('-');
  const body = text.replace(/^[+-]/, '');
  const dot = body.indexOf('.');
  const rawInt = dot === -1 ? body : body.slice(0, dot);
  const rawFrac = dot === -1 ? '' : body.slice(dot + 1);

  const intPart = rawInt.replace(/^0+(?=\d)/, '');
  const fracPart = rawFrac.replace(/0+$/, '');
  const digits = fracPart === '' ? intPart : `${intPart}.${fracPart}`;
  // -0 と 0 は同じ値
  if (/^0(\.0*)?$/.test(digits)) return '0';
  return negative ? `-${digits}` : digits;
}

// ============================================================================
// 日本語の指摘を作る
// ============================================================================

/** 実行が失敗したときの指摘。PostgreSQL のメッセージは学習材料なのでそのまま見せる */
function errorFeedback(run: RunResult): string[] {
  const error = run.error;
  if (error === undefined) return ['SQL の実行に失敗しました。'];
  const feedback = [`SQL がエラーになりました: ${error.message}`];
  if (error.detail !== undefined) feedback.push(`詳細: ${error.detail}`);
  if (error.hint !== undefined) feedback.push(`PostgreSQL からの助言: ${error.hint}`);
  return feedback.slice(0, MAX_FEEDBACK);
}

/** 結果が合わなかったときの指摘。次に何をすれば良いかが分かる文にする */
function queryFeedback(
  expected: StatementResult,
  actual: StatementResult,
  diff: ResultDiff,
): string[] {
  const feedback: string[] = [];

  if (diff.columnCountMismatch) {
    feedback.push(
      `列の数が違います（期待 ${expected.fields.length} 列 / 実際 ${actual.fields.length} 列）。` +
        `SELECT に並べる列を見直してください。`,
    );
    feedback.push(`期待している列は ${expected.fields.map((f) => f.name).join(', ')} と同じ並びです（列名は自由です）。`);
    return feedback.slice(0, MAX_FEEDBACK);
  }

  // 行数は PostgreSQL が返した本当の数を使う（受け取った行は上限で切れていることがある）
  const expectedRows = expected.rowCount ?? expected.rows.length;
  const actualRows = actual.rowCount ?? actual.rows.length;
  if (expectedRows !== actualRows) {
    feedback.push(`行数が違います（期待 ${expectedRows} 行 / 実際 ${actualRows} 行${rowCountHint(expectedRows, actualRows)}）。`);
  } else if (diff.orderOnly) {
    feedback.push(
      '値は合っていますが並び順が違います。ORDER BY の列と、昇順・降順（ASC / DESC）を見直してください。',
    );
  }

  if (diff.missing.length > 0) {
    feedback.push(`返ってきていない行があります。例: ${formatRow(diff.missing[0]!)}`);
  }
  if (diff.unexpected.length > 0) {
    feedback.push(`期待していない行が返っています。例: ${formatRow(diff.unexpected[0]!)}`);
  }
  if (diff.missing.length > 0 && diff.unexpected.length > 0 && expectedRows === actualRows) {
    feedback.push('行数は合っているので、条件よりも計算や表示する値を見直してください。');
  }
  if (feedback.length === 0) {
    feedback.push('結果が模範解答と一致しません。列の並びと値を見比べてください。');
  }
  if (expected.truncated || actual.truncated) {
    feedback.push('結果が大きすぎるため、先頭の行だけを見比べています。');
  }
  return feedback.slice(0, MAX_FEEDBACK);
}

/** 行数のずれ方から、よくある原因を一言添える */
function rowCountHint(expected: number, actual: number): string {
  if (actual === 0) return '。1 行も返っていません。WHERE の条件が厳しすぎませんか';
  if (expected === 0) return '';
  if (actual >= expected * 2) return '。GROUP BY を忘れていませんか';
  if (actual > expected) return '。結合で行が増えていないか、条件が足りないか確かめてください';
  return '。条件が厳しすぎないか、LIMIT が付いていないか確かめてください';
}

/** 行を "(値, 値, 値)" の形にする。長い値は途中で切る */
function formatRow(row: CellValue[]): string {
  const cells = row.map((cell) => {
    if (cell === null) return 'NULL';
    const text = cell.trim();
    return text.length > 40 ? `${text.slice(0, 40)}…` : text;
  });
  return `(${cells.join(', ')})`;
}

/** 教材側の不備。学習者の SQL は実行していないので、そうと分かる形で返す */
function materialProblem(question: QuestionContent, message: string): GradeResult {
  return {
    passed: false,
    type: question.type,
    run: { ok: false, statements: [], error: { message }, totalMs: 0, rolledBack: true },
    feedback: [message, '教材側の問題です。あなたの SQL は採点していません。'],
  };
}
