// 演習を 1 問解く画面。
// 左に問題文とヒント、右に SQL エディタと結果。右端にはスキーマを畳んで置いてある。
//
// 「実行」と「採点」は別物。
//   実行 … 書いた SQL を試すだけ。api 側でトランザクションを巻き戻すので題材データは変わらない。
//   採点 … 模範解答と結果を突き合わせて合否を出す。

import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { getLesson, getQuestion, getSchema, gradeQuestion, runSql, type ApiError } from '../api';
import ErrorMessage from '../components/ErrorMessage';
import Markdown from '../components/Markdown';
import ResultDiff from '../components/ResultDiff';
import ResultTable from '../components/ResultTable';
import SchemaSidebar from '../components/SchemaSidebar';
import SqlEditor from '../components/SqlEditor';
import type { FieldInfo, GradeResult, Question as QuestionType, RunResult, SchemaInfo } from '../types';

/** 何回か自分で出してみるまでは模範解答を開かない。この回数を超えたら確認なしで開ける */
const ATTEMPTS_BEFORE_SOLUTION = 3;

export default function Question() {
  const questionId = useQuestionId();

  const [question, setQuestion] = useState<QuestionType | null>(null);
  const [loadError, setLoadError] = useState<ApiError | null>(null);
  const [loading, setLoading] = useState(true);
  /** この章の何問目か。章を読めなかったときは null */
  const [position, setPosition] = useState<{ index: number; total: number } | null>(null);
  const [schema, setSchema] = useState<SchemaInfo | null>(null);

  const [sql, setSql] = useState('');
  const [openedHints, setOpenedHints] = useState(0);

  const [running, setRunning] = useState(false);
  const [runResult, setRunResult] = useState<RunResult | null>(null);
  const [runError, setRunError] = useState<ApiError | null>(null);

  const [grading, setGrading] = useState(false);
  const [gradeResult, setGradeResult] = useState<GradeResult | null>(null);
  const [gradeError, setGradeError] = useState<ApiError | null>(null);
  /** この画面を開いてから採点した回数 */
  const [gradedCount, setGradedCount] = useState(0);

  const [solutionState, setSolutionState] = useState<'hidden' | 'confirming' | 'shown'>('hidden');
  const [showSchema, setShowSchema] = useState(false);

  // ---- 問題を読む。問題が変わったら画面の状態を全部初期化する
  useEffect(() => {
    let alive = true;
    setLoading(true);
    setQuestion(null);
    setLoadError(null);
    setPosition(null);
    setRunResult(null);
    setRunError(null);
    setGradeResult(null);
    setGradeError(null);
    setGradedCount(0);
    setOpenedHints(0);
    setSolutionState('hidden');

    void (async () => {
      const result = await getQuestion(questionId);
      if (!alive) return;
      setLoading(false);
      if (!result.ok) {
        setLoadError(result.error);
        return;
      }
      setQuestion(result.data);
      // 前回の提出があればそれを、無ければ雛形をエディタに入れる
      setSql(result.data.lastSql ?? result.data.starter);

      // 「この章の何問目か」は章の目次から数える。取れなくても本筋には困らない
      const lesson = await getLesson(result.data.lessonId);
      if (!alive || !lesson.ok) return;
      const index = lesson.data.questions.findIndex((item) => item.id === questionId);
      if (index >= 0) setPosition({ index: index + 1, total: lesson.data.questions.length });
    })();

    return () => {
      alive = false;
    };
  }, [questionId]);

  // ---- 補完のためのスキーマ。失敗しても補完が効かなくなるだけ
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

  /** 書いた SQL を試す。api 側で巻き戻るので題材データは変わらない */
  const run = useCallback(async () => {
    if (sql.trim() === '') return;
    setRunning(true);
    setGradeResult(null);
    setGradeError(null);
    const result = await runSql(sql, questionId);
    setRunning(false);
    if (result.ok) {
      setRunResult(result.data);
      setRunError(null);
    } else {
      setRunResult(null);
      setRunError(result.error);
    }
  }, [sql, questionId]);

  /** 採点する */
  async function grade() {
    if (sql.trim() === '' || grading) return;
    setGrading(true);
    setRunResult(null);
    setRunError(null);
    const result = await gradeQuestion(questionId, sql);
    setGrading(false);
    setGradedCount((count) => count + 1);
    if (result.ok) {
      setGradeResult(result.data);
      setGradeError(null);
    } else {
      setGradeResult(null);
      setGradeError(result.error);
    }
  }

  // これまでに何回出したか。模範解答を開いてよいかの判断に使う
  const attempts = (question?.attemptCount ?? 0) + gradedCount;
  // エディタに下線を引く位置。実行でも採点でも、最後に出たエラーの位置を使う
  const errorPosition = useMemo(
    () => editorErrorPosition(runResult ?? gradeResult?.run ?? null, sql),
    [runResult, gradeResult, sql],
  );

  if (loading) {
    return <p className="small faint">読み込んでいます…</p>;
  }

  if (question === null) {
    return (
      <div className="stack measure">
        <p className="notice">
          演習「{questionId}」を読み込めませんでした。{loadError?.message ?? ''}
        </p>
        <p className="small">
          <Link to="/">ホームに戻る</Link>
        </p>
      </div>
    );
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
      {/* ------------------------------------------------ 見出しと移動 */}
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.6rem', alignItems: 'baseline' }}>
        <h2 style={{ margin: 0, fontSize: '1.15rem' }}>{question.title}</h2>
        <span className="tag" title="難しさ">
          {difficultyMark(question.difficulty)} 難しさ {question.difficulty}
        </span>
        {position !== null && (
          <span className="small muted">
            この章の {position.total} 問中 {position.index} 問目
          </span>
        )}
        <span className="tag">{question.type === 'query' ? '問い合わせ' : '書き換え'}</span>
        {question.status === 'done' && <span className="tag ok">✓ 合格済み</span>}
        <span style={{ marginLeft: 'auto', display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
          <QuestionLink to={question.prevQuestionId} label="← 前の演習" />
          <Link className="button small" to={`/lessons/${encodeURIComponent(question.lessonId)}`}>
            {question.lessonTitle} に戻る
          </Link>
          <QuestionLink to={question.nextQuestionId} label="次の演習 →" />
          <button
            type="button"
            className="button small"
            aria-pressed={showSchema}
            onClick={() => setShowSchema((open) => !open)}
          >
            {showSchema ? 'スキーマを畳む' : 'スキーマを開く'}
          </button>
        </span>
      </div>

      <div style={{ display: 'flex', gap: '1.25rem', alignItems: 'flex-start', flexWrap: 'wrap' }}>
        {/* ------------------------------------------------ 左: 問題文とヒント */}
        <div style={{ flex: '1 1 22rem', minWidth: 0, display: 'flex', flexDirection: 'column', gap: '0.9rem' }}>
          <div className="panel" style={{ padding: '0.9rem 1.1rem' }}>
            <Markdown>{question.markdown}</Markdown>
            {question.ordered && (
              <p className="small muted" style={{ margin: '0.6rem 0 0' }}>
                この問題は<strong>行の並び順も採点の対象</strong>です。ORDER BY を忘れないでください。
              </p>
            )}
          </div>

          <Hints hints={question.hints} opened={openedHints} onOpen={() => setOpenedHints((n) => n + 1)} />

          <Solution
            state={solutionState}
            attempts={attempts}
            expected={gradeResult?.expected}
            onAsk={() => setSolutionState(attempts >= ATTEMPTS_BEFORE_SOLUTION ? 'shown' : 'confirming')}
            onConfirm={() => setSolutionState('shown')}
            onCancel={() => setSolutionState('hidden')}
          />
        </div>

        {/* ------------------------------------------------ 中: エディタと結果 */}
        <div style={{ flex: '2 1 28rem', minWidth: 0, display: 'flex', flexDirection: 'column', gap: '0.9rem' }}>
          <div>
            <SqlEditor
              value={sql}
              onChange={setSql}
              onRun={() => void run()}
              schema={schema}
              minHeight="11rem"
              errorPosition={errorPosition}
              placeholder="ここに SQL を書きます。"
            />
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem', alignItems: 'center', marginTop: '0.6rem' }}>
              <button type="button" className="button" onClick={() => void run()} disabled={running || sql.trim() === ''}>
                {running ? '実行中…' : '実行'}
              </button>
              <button type="button" className="button primary" onClick={() => void grade()} disabled={grading || sql.trim() === ''}>
                {grading ? '採点中…' : '採点する'}
              </button>
              <button
                type="button"
                className="button small"
                onClick={() => setSql(question.starter)}
                disabled={sql === question.starter}
              >
                雛形に戻す
              </button>
              <span className="small faint">これまでの提出 {attempts} 回</span>
            </div>
            <p className="small faint" style={{ margin: '0.4rem 0 0' }}>
              この実行は取り消されます（題材データは変わりません）。書き換える SQL を書いても安全です。
            </p>
          </div>

          {/* 実行の結果 */}
          {runError !== null &&
            (runError.pgError === undefined ? (
              <p className="notice">{runError.message}</p>
            ) : (
              <ErrorMessage error={runError.pgError} />
            ))}
          {runResult !== null && <RunOutput result={runResult} />}

          {/* 採点の結果 */}
          {gradeError !== null &&
            (gradeError.pgError === undefined ? (
              <p className="notice">採点できませんでした。{gradeError.message}</p>
            ) : (
              <ErrorMessage error={gradeError.pgError} title="採点できませんでした" />
            ))}
          {gradeResult !== null && <GradeOutput grade={gradeResult} nextQuestionId={question.nextQuestionId} />}
        </div>

        {/* ------------------------------------------------ 右: スキーマ（畳んである） */}
        {showSchema && (
          <aside
            className="panel"
            style={{ flex: '1 1 17rem', minWidth: '15rem', padding: '0.8rem', maxHeight: '34rem', overflowY: 'auto' }}
          >
            <SchemaSidebar onClose={() => setShowSchema(false)} />
          </aside>
        )}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- ヒント

/** ヒントは 1 つずつしか開かない。押すたびに次が 1 つ出る */
function Hints({ hints, opened, onOpen }: { hints: string[]; opened: number; onOpen: () => void }) {
  if (hints.length === 0) return null;
  const allOpened = opened >= hints.length;

  return (
    <div className="panel" style={{ padding: '0.8rem 1.1rem' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
        <h3 style={{ margin: 0, fontSize: '0.95rem' }}>ヒント</h3>
        <span className="small faint">
          {hints.length} 個中 {opened} 個を表示
        </span>
      </div>

      {opened === 0 ? (
        <p className="small muted" style={{ margin: '0.4rem 0 0.6rem' }}>
          まずは自分で書いてみてください。手が止まったら 1 つずつ開けます。
        </p>
      ) : (
        <ol style={{ margin: '0.6rem 0', paddingLeft: '1.4rem' }}>
          {hints.slice(0, opened).map((hint, index) => (
            <li key={index} style={{ marginBottom: '0.3rem' }}>
              <Markdown>{hint}</Markdown>
            </li>
          ))}
        </ol>
      )}

      {allOpened ? (
        <p className="small faint" style={{ margin: 0 }}>
          ヒントはここまでです。
        </p>
      ) : (
        <button type="button" className="button small" onClick={onOpen}>
          ヒントを見る（{opened + 1} 個目 / 全 {hints.length} 個）
        </button>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- 模範解答

/**
 * 模範解答は、何回か自分で出した後か、確認を挟んでからでないと開かない。
 * 開いた後もエディタの中身はそのままなので、自分で解き直せる。
 */
function Solution({
  state,
  attempts,
  expected,
  onAsk,
  onConfirm,
  onCancel,
}: {
  state: 'hidden' | 'confirming' | 'shown';
  attempts: number;
  expected: GradeResult['expected'];
  onAsk: () => void;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  if (state === 'hidden') {
    return (
      <div>
        <button type="button" className="button small" onClick={onAsk}>
          模範解答を見る
        </button>
        {attempts < ATTEMPTS_BEFORE_SOLUTION && (
          <p className="small faint" style={{ margin: '0.3rem 0 0' }}>
            あと {ATTEMPTS_BEFORE_SOLUTION - attempts} 回出すと、確認なしで開けるようになります。
          </p>
        )}
      </div>
    );
  }

  if (state === 'confirming') {
    return (
      <div className="panel" style={{ padding: '0.9rem 1.1rem' }}>
        <p style={{ margin: 0 }}>まだ {attempts} 回しか採点していません。本当に見ますか。</p>
        <p className="small muted" style={{ margin: '0.4rem 0 0.7rem' }}>
          答えを見ると、自分で組み立てる練習の機会が 1 回減ります。
          先にヒントを開く、期待される結果の形を紙に書いてみる、といった手もあります。
        </p>
        <div style={{ display: 'flex', gap: '0.5rem' }}>
          <button type="button" className="button" onClick={onCancel}>
            やっぱり自分で解く
          </button>
          <button type="button" className="button small" onClick={onConfirm}>
            それでも見る
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="panel" style={{ padding: '0.9rem 1.1rem' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', marginBottom: '0.5rem' }}>
        <h3 style={{ margin: 0, fontSize: '0.95rem' }}>模範解答</h3>
        <button type="button" className="button small" style={{ marginLeft: 'auto' }} onClick={onCancel}>
          閉じて自分で解き直す
        </button>
      </div>

      {expected === undefined ? (
        <p className="small muted" style={{ margin: 0 }}>
          一度「採点する」を押すと、模範解答を実行した結果をここに出せます。
          自分の結果と並べて、どこが違うかを確かめてください。
        </p>
      ) : (
        <>
          <p className="small muted" style={{ margin: '0 0 0.5rem' }}>
            模範解答を実行すると、次の結果になります。この形になるように書き直してみてください。
          </p>
          <ResultTable
            result={{
              sql: '',
              command: 'SELECT',
              rowCount: expected.rowCount,
              fields: expected.fields,
              rows: expected.rows,
              truncated: expected.truncated,
              durationMs: 0,
              notices: [],
            }}
            maxHeight="18rem"
          />
        </>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- 実行結果

/** 「実行」の結果。演習ページなので必ず巻き戻っている */
function RunOutput({ result }: { result: RunResult }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.7rem' }}>
      <div className="small muted" style={{ display: 'flex', flexWrap: 'wrap', gap: '0.8rem' }}>
        <span>実行結果</span>
        <span>合計 {Math.round(result.totalMs)} ms</span>
        {result.rolledBack && <span className="tag">↺ この実行は取り消されました</span>}
      </div>
      {result.statements.map((statement, index) => (
        <ResultTable key={index} result={statement} />
      ))}
      {result.error !== undefined && <ErrorMessage error={result.error} />}
    </div>
  );
}

// ---------------------------------------------------------------- 採点結果

function GradeOutput({ grade, nextQuestionId }: { grade: GradeResult; nextQuestionId: string | null }) {
  const actualFields = lastFields(grade.run);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.9rem' }}>
      <div
        className="panel"
        style={{
          padding: '0.9rem 1.1rem',
          borderLeft: `3px solid ${grade.passed ? 'var(--ok)' : 'var(--ng)'}`,
        }}
      >
        <p style={{ margin: 0, fontSize: '1.05rem', fontWeight: 700 }}>
          {grade.passed ? '✓ 合格です' : '✕ まだ合っていません'}
        </p>

        {grade.passed ? (
          <>
            <p className="small muted" style={{ margin: '0.4rem 0 0.7rem' }}>
              期待どおりの結果が返りました。次に進んでも、別の書き方を試してみても構いません。
            </p>
            {nextQuestionId !== null && (
              <Link className="button primary small" to={`/questions/${encodePath(nextQuestionId)}`}>
                次の演習へ →
              </Link>
            )}
          </>
        ) : (
          grade.feedback.length > 0 && (
            <ol style={{ margin: '0.5rem 0 0', paddingLeft: '1.4rem' }}>
              {grade.feedback.map((line, index) => (
                // 先頭の指摘がいちばん大事なので、そこだけ大きくする
                <li key={index} style={{ marginBottom: '0.2rem', fontWeight: index === 0 ? 600 : 400 }}>
                  {line}
                </li>
              ))}
            </ol>
          )
        )}
      </div>

      {/* 何が違うのか */}
      {!grade.passed && grade.diff !== undefined && (
        <div>
          <h3 style={{ margin: '0 0 0.4rem', fontSize: '0.95rem' }}>期待した結果との違い</h3>
          <ResultDiff diff={grade.diff} expected={grade.expected} actualFields={actualFields} />
        </div>
      )}

      {/* 書き換え問題は、確認項目の一覧で合否を出す */}
      {grade.checks !== undefined && grade.checks.length > 0 && (
        <div>
          <h3 style={{ margin: '0 0 0.4rem', fontSize: '0.95rem' }}>確認項目</h3>
          <ul style={{ listStyle: 'none', margin: 0, padding: 0 }}>
            {grade.checks.map((check, index) => (
              <li key={index} style={{ display: 'flex', gap: '0.5rem', padding: '0.25rem 0' }}>
                {/* 札は折り返さない。折り返すと丸い枠が崩れて読みにくくなる */}
                <span
                  className={check.pass ? 'tag ok' : 'tag ng'}
                  style={{ whiteSpace: 'nowrap', flexShrink: 0 }}
                >
                  {check.pass ? '✓ 通った' : '✕ 通らない'}
                </span>
                <span>
                  {check.name}
                  {check.detail !== null && <span className="small muted"> — {check.detail}</span>}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* 学習者が書いた SQL の実行結果。失敗していてもここに入る */}
      <div>
        <h3 style={{ margin: '0 0 0.4rem', fontSize: '0.95rem' }}>あなたの SQL の結果</h3>
        {grade.run.statements.map((statement, index) => (
          <ResultTable key={index} result={statement} maxHeight="18rem" />
        ))}
        {grade.run.error !== undefined && <ErrorMessage error={grade.run.error} />}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- 小道具

/**
 * URL から演習 ID を取り出す。
 * 演習 ID は "03_join/q01" のようにスラッシュを含むので、
 * App.tsx は :questionId と * の両方のルートを置いている。両方を見る。
 */
function useQuestionId(): string {
  const params = useParams();
  return params['questionId'] ?? params['*'] ?? '';
}

/** 前後の演習へのリンク。無いときはボタンを出さない */
function QuestionLink({ to, label }: { to: string | null; label: string }) {
  if (to === null) return null;
  return (
    <Link className="button small" to={`/questions/${encodePath(to)}`}>
      {label}
    </Link>
  );
}

/** 演習 ID を URL に埋める。スラッシュは区切りとして残す */
function encodePath(questionId: string): string {
  return questionId.split('/').map(encodeURIComponent).join('/');
}

/** 難しさを記号でも示す（数字だけだと目に留まりにくいので） */
function difficultyMark(difficulty: 1 | 2 | 3): string {
  return '★'.repeat(difficulty) + '☆'.repeat(3 - difficulty);
}

/** 学習者の結果の列。最後に結果集合を返した文のものを使う（採点もその文を見ている） */
function lastFields(run: RunResult): FieldInfo[] | undefined {
  for (let index = run.statements.length - 1; index >= 0; index -= 1) {
    const statement = run.statements[index];
    if (statement !== undefined && statement.fields.length > 0) return statement.fields;
  }
  return undefined;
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
