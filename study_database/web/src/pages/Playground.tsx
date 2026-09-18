// 自由に SQL を試す場所。
// 演習ページの「実行」と違って、ここでの実行は巻き戻らない（autocommit）。
// 本当にデータが変わる場所なので、そのことを画面の上に必ず出しておく。

import { useEffect, useMemo, useState } from 'react';
import { explainSql, getSchema, runSql, type ApiError } from '../api';
import ErrorMessage from '../components/ErrorMessage';
import ExplainTree from '../components/ExplainTree';
import ResultTable from '../components/ResultTable';
import SchemaSidebar from '../components/SchemaSidebar';
import SqlEditor from '../components/SqlEditor';
import type { ExplainResult, RunResult, SchemaInfo } from '../types';

/** 履歴を入れておく localStorage の鍵 */
const HISTORY_KEY = 'study-database/playground-history';
/** 履歴に残す件数 */
const HISTORY_LIMIT = 50;

/** 何も書かれていないときの初期値。まず動くものを見せる */
const INITIAL_SQL = `-- ここは autocommit。書いた変更はそのまま残ります。
SELECT title, rental_rate, length
FROM film
ORDER BY length DESC
LIMIT 10;`;

type HistoryItem = {
  sql: string;
  /** 実行した時刻（ISO 8601） */
  at: string;
};

/** 出力欄に今どちらを出しているか */
type Output = 'result' | 'explain';

export default function Playground() {
  const [sql, setSql] = useState(INITIAL_SQL);
  const [schema, setSchema] = useState<SchemaInfo | null>(null);

  const [running, setRunning] = useState(false);
  const [runResult, setRunResult] = useState<RunResult | null>(null);
  const [runError, setRunError] = useState<ApiError | null>(null);

  const [analyze, setAnalyze] = useState(true);
  const [explaining, setExplaining] = useState(false);
  const [explainResult, setExplainResult] = useState<ExplainResult | null>(null);
  const [explainError, setExplainError] = useState<ApiError | null>(null);

  const [output, setOutput] = useState<Output>('result');
  const [history, setHistory] = useState<HistoryItem[]>(() => loadHistory());

  // 補完のためにスキーマを取っておく。失敗しても補完が効かなくなるだけなので黙って諦める
  useEffect(() => {
    let alive = true;
    void (async () => {
      const result = await getSchema();
      if (alive && result.ok) setSchema(result.data);
    })();
    return () => {
      alive = false;
    };
  }, []);

  /** SQL を実行する。ここでの実行は巻き戻らない */
  async function run() {
    if (sql.trim() === '' || running) return;
    setRunning(true);
    setOutput('result');
    setExplainResult(null);
    setExplainError(null);
    const result = await runSql(sql);
    setRunning(false);
    if (result.ok) {
      setRunResult(result.data);
      setRunError(null);
    } else {
      setRunResult(null);
      setRunError(result.error);
    }
    setHistory((prev) => pushHistory(prev, sql));
  }

  /** 実行計画を取る。ANALYZE を付けると実際に実行される（api 側で巻き戻る） */
  async function explain() {
    if (sql.trim() === '' || explaining) return;
    setExplaining(true);
    setOutput('explain');
    const result = await explainSql(sql, analyze);
    setExplaining(false);
    if (result.ok) {
      setExplainResult(result.data);
      setExplainError(null);
    } else {
      setExplainResult(null);
      setExplainError(result.error);
    }
  }

  // エディタに下線を引く位置。実行エラーのときだけ
  const errorPosition = useMemo(() => editorErrorPosition(runResult, sql), [runResult, sql]);

  return (
    <div style={{ display: 'flex', gap: '1.25rem', alignItems: 'flex-start', flexWrap: 'wrap' }}>
      {/* ------------------------------------------------ 左: エディタと結果 */}
      <div style={{ flex: '1 1 34rem', minWidth: 0, display: 'flex', flexDirection: 'column', gap: '0.9rem' }}>
        <p className="notice">
          <strong>ここでの実行は autocommit です。</strong>
          INSERT / UPDATE / DELETE / DROP はそのまま残り、元には戻りません
          （演習ページの「実行」は巻き戻りますが、ここは違います）。
          題材データを壊してしまったら、ターミナルで <code className="mono">make reset-data</code> を実行すると
          Pagila を入れ直せます。自分で作った表を置くなら <code className="mono">lab</code> スキーマを使ってください。
        </p>

        <div>
          <SqlEditor
            value={sql}
            onChange={setSql}
            onRun={() => void run()}
            schema={schema}
            minHeight="12rem"
            errorPosition={errorPosition}
            placeholder="SQL を書いてください。セミコロンで区切れば複数の文をまとめて投げられます。"
          />
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem', alignItems: 'center', marginTop: '0.6rem' }}>
            <button type="button" className="button primary" onClick={() => void run()} disabled={running || sql.trim() === ''}>
              {running ? '実行中…' : '実行する'}
            </button>
            <button type="button" className="button" onClick={() => void explain()} disabled={explaining || sql.trim() === ''}>
              {explaining ? '計画を取得中…' : 'EXPLAIN する'}
            </button>
            <label className="small" style={{ display: 'inline-flex', alignItems: 'center', gap: '0.3rem' }}>
              <input type="checkbox" checked={analyze} onChange={(event) => setAnalyze(event.target.checked)} />
              ANALYZE を付ける（実際に実行して実測値を出す）
            </label>
            {running && <span className="tag running">● 実行中</span>}
          </div>
          <p className="small faint" style={{ margin: '0.4rem 0 0' }}>
            EXPLAIN は 1 文にだけかけられます。ANALYZE 付きの実行は api 側で巻き戻るので、データは変わりません。
          </p>
        </div>

        {/* 出力欄。実行結果と実行計画をタブで切り替える */}
        {(runResult !== null || runError !== null || explainResult !== null || explainError !== null) && (
          <div>
            <div style={{ display: 'flex', gap: '0.4rem', marginBottom: '0.6rem' }}>
              <button
                type="button"
                className={output === 'result' ? 'button primary small' : 'button small'}
                aria-pressed={output === 'result'}
                onClick={() => setOutput('result')}
              >
                実行結果
              </button>
              <button
                type="button"
                className={output === 'explain' ? 'button primary small' : 'button small'}
                aria-pressed={output === 'explain'}
                onClick={() => setOutput('explain')}
                disabled={explainResult === null && explainError === null}
              >
                実行計画
              </button>
            </div>

            {output === 'result' && (
              <RunOutput result={runResult} error={runError} />
            )}

            {output === 'explain' && (
              <ExplainOutput result={explainResult} error={explainError} analyze={analyze} />
            )}
          </div>
        )}
      </div>

      {/* ------------------------------------------------ 右: 履歴とスキーマ */}
      <aside style={{ flex: '1 1 18rem', minWidth: '15rem', display: 'flex', flexDirection: 'column', gap: '1rem' }}>
        <History items={history} onPick={(item) => setSql(item.sql)} onClear={() => setHistory(saveHistory([]))} />
        <div className="panel" style={{ padding: '0.8rem', maxHeight: '32rem', overflowY: 'auto' }}>
          <SchemaSidebar />
        </div>
      </aside>
    </div>
  );
}

// ---------------------------------------------------------------- 実行結果

/** 実行結果。文ごとに縦に積んで出す */
function RunOutput({ result, error }: { result: RunResult | null; error: ApiError | null }) {
  if (error !== null) {
    return error.pgError === undefined ? (
      <p className="notice">{error.message}</p>
    ) : (
      <ErrorMessage error={error.pgError} />
    );
  }
  if (result === null) {
    return <p className="small faint">まだ実行していません。</p>;
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.8rem' }}>
      <div className="small muted" style={{ display: 'flex', flexWrap: 'wrap', gap: '0.8rem' }}>
        <span>{result.statements.length} 文を実行</span>
        <span>合計 {Math.round(result.totalMs)} ms</span>
        {result.rolledBack && <span className="tag">↺ 巻き戻し済み</span>}
      </div>

      {result.statements.map((statement, index) => (
        <div key={index}>
          {result.statements.length > 1 && (
            <div className="small faint" style={{ marginBottom: '0.2rem' }}>
              {index + 1} 文目
            </div>
          )}
          <pre
            className="mono small"
            style={{
              margin: '0 0 0.3rem',
              padding: '0.4rem 0.6rem',
              background: 'var(--bg-code)',
              border: '1px solid var(--border)',
              borderRadius: 'var(--radius)',
              overflowX: 'auto',
            }}
          >
            {statement.sql}
          </pre>
          <ResultTable result={statement} />
        </div>
      ))}

      {/* 途中で失敗したときは、そこまでの結果の後にエラーを出す */}
      {result.error !== undefined && <ErrorMessage error={result.error} />}
    </div>
  );
}

// ---------------------------------------------------------------- 実行計画

function ExplainOutput({
  result,
  error,
  analyze,
}: {
  result: ExplainResult | null;
  error: ApiError | null;
  analyze: boolean;
}) {
  if (error !== null) {
    return error.pgError === undefined ? (
      <p className="notice">{error.message}</p>
    ) : (
      <ErrorMessage error={error.pgError} title="EXPLAIN に失敗しました" />
    );
  }
  if (result === null) {
    return <p className="small faint">まだ実行計画を取っていません。</p>;
  }
  if (!result.ok) {
    return result.error === undefined ? (
      <p className="notice">実行計画を取得できませんでした。</p>
    ) : (
      <ErrorMessage error={result.error} title="EXPLAIN に失敗しました" />
    );
  }

  return (
    <div>
      <p className="small muted" style={{ margin: '0 0 0.6rem' }}>
        {analyze
          ? 'ANALYZE 付きで取りました。見積り（プランナの予想）と実測（実際の結果）を見比べてください。'
          : 'ANALYZE なしで取りました。出ているのは見積りだけです。実測を見るには ANALYZE を付けてください。'}
      </p>
      <ExplainTree plan={result.plan} text={result.text} />
    </div>
  );
}

// ---------------------------------------------------------------- 実行履歴

function History({
  items,
  onPick,
  onClear,
}: {
  items: HistoryItem[];
  onPick: (item: HistoryItem) => void;
  onClear: () => void;
}) {
  return (
    <div className="panel" style={{ padding: '0.8rem' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginBottom: '0.5rem' }}>
        <h2 style={{ margin: 0, fontSize: '0.95rem' }}>実行履歴</h2>
        <span className="small faint">{items.length} / {HISTORY_LIMIT}</span>
        {items.length > 0 && (
          <button type="button" className="button small" style={{ marginLeft: 'auto' }} onClick={onClear}>
            消す
          </button>
        )}
      </div>

      {items.length === 0 ? (
        <p className="small faint" style={{ margin: 0 }}>
          まだありません。実行するとここに溜まります（このブラウザの中だけに残ります）。
        </p>
      ) : (
        <ul style={{ listStyle: 'none', margin: 0, padding: 0, maxHeight: '18rem', overflowY: 'auto' }}>
          {items.map((item, index) => (
            <li key={index}>
              <button
                type="button"
                className="schema-col"
                style={{ display: 'block', width: '100%', textAlign: 'left' }}
                title="クリックでエディタに戻す"
                onClick={() => onPick(item)}
              >
                <span className="small faint">{formatTime(item.at)}</span>
                <span
                  className="mono small"
                  style={{
                    display: 'block',
                    whiteSpace: 'nowrap',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                  }}
                >
                  {firstLine(item.sql)}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- 小道具

/** localStorage から履歴を読む。壊れていたら空にする */
function loadHistory(): HistoryItem[] {
  try {
    const raw = window.localStorage.getItem(HISTORY_KEY);
    if (raw === null) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(isHistoryItem).slice(0, HISTORY_LIMIT);
  } catch {
    // JSON が壊れている、localStorage が使えない（プライベートウィンドウなど）
    return [];
  }
}

function isHistoryItem(value: unknown): value is HistoryItem {
  if (typeof value !== 'object' || value === null) return false;
  const record = value as Record<string, unknown>;
  return typeof record['sql'] === 'string' && typeof record['at'] === 'string';
}

/** 履歴に 1 件足して保存する。同じ SQL が続いたときは古い方を消す */
function pushHistory(items: HistoryItem[], sql: string): HistoryItem[] {
  const next = [{ sql, at: new Date().toISOString() }, ...items.filter((item) => item.sql !== sql)];
  return saveHistory(next.slice(0, HISTORY_LIMIT));
}

/** 保存して、保存した内容をそのまま返す */
function saveHistory(items: HistoryItem[]): HistoryItem[] {
  try {
    window.localStorage.setItem(HISTORY_KEY, JSON.stringify(items));
  } catch {
    // 容量がいっぱい、書き込みが許されていない。履歴は本質ではないので黙って諦める
  }
  return items;
}

/** 履歴の見出しに使う 1 行目 */
function firstLine(sql: string): string {
  const line = sql.trim().split('\n')[0] ?? '';
  return line.length > 80 ? `${line.slice(0, 80)}…` : line;
}

/** 「14:03」の形 */
function formatTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleString('ja-JP', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });
}

/**
 * エディタで下線を引く位置を出す。
 * PgError.position は「その文の中の」位置なので、複数文を投げたときは
 * その文がエディタの何文字目から始まるかを足してやる必要がある。
 * 分からなければ undefined を返し、下線は引かない。
 */
function editorErrorPosition(run: RunResult | null, sql: string): number | undefined {
  const error = run?.error;
  if (error === undefined || error.position === undefined) return undefined;
  const statementIndex = error.statementIndex ?? 0;
  if (statementIndex === 0) return error.position;

  // 失敗した文より前の文は statements に入っている。順に探して開始位置を割り出す
  let offset = 0;
  for (let index = 0; index < statementIndex; index += 1) {
    const previous = run?.statements[index]?.sql;
    if (previous === undefined) return undefined;
    const found = sql.indexOf(previous, offset);
    if (found < 0) return undefined;
    offset = found + previous.length;
  }
  return offset + error.position;
}
