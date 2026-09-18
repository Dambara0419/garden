// 2 つの接続を左右に並べて、トランザクションとロックの挙動を体で覚える画面。第 10 章の要。
//
// この画面の値打ちは「待っている様子が見えること」にある。
// 片方が相手のロックを待って止まったら、両方の状態表示にそれが出る。
// 状態は 1 秒ごとに GET /api/sessions/:id/state で取り直している。

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  API_BASE,
  createSession,
  deleteSession,
  execInSession,
  getSessionState,
  type ApiError,
} from '../api';
import ErrorMessage from '../components/ErrorMessage';
import ResultTable from '../components/ResultTable';
import SqlEditor from '../components/SqlEditor';
import type { RunResult, SessionState } from '../types';

type PaneId = 'A' | 'B';

const PANE_IDS: PaneId[] = ['A', 'B'];

const LABELS: Record<PaneId, string> = {
  A: 'セッション A',
  B: 'セッション B',
};

/** 状態を取り直す間隔（ミリ秒） */
const POLL_INTERVAL = 1000;

/** 選べる分離レベル */
const ISOLATION_LEVELS = ['READ COMMITTED', 'REPEATABLE READ', 'SERIALIZABLE'] as const;

/** 片方のペインが持っているもの */
type PaneState = {
  /** api から返る最新の状態。まだ繋がっていなければ null */
  session: SessionState | null;
  opening: boolean;
  openError: string | null;
  /** 状態の取得に失敗したときのメッセージ */
  stateError: string | null;
  sql: string;
  running: boolean;
  result: RunResult | null;
  error: ApiError | null;
};

export default function Sessions() {
  const [panes, setPanes] = useState<Record<PaneId, PaneState>>(() => ({
    A: emptyPane('SELECT film_id, title, rental_rate FROM film WHERE film_id = 1;'),
    B: emptyPane('SELECT film_id, title, rental_rate FROM film WHERE film_id = 1;'),
  }));

  // 今つかんでいるセッション ID。後片付けと実行に使うので ref で持つ
  // （state だと、閉じるときに古い値を見てしまうことがある）
  const idsRef = useRef<Record<PaneId, string | null>>({ A: null, B: null });
  // 開発モードでは effect が 2 回走る。古い回で作った接続を捨てるために世代を数える
  const generationRef = useRef(0);

  const [scenarioId, setScenarioId] = useState<string>('');
  const [stepIndex, setStepIndex] = useState(0);

  /** ペイン 1 つ分の状態を書き換える */
  const update = useCallback((id: PaneId, patch: Partial<PaneState>) => {
    setPanes((prev) => {
      const next = { ...prev };
      next[id] = { ...prev[id], ...patch };
      return next;
    });
  }, []);

  /** 接続を 1 本確保する */
  const open = useCallback(
    async (id: PaneId, generation: number) => {
      update(id, { opening: true, openError: null });
      const result = await createSession(LABELS[id]);
      if (generationRef.current !== generation) {
        // この画面はもう閉じられている（または作り直された）。作ったものは捨てる
        if (result.ok) void deleteSession(result.data.id);
        return;
      }
      if (result.ok) {
        idsRef.current[id] = result.data.id;
        update(id, { opening: false, session: result.data, openError: null, stateError: null });
      } else {
        update(id, { opening: false, openError: result.error.message });
      }
    },
    [update],
  );

  /** 接続を手放す */
  const close = useCallback(
    async (id: PaneId) => {
      const sessionId = idsRef.current[id];
      idsRef.current[id] = null;
      update(id, { session: null, result: null, error: null, stateError: null });
      if (sessionId !== null) await deleteSession(sessionId);
    },
    [update],
  );

  // ---- 画面を開いたら 2 本つなぐ。離れるときは必ず閉じる
  useEffect(() => {
    generationRef.current += 1;
    const generation = generationRef.current;
    void open('A', generation);
    void open('B', generation);

    return () => {
      // 世代を進めて、返ってくる途中の作成を無効にする
      generationRef.current += 1;
      for (const id of PANE_IDS) {
        const sessionId = idsRef.current[id];
        idsRef.current[id] = null;
        if (sessionId !== null) void deleteSession(sessionId);
      }
    };
  }, [open]);

  // ---- タブを閉じる・再読み込みするときにも接続を返す。
  // 上の後片付けは React がこの画面を畳むときにしか動かないので、
  // ブラウザごと離れる場合はここで手放す。
  // 送っている途中でページが消えても届くよう keepalive を付ける。
  useEffect(() => {
    function releaseAll() {
      for (const id of PANE_IDS) {
        const sessionId = idsRef.current[id];
        if (sessionId === null) continue;
        idsRef.current[id] = null;
        void fetch(`${API_BASE}/sessions/${encodeURIComponent(sessionId)}`, {
          method: 'DELETE',
          keepalive: true,
        }).catch(() => {
          // 離脱の間際なので失敗しても何もできない。
          // 届かなくても api が 10 分で自動的に解放する。
        });
      }
    }
    window.addEventListener('pagehide', releaseAll);
    return () => window.removeEventListener('pagehide', releaseAll);
  }, []);

  // ---- 1 秒ごとに状態を取り直す。これが無いと「待っている」ことが見えない
  useEffect(() => {
    async function refresh() {
      for (const id of PANE_IDS) {
        const sessionId = idsRef.current[id];
        if (sessionId === null) continue;
        const result = await getSessionState(sessionId);
        // 取っている間に閉じられていたら書き戻さない
        if (idsRef.current[id] !== sessionId) continue;
        if (result.ok) {
          update(id, { session: result.data, stateError: null });
        } else {
          update(id, { stateError: result.error.message });
        }
      }
    }

    const timer = window.setInterval(() => void refresh(), POLL_INTERVAL);
    return () => window.clearInterval(timer);
  }, [update]);

  /**
   * そのペインで SQL を実行する。
   * ロック待ちに入ると、この呼び出しは相手が手放すまで返ってこない
   * （api は lock_timeout を 10 秒にしているので、遅くとも 10 秒で返る）。
   */
  const exec = useCallback(
    async (id: PaneId, sqlText: string) => {
      const sessionId = idsRef.current[id];
      if (sessionId === null || sqlText.trim() === '') return;
      update(id, { running: true, result: null, error: null });
      const result = await execInSession(sessionId, sqlText);
      if (idsRef.current[id] !== sessionId) return;
      if (result.ok) {
        update(id, { running: false, result: result.data, error: null });
      } else {
        update(id, { running: false, result: null, error: result.error });
      }
    },
    [update],
  );

  const scenario = SCENARIOS.find((item) => item.id === scenarioId) ?? null;
  const step = scenario === null ? null : (scenario.steps[stepIndex] ?? null);

  /** シナリオの手順をエディタに入れる。run が true ならそのまま実行する */
  function applyStep(run: boolean) {
    if (step === null) return;
    update(step.pane, { sql: step.sql });
    if (run) void exec(step.pane, step.sql);
    if (scenario !== null && stepIndex < scenario.steps.length - 1) setStepIndex(stepIndex + 1);
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
      <p className="notice">
        ここでの実行は <strong>巻き戻りません</strong>。BEGIN を書かなければ 1 文ごとにその場で確定します。
        題材データを壊してしまったら、ターミナルで <code className="mono">make reset-data</code> を実行すれば入れ直せます。
        どちらの接続も <code className="mono">lock_timeout = 10s</code> が効いているので、
        10 秒待ってもロックが取れない文はエラーになって諦めます。
      </p>

      {/* ------------------------------------------------ 待ちの知らせ（この画面の主役） */}
      <WaitingBanner panes={panes} />

      {/* ------------------------------------------------ シナリオ */}
      <ScenarioBar
        scenario={scenario}
        step={step}
        stepIndex={stepIndex}
        onSelect={(id) => {
          setScenarioId(id);
          setStepIndex(0);
        }}
        onMove={(delta) => {
          if (scenario === null) return;
          const next = stepIndex + delta;
          if (next >= 0 && next < scenario.steps.length) setStepIndex(next);
        }}
        onApply={applyStep}
      />

      {/* ------------------------------------------------ 左右のペイン */}
      <div style={{ display: 'flex', gap: '1.25rem', alignItems: 'flex-start', flexWrap: 'wrap' }}>
        {PANE_IDS.map((id) => (
          <Pane
            key={id}
            id={id}
            pane={panes[id]}
            other={panes[id === 'A' ? 'B' : 'A']}
            highlighted={step !== null && step.pane === id}
            onChangeSql={(value) => update(id, { sql: value })}
            onExec={(sqlText) => void exec(id, sqlText)}
            onClose={() => void close(id)}
            onReopen={() => {
              void (async () => {
                await close(id);
                await open(id, generationRef.current);
              })();
            }}
          />
        ))}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- 待ちの知らせ

/** 「B は A を待っています」を画面の上にはっきり出す */
function WaitingBanner({ panes }: { panes: Record<PaneId, PaneState> }) {
  const messages: string[] = [];
  for (const id of PANE_IDS) {
    const waiting = panes[id].session?.waitingOn;
    if (waiting === null || waiting === undefined) continue;
    const otherId: PaneId = id === 'A' ? 'B' : 'A';
    const otherPid = panes[otherId].session?.pid;
    const blocker =
      otherPid !== undefined && otherPid === waiting.pid
        ? LABELS[otherId]
        : (waiting.label ?? `pid ${waiting.pid} の接続`);
    messages.push(`${LABELS[id]} は ${blocker} を待っています（ロックが手放されるまで進めません）。`);
  }

  if (messages.length === 0) return null;

  return (
    <div
      className="panel"
      role="status"
      style={{ padding: '0.8rem 1.1rem', borderLeft: '3px solid var(--warn)', background: 'var(--warn-weak)' }}
    >
      {messages.map((message, index) => (
        <p key={index} style={{ margin: 0, fontWeight: 600 }}>
          ⏳ {message}
        </p>
      ))}
      <p className="small muted" style={{ margin: '0.4rem 0 0' }}>
        待っている側は、相手が COMMIT か ROLLBACK をするまで止まったままです。
        2 つが互いを待つと輪ができて、PostgreSQL がデッドロックとして片方を殺します。
      </p>
    </div>
  );
}

// ---------------------------------------------------------------- シナリオ

type Step = {
  pane: PaneId;
  sql: string;
  /** 今このステップで何が起きているか */
  note: string;
};

type Scenario = {
  id: string;
  title: string;
  summary: string;
  steps: Step[];
};

function ScenarioBar({
  scenario,
  step,
  stepIndex,
  onSelect,
  onMove,
  onApply,
}: {
  scenario: Scenario | null;
  step: Step | null;
  stepIndex: number;
  onSelect: (id: string) => void;
  onMove: (delta: number) => void;
  onApply: (run: boolean) => void;
}) {
  return (
    <div className="panel" style={{ padding: '0.8rem 1.1rem' }}>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.6rem', alignItems: 'center' }}>
        <label htmlFor="scenario" style={{ fontWeight: 600 }}>
          シナリオ
        </label>
        <select
          id="scenario"
          className="button"
          value={scenario?.id ?? ''}
          onChange={(event) => onSelect(event.target.value)}
        >
          <option value="">選んでいません（自分で書く）</option>
          {SCENARIOS.map((item) => (
            <option key={item.id} value={item.id}>
              {item.title}
            </option>
          ))}
        </select>
        {scenario !== null && (
          <span className="small muted">
            {stepIndex + 1} / {scenario.steps.length} 手順目
          </span>
        )}
      </div>

      {scenario === null ? (
        <p className="small muted" style={{ margin: '0.5rem 0 0' }}>
          シナリオを選ぶと、左右のペインに手順が 1 つずつ入ります。まずは「更新のロック待ち」から試すと分かりやすいです。
        </p>
      ) : (
        <>
          <p className="small muted" style={{ margin: '0.5rem 0 0.6rem' }}>
            {scenario.summary}
          </p>

          {step !== null && (
            <div
              style={{
                border: '1px solid var(--border)',
                borderLeft: '3px solid var(--accent)',
                borderRadius: 'var(--radius)',
                padding: '0.7rem 0.9rem',
                background: 'var(--bg-subtle)',
              }}
            >
              <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center', flexWrap: 'wrap' }}>
                <span className="tag running">{LABELS[step.pane]} で実行</span>
                <span className="small muted">手順 {stepIndex + 1}</span>
              </div>
              <p style={{ margin: '0.4rem 0' }}>{step.note}</p>
              <pre
                className="mono small"
                style={{
                  margin: '0 0 0.6rem',
                  padding: '0.4rem 0.6rem',
                  background: 'var(--bg-code)',
                  border: '1px solid var(--border)',
                  borderRadius: 'var(--radius)',
                  overflowX: 'auto',
                }}
              >
                {step.sql}
              </pre>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem' }}>
                <button type="button" className="button primary small" onClick={() => onApply(true)}>
                  入れて実行する
                </button>
                <button type="button" className="button small" onClick={() => onApply(false)}>
                  エディタに入れるだけ
                </button>
                <button type="button" className="button small" onClick={() => onMove(-1)} disabled={stepIndex === 0}>
                  ← 前の手順
                </button>
                <button
                  type="button"
                  className="button small"
                  onClick={() => onMove(1)}
                  disabled={stepIndex >= scenario.steps.length - 1}
                >
                  次の手順 →
                </button>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- ペイン

function Pane({
  id,
  pane,
  other,
  highlighted,
  onChangeSql,
  onExec,
  onClose,
  onReopen,
}: {
  id: PaneId;
  pane: PaneState;
  /** もう片方。待っている相手がどちらかを名前で言うために使う */
  other: PaneState;
  /** シナリオの今の手順がこのペインを指しているか */
  highlighted: boolean;
  onChangeSql: (value: string) => void;
  onExec: (sql: string) => void;
  onClose: () => void;
  onReopen: () => void;
}) {
  const [isolation, setIsolation] = useState<string>(ISOLATION_LEVELS[0]);
  const session = pane.session;
  const connected = session !== null;

  return (
    <section
      className="panel"
      style={{
        flex: '1 1 24rem',
        minWidth: 0,
        padding: '0.9rem 1rem',
        borderLeft: `3px solid ${highlighted ? 'var(--accent)' : 'var(--border)'}`,
      }}
      aria-label={LABELS[id]}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
        <h2 style={{ margin: 0, fontSize: '1rem' }}>{LABELS[id]}</h2>
        {connected ? (
          <span className="small faint">
            pid {session.pid}・{session.isolationLevel}
          </span>
        ) : (
          <span className="small faint">{pane.opening ? '接続中…' : '接続していません'}</span>
        )}
        <span style={{ marginLeft: 'auto', display: 'flex', gap: '0.4rem' }}>
          <button type="button" className="button small" onClick={onClose} disabled={!connected}>
            閉じる
          </button>
          <button type="button" className="button small" onClick={onReopen}>
            作り直す
          </button>
        </span>
      </div>

      {/* 状態。1 秒ごとに取り直している */}
      <div style={{ marginTop: '0.5rem' }}>
        <StateLine pane={pane} other={other} otherId={id === 'A' ? 'B' : 'A'} />
      </div>

      {pane.openError !== null && (
        <p className="notice small" style={{ marginTop: '0.5rem' }}>
          接続できませんでした。{pane.openError}
        </p>
      )}
      {pane.stateError !== null && (
        <p className="notice small" style={{ marginTop: '0.5rem' }}>
          状態を取得できていません。{pane.stateError}
        </p>
      )}

      {/* よく使う操作 */}
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.4rem', marginTop: '0.6rem' }}>
        <button type="button" className="button small" disabled={!connected} onClick={() => onExec('BEGIN;')}>
          BEGIN
        </button>
        <button type="button" className="button small" disabled={!connected} onClick={() => onExec('COMMIT;')}>
          COMMIT
        </button>
        <button type="button" className="button small" disabled={!connected} onClick={() => onExec('ROLLBACK;')}>
          ROLLBACK
        </button>
        <select
          className="button small"
          value={isolation}
          aria-label="分離レベル"
          onChange={(event) => setIsolation(event.target.value)}
        >
          {ISOLATION_LEVELS.map((level) => (
            <option key={level} value={level}>
              {level}
            </option>
          ))}
        </select>
        <button
          type="button"
          className="button small"
          disabled={!connected}
          title="この分離レベルでトランザクションを始める"
          onClick={() => onExec(`BEGIN ISOLATION LEVEL ${isolation};`)}
        >
          この分離レベルで BEGIN
        </button>
      </div>

      <div style={{ marginTop: '0.6rem' }}>
        <SqlEditor
          value={pane.sql}
          onChange={onChangeSql}
          onRun={() => onExec(pane.sql)}
          minHeight="6rem"
          placeholder="この接続で実行する SQL"
        />
      </div>

      <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center', marginTop: '0.5rem' }}>
        <button
          type="button"
          className="button primary small"
          disabled={!connected || pane.running || pane.sql.trim() === ''}
          onClick={() => onExec(pane.sql)}
        >
          {pane.running ? '実行中…' : '実行'}
        </button>
        {pane.running && (
          <span className="small muted">
            返ってきません。相手のロックを待っているかもしれません（最長 10 秒）。
          </span>
        )}
      </div>

      {/* 結果 */}
      <div style={{ marginTop: '0.7rem', display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
        {pane.error !== null &&
          (pane.error.pgError === undefined ? (
            <p className="notice small">{pane.error.message}</p>
          ) : (
            <ErrorMessage error={pane.error.pgError} />
          ))}
        {pane.result !== null && (
          <>
            {pane.result.statements.map((statement, index) => (
              <ResultTable key={index} result={statement} maxHeight="14rem" />
            ))}
            {pane.result.error !== undefined && <ErrorMessage error={pane.result.error} />}
          </>
        )}
      </div>
    </section>
  );
}

/** そのセッションが今どうなっているかを 1 行で出す */
function StateLine({ pane, other, otherId }: { pane: PaneState; other: PaneState; otherId: PaneId }) {
  const session = pane.session;
  if (session === null) {
    return <span className="tag">— 未接続</span>;
  }

  const waiting = session.waitingOn;
  const otherPid = other.session?.pid;
  const blocker =
    waiting === null
      ? null
      : otherPid !== undefined && otherPid === waiting.pid
        ? LABELS[otherId]
        : (waiting.label ?? `pid ${waiting.pid} の接続`);

  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.4rem', alignItems: 'center' }}>
      <span className={txStateClass(session.txState)}>{txStateLabel(session.txState)}</span>
      {blocker !== null && <span className="tag ng">⏳ {blocker} を待っています</span>}
      {session.heldLocks.length > 0 && (
        <details className="small">
          <summary style={{ cursor: 'pointer' }}>持っているロック {session.heldLocks.length} 件</summary>
          <ul style={{ margin: '0.3rem 0 0', paddingLeft: '1.2rem' }}>
            {session.heldLocks.map((lock, index) => (
              <li key={index} className="mono">
                {lock.relation} — {lock.mode}
                {!lock.granted && <span className="tag ng"> 取得待ち</span>}
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- 小道具

function emptyPane(sql: string): PaneState {
  return {
    session: null,
    opening: false,
    openError: null,
    stateError: null,
    sql,
    running: false,
    result: null,
    error: null,
  };
}

/** pg_stat_activity の state を日本語にする */
function txStateLabel(txState: string): string {
  if (txState === 'idle') return '待機中（トランザクションの外）';
  if (txState === 'idle in transaction') return 'トランザクション中（COMMIT / ROLLBACK 待ち）';
  if (txState === 'idle in transaction (aborted)') return 'トランザクション中だが失敗済み（ROLLBACK が要る）';
  if (txState === 'active') return '実行中';
  return txState;
}

/** 状態に応じた札の見た目。色だけでなく文字でも分かるようにしてある */
function txStateClass(txState: string): string {
  if (txState === 'idle') return 'tag';
  if (txState === 'active') return 'tag running';
  if (txState === 'idle in transaction (aborted)') return 'tag ng';
  return 'tag ok';
}

// ---------------------------------------------------------------- シナリオの中身

/** 1 行だけ読む SQL。何度も使うのでまとめておく */
const READ_FILM = 'SELECT film_id, title, rental_rate FROM film WHERE film_id = 1;';

const SCENARIOS: Scenario[] = [
  {
    id: 'read-committed',
    title: '① 読み取りの一貫性: READ COMMITTED',
    summary:
      'PostgreSQL の既定の分離レベル。同じトランザクションの中にいても、他人がコミットした結果は次の文から見えるようになる。',
    steps: [
      {
        pane: 'A',
        sql: 'BEGIN ISOLATION LEVEL READ COMMITTED;',
        note: 'A が READ COMMITTED でトランザクションを始めます。これが既定の分離レベルです。',
      },
      {
        pane: 'A',
        sql: READ_FILM,
        note: 'A が今の値を読みます。rental_rate の値を覚えておいてください。',
      },
      { pane: 'B', sql: 'BEGIN;', note: 'B もトランザクションを始めます。' },
      {
        pane: 'B',
        sql: 'UPDATE film SET rental_rate = rental_rate + 1 WHERE film_id = 1;',
        note: 'B が値を書き換えました。まだ COMMIT していないので、この変更は B の中だけのものです。',
      },
      {
        pane: 'A',
        sql: READ_FILM,
        note: 'A から読み直しても値は変わっていません。コミットされていない他人の変更は見えないからです。',
      },
      {
        pane: 'B',
        sql: 'COMMIT;',
        note: 'B が確定させました。ここから先、この変更は誰からも見えます。',
      },
      {
        pane: 'A',
        sql: READ_FILM,
        note: 'A はまだ同じトランザクションの中にいるのに、値が変わりました。READ COMMITTED は文を実行するたびに「今」のスナップショットを取り直すからです。同じ問い合わせが 2 回違う答えを返すことを、反復不能読み取りと呼びます。',
      },
      { pane: 'A', sql: 'COMMIT;', note: 'A を終わらせます。' },
      {
        pane: 'B',
        sql: 'UPDATE film SET rental_rate = rental_rate - 1 WHERE film_id = 1;',
        note: '題材データを元に戻します。B はトランザクションの外にいるので、この 1 文だけで確定します。',
      },
    ],
  },
  {
    id: 'repeatable-read',
    title: '② 読み取りの一貫性: REPEATABLE READ',
    summary:
      '①と同じ手順を REPEATABLE READ でやる。トランザクションの最初に取ったスナップショットが最後まで使われるので、途中で値が変わらない。',
    steps: [
      {
        pane: 'A',
        sql: 'BEGIN ISOLATION LEVEL REPEATABLE READ;',
        note: 'A が REPEATABLE READ でトランザクションを始めます。',
      },
      {
        pane: 'A',
        sql: READ_FILM,
        note: 'A が読みます。この最初の読み取りでスナップショットが決まり、トランザクションが終わるまで固定されます。',
      },
      {
        pane: 'B',
        sql: 'UPDATE film SET rental_rate = rental_rate + 1 WHERE film_id = 1;',
        note: 'B が書き換えます。B はトランザクションの外なので、この 1 文でコミットまで済みます。',
      },
      {
        pane: 'A',
        sql: READ_FILM,
        note: 'B がコミットしたのに、A から見える値は変わりません。①との違いはここです。A は最初に決めたスナップショットを見続けます。',
      },
      { pane: 'A', sql: 'COMMIT;', note: 'A を終わらせます。スナップショットもここで終わります。' },
      {
        pane: 'A',
        sql: READ_FILM,
        note: 'トランザクションを抜けたので、今度は新しい値が見えます。',
      },
      {
        pane: 'B',
        sql: 'UPDATE film SET rental_rate = rental_rate - 1 WHERE film_id = 1;',
        note: '題材データを元に戻します。',
      },
    ],
  },
  {
    id: 'lock-wait',
    title: '③ 更新のロック待ち',
    summary:
      '同じ行を 2 つの接続が書き換えようとすると、後から来た方は待たされる。待っている様子を状態表示で見る。',
    steps: [
      { pane: 'A', sql: 'BEGIN;', note: 'A がトランザクションを始めます。' },
      {
        pane: 'A',
        sql: 'UPDATE film SET rental_rate = rental_rate + 1 WHERE film_id = 1;',
        note: 'A がこの行に書き込みのロックを取りました。COMMIT か ROLLBACK をするまで手放しません。',
      },
      { pane: 'B', sql: 'BEGIN;', note: 'B もトランザクションを始めます。' },
      {
        pane: 'B',
        sql: 'UPDATE film SET rental_rate = rental_rate + 2 WHERE film_id = 1;',
        note: 'B が同じ行を書き換えようとして待たされます。画面の上に「B は A を待っています」と出るのを確かめてください。lock_timeout が 10 秒なので、待ちきれなければ B はエラーになります。続けて次の手順に進んでください。',
      },
      {
        pane: 'A',
        sql: 'ROLLBACK;',
        note: 'A がロックを手放しました。B がまだ待っていれば、ここで B の UPDATE が動き出します。',
      },
      { pane: 'B', sql: 'ROLLBACK;', note: 'B も戻します。題材データは元のままです。' },
    ],
  },
  {
    id: 'deadlock',
    title: '④ デッドロック',
    summary:
      '2 つの接続が互いに相手の持つロックを待つと輪ができる。PostgreSQL はこれを見つけて片方を強制的に終わらせる。',
    steps: [
      { pane: 'A', sql: 'BEGIN;', note: 'A がトランザクションを始めます。' },
      { pane: 'B', sql: 'BEGIN;', note: 'B もトランザクションを始めます。' },
      {
        pane: 'A',
        sql: 'UPDATE film SET rental_rate = rental_rate WHERE film_id = 1;',
        note: 'A が film_id = 1 の行を押さえます。値は変えていませんが、行のロックは取られます。',
      },
      {
        pane: 'B',
        sql: 'UPDATE film SET rental_rate = rental_rate WHERE film_id = 2;',
        note: 'B が film_id = 2 の行を押さえます。ここまでは衝突しません。',
      },
      {
        pane: 'A',
        sql: 'UPDATE film SET rental_rate = rental_rate WHERE film_id = 2;',
        note: 'A が B の押さえている行を欲しがって待ちに入ります。A は 10 秒で諦めてしまうので、すぐに次の手順へ進んでください。',
      },
      {
        pane: 'B',
        sql: 'UPDATE film SET rental_rate = rental_rate WHERE film_id = 1;',
        note: '互いに相手を待つ輪ができました。PostgreSQL は 1 秒ほどで気づき、どちらかを「ERROR: deadlock detected（SQLSTATE 40P01）」で終わらせます。殺された側はもう ROLLBACK するしかありません。アプリを書くときは、複数の行を触る順番を全員で揃えるとこれを避けられます。',
      },
      { pane: 'A', sql: 'ROLLBACK;', note: 'A を戻します。' },
      { pane: 'B', sql: 'ROLLBACK;', note: 'B を戻します。題材データは元のままです。' },
    ],
  },
];
