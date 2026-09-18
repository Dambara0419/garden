// クイズ 1 問。choice / multi / predict / sql の 4 種類を 1 つの部品で扱う。
//
// 大事な約束が 2 つある。
//   1. 正解と解説は POST /api/quiz/answer の返事にしか入っていない。
//      だから答えるまで正解は画面にも HTML にも載らない。ここは崩さないこと。
//   2. 親は <Quiz key={quiz.id} ... /> のように key に quiz.id を渡すこと。
//      問題が変わったら入力途中の状態を捨てたいので、React に作り直させる。

import { useState, type CSSProperties } from 'react';
import { answerQuiz } from '../api';
import ErrorMessage from './ErrorMessage';
import Markdown from './Markdown';
import ResultTable from './ResultTable';
import SqlEditor from './SqlEditor';
import type {
  GradeResult,
  QuizAnswer,
  QuizAnswerResult,
  QuizForClient,
  RunResult,
  SchemaInfo,
  StatementResult,
} from '../types';

type Props = {
  quiz: QuizForClient;
  /** 答えた直後に親へ知らせる。節を開く / 次の問題へ進む のきっかけに使う */
  onAnswered?: (result: QuizAnswerResult) => void;
  /** sql 型のエディタ補完に使う。無くても動く */
  schema?: SchemaInfo | null;
  /** 見出しに出す呼び名。「問 2」など。省略すると「クイズ」 */
  label?: string;
  /**
   * 前に答えたことがあっても、最初から入力欄を開いておく。
   * 復習ページのように「今から答えてもらう」場面で使う。
   */
  startAnswering?: boolean;
};

export default function Quiz({ quiz, onAnswered, schema, label, startAnswering = false }: Props) {
  // 入力中の答え。型によって使う場所が違う
  const [choiceIndex, setChoiceIndex] = useState<number | null>(null);
  const [multiIndexes, setMultiIndexes] = useState<number[]>([]);
  const [freeText, setFreeText] = useState('');
  const [sqlText, setSqlText] = useState(quiz.starter ?? '');

  // 'input' は答えを入れている最中、'done' は答え合わせを見せている状態。
  // 既に答えたことがあるクイズは最初から 'done' で開く（復習ページを除く）。
  const [phase, setPhase] = useState<'input' | 'done'>(
    quiz.answered && !startAnswering ? 'done' : 'input',
  );
  const [result, setResult] = useState<QuizAnswerResult | null>(null);
  /** 今回この場で出した答え。「予想 → 実際」の対比に使う */
  const [submitted, setSubmitted] = useState<QuizAnswer | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  /** 入力欄の中身を api に送る形（QuizAnswer）にする。未入力なら null */
  function buildAnswer(): QuizAnswer | null {
    if (quiz.type === 'multi') {
      if (multiIndexes.length === 0) return null;
      return [...multiIndexes].sort((a, b) => a - b);
    }
    if (quiz.type === 'sql') {
      return sqlText.trim() === '' ? null : sqlText;
    }
    if (quiz.type === 'predict' && quiz.choices === undefined) {
      // 選択肢が無い predict は自由入力
      return freeText.trim() === '' ? null : freeText.trim();
    }
    // choice と、選択肢のある predict
    return choiceIndex;
  }

  /** 「答える」を押したときの処理。採点は api に任せる */
  async function submit() {
    const answer = buildAnswer();
    if (answer === null) {
      setErrorMessage('答えを入れてから「答える」を押してください。');
      return;
    }
    setSubmitting(true);
    setErrorMessage(null);
    const response = await answerQuiz(quiz.id, answer);
    setSubmitting(false);
    if (!response.ok) {
      setErrorMessage(response.error.message);
      return;
    }
    setSubmitted(answer);
    setResult(response.data);
    setPhase('done');
    onAnswered?.(response.data);
  }

  /** 「もう一度やる」。答えと解説を隠して入力に戻す */
  function retry() {
    setPhase('input');
    setErrorMessage(null);
  }

  return (
    <section className="panel" style={panelStyle} aria-label="クイズ">
      <div style={headStyle}>
        <span className="tag">{label ?? 'クイズ'}</span>
        <span className="tag">{TYPE_LABEL[quiz.type]}</span>
        {quiz.answered && <span className="small faint">解答済み・箱 {quiz.box}</span>}
      </div>

      <Markdown>{quiz.question}</Markdown>

      {/* predict は「この SQL の結果を予想する」問題なので、題材の SQL を常に見せる */}
      {quiz.type === 'predict' && quiz.sql !== undefined && (
        <div>
          <p className="small muted" style={labelStyle}>
            この SQL の結果を予想してください
          </p>
          <SqlEditor value={quiz.sql} onChange={() => undefined} readOnly minHeight="3rem" />
        </div>
      )}

      {phase === 'input' ? (
        <>
          {renderInput()}
          {errorMessage !== null && <p className="notice small">{errorMessage}</p>}
          <div>
            <button type="button" className="button primary" onClick={() => void submit()} disabled={submitting}>
              {submitting ? '採点中…' : '答える'}
            </button>
          </div>
        </>
      ) : (
        renderAnswered()
      )}
    </section>
  );

  // ここから下は、上の JSX から呼んでいる関数。
  // 関数宣言は巻き上げられるので return より後ろに書いても動く。
  // 「全体の形を先に、細部を後に」の順で読めるようにこう並べている。

  // ---------------------------------------------------------------- 入力欄

  /** 型ごとの入力欄を出す */
  function renderInput() {
    if (quiz.type === 'sql') {
      return (
        <div>
          <p className="small muted" style={labelStyle}>
            SQL を書いて答えてください
          </p>
          <SqlEditor value={sqlText} onChange={setSqlText} onRun={() => void submit()} schema={schema} minHeight="7rem" />
          <p className="small faint">Ctrl（⌘）+ Enter でも答えられます。</p>
        </div>
      );
    }

    if (quiz.type === 'predict' && quiz.choices === undefined) {
      return (
        <div>
          <label className="small muted" style={labelStyle} htmlFor={`quiz-free-${quiz.id}`}>
            予想した結果を書いてください
          </label>
          <input
            id={`quiz-free-${quiz.id}`}
            type="text"
            className="button"
            style={{ width: '100%' }}
            value={freeText}
            placeholder="例: 223"
            onChange={(event) => setFreeText(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') void submit();
            }}
          />
        </div>
      );
    }

    const choices = quiz.choices;
    if (choices === undefined || choices.length === 0) {
      return <p className="notice small">この問題には選択肢がありません。教材の書き方を確認してください。</p>;
    }

    if (quiz.type === 'multi') {
      return (
        <fieldset style={fieldsetStyle}>
          <legend className="small muted">当てはまるものをすべて選んでください</legend>
          {choices.map((choice, index) => (
            <label key={index} style={choiceStyle}>
              <input
                type="checkbox"
                checked={multiIndexes.includes(index)}
                onChange={(event) =>
                  setMultiIndexes((current) =>
                    event.target.checked ? [...current, index] : current.filter((i) => i !== index),
                  )
                }
              />
              <span>{choice}</span>
            </label>
          ))}
        </fieldset>
      );
    }

    return (
      <fieldset style={fieldsetStyle}>
        <legend className="small muted">1 つ選んでください</legend>
        {choices.map((choice, index) => (
          <label key={index} style={choiceStyle}>
            <input
              type="radio"
              name={`quiz-${quiz.id}`}
              checked={choiceIndex === index}
              onChange={() => setChoiceIndex(index)}
            />
            <span>{choice}</span>
          </label>
        ))}
      </fieldset>
    );
  }

  // ---------------------------------------------------------------- 答え合わせ

  /** 答えた後の表示。正解・解説・（型ごとの）実行結果を出す */
  function renderAnswered() {
    // 前に答えたことは分かっているが、この画面ではまだ答えていない場合。
    // 正解と解説は api が答えたときにしか返さないので、ここでは出せない。
    if (result === null) {
      return (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.6rem' }}>
          <p className="small">
            このクイズには前回{' '}
            {quiz.lastCorrect === true ? '正解しています' : quiz.lastCorrect === false ? '不正解でした' : '答えています'}
            （箱 {quiz.box}）。解説をもう一度読むには、答え直してください。
          </p>
          <div>
            <button type="button" className="button" onClick={retry}>
              もう一度やる
            </button>
          </div>
        </div>
      );
    }

    const correct = result.correct;
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: '0.9rem' }}>
        {/* 色だけでなく記号と文字でも正誤を示す */}
        <div style={verdictStyle(correct)}>
          <strong>{correct ? '○ 正解' : '✕ 不正解'}</strong>
          <span className="small">
            {correct
              ? `箱 ${result.box} に上がりました。次に出るのは ${result.dueOn} です。`
              : `これは復習に回りました。次に出るのは ${result.dueOn} です。`}
          </span>
        </div>

        {/* predict はこの対比が主役。予想と実際を並べる */}
        {quiz.type === 'predict' ? (
          <div style={compareStyle}>
            <div style={compareCellStyle}>
              <p className="small muted" style={labelStyle}>
                あなたの予想
              </p>
              <p className="mono" style={{ margin: 0 }}>
                {submitted === null ? '（記録がありません）' : describeAnswer(quiz, submitted)}
              </p>
            </div>
            <div style={compareCellStyle}>
              <p className="small muted" style={labelStyle}>
                実際に DB で実行した結果
              </p>
              {result.actual === undefined ? (
                <p className="small faint" style={{ margin: 0 }}>
                  api が実行結果を返しませんでした。
                </p>
              ) : (
                <RunResultView run={result.actual} />
              )}
            </div>
          </div>
        ) : quiz.type === 'sql' ? (
          <div>
            <p className="small muted" style={labelStyle}>
              模範解答
            </p>
            <div className="md-codeblock is-sql">
              <pre>
                <code>{describeAnswer(quiz, result.answer)}</code>
              </pre>
            </div>
          </div>
        ) : (
          <p style={{ margin: 0 }}>
            <span className="small muted">正解: </span>
            <span>{describeAnswer(quiz, result.answer)}</span>
          </p>
        )}

        {/* predict で不正解だったときは、何が正解だったかも文字で出す */}
        {quiz.type === 'predict' && !correct && (
          <p style={{ margin: 0 }}>
            <span className="small muted">正解: </span>
            {describeAnswer(quiz, result.answer)}
          </p>
        )}

        {result.grade !== undefined && <GradeView grade={result.grade} />}

        <div>
          <p className="small muted" style={labelStyle}>
            解説
          </p>
          <Markdown>{result.explain}</Markdown>
        </div>

        <div>
          <button type="button" className="button" onClick={retry}>
            もう一度やる
          </button>
        </div>
      </div>
    );
  }
}

// ---------------------------------------------------------------- 実行結果と採点結果

/** RunResult をそのまま見せる。エラーも結果のうちなので握りつぶさない */
function RunResultView({ run }: { run: RunResult }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.6rem' }}>
      {run.error !== undefined && <ErrorMessage error={run.error} title="この SQL は実行できませんでした" />}
      {run.statements.map((statement, index) => (
        <ResultTable key={index} result={statement} maxHeight="16rem" />
      ))}
    </div>
  );
}

/** sql 型クイズの採点結果。書いた SQL の結果と、期待していた結果を並べる */
function GradeView({ grade }: { grade: GradeResult }) {
  const lastStatement = lastResultStatement(grade.run);
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.6rem' }}>
      {grade.feedback.length > 0 && (
        <ul className="small" style={{ margin: 0, paddingLeft: '1.2rem' }}>
          {grade.feedback.map((line, index) => (
            <li key={index}>{line}</li>
          ))}
        </ul>
      )}

      {grade.run.error !== undefined && (
        <ErrorMessage error={grade.run.error} title="書いた SQL は実行できませんでした" />
      )}

      {lastStatement !== null && (
        <div>
          <p className="small muted" style={labelStyle}>
            あなたの SQL の結果
          </p>
          <ResultTable result={lastStatement} maxHeight="14rem" />
        </div>
      )}

      {grade.expected !== undefined && !grade.passed && (
        <div>
          <p className="small muted" style={labelStyle}>
            期待していた結果
          </p>
          <ResultTable result={expectedToStatement(grade.expected)} maxHeight="14rem" />
        </div>
      )}

      {grade.checks !== undefined && grade.checks.length > 0 && (
        <ul className="small" style={{ margin: 0, paddingLeft: '1.2rem' }}>
          {grade.checks.map((check, index) => (
            <li key={index}>
              <span className={check.pass ? 'tag ok' : 'tag ng'}>{check.pass ? '○ 通過' : '✕ 未達'}</span>{' '}
              {check.name}
              {check.detail !== null && <span className="muted">（{check.detail}）</span>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- 小道具

const TYPE_LABEL: Record<QuizForClient['type'], string> = {
  choice: '択一',
  multi: '複数選択',
  predict: '結果の予想',
  sql: 'SQL を書く',
};

/** 答え（添字・添字の配列・文字列）を、学習者に見せる文字列にする */
function describeAnswer(quiz: QuizForClient, answer: QuizAnswer): string {
  const choices = quiz.choices;
  if (typeof answer === 'number') {
    return choices?.[answer] ?? `選択肢 ${answer + 1}`;
  }
  if (Array.isArray(answer)) {
    return answer.map((index) => choices?.[index] ?? `選択肢 ${index + 1}`).join(' / ');
  }
  return answer;
}

/** 結果集合を返した最後の文を探す。SELECT や RETURNING 付きの文が該当する */
function lastResultStatement(run: RunResult): StatementResult | null {
  for (let i = run.statements.length - 1; i >= 0; i -= 1) {
    const statement = run.statements[i];
    if (statement !== undefined && statement.fields.length > 0) return statement;
  }
  return run.statements[run.statements.length - 1] ?? null;
}

/** GradeResult.expected を ResultTable に渡せる形（StatementResult）に詰め替える */
function expectedToStatement(expected: NonNullable<GradeResult['expected']>): StatementResult {
  return {
    sql: '',
    command: '模範解答',
    rowCount: expected.rowCount,
    fields: expected.fields,
    rows: expected.rows,
    truncated: expected.truncated,
    durationMs: 0,
    notices: [],
  };
}

// ---------------------------------------------------------------- 見た目
// styles.css は別の担当者のファイルなので、ここでしか使わない細かい指定は
// このファイルの中に置いておく。

const panelStyle: CSSProperties = {
  padding: '1rem 1.1rem',
  display: 'flex',
  flexDirection: 'column',
  gap: '0.9rem',
};

const headStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: '0.4rem',
  flexWrap: 'wrap',
};

const labelStyle: CSSProperties = {
  margin: '0 0 0.3rem',
};

const fieldsetStyle: CSSProperties = {
  border: 'none',
  margin: 0,
  padding: 0,
  display: 'flex',
  flexDirection: 'column',
  gap: '0.35rem',
};

const choiceStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'flex-start',
  gap: '0.5rem',
  cursor: 'pointer',
};

const compareStyle: CSSProperties = {
  display: 'grid',
  gridTemplateColumns: 'repeat(auto-fit, minmax(16rem, 1fr))',
  gap: '0.9rem',
  alignItems: 'start',
};

const compareCellStyle: CSSProperties = {
  border: '1px solid var(--border)',
  borderRadius: 'var(--radius)',
  padding: '0.7rem 0.8rem',
  background: 'var(--bg-subtle)',
  minWidth: 0,
};

/** 正誤の帯。色に加えて記号と文字でも示す */
function verdictStyle(correct: boolean): CSSProperties {
  return {
    display: 'flex',
    alignItems: 'baseline',
    gap: '0.7rem',
    flexWrap: 'wrap',
    padding: '0.5rem 0.8rem',
    borderRadius: 'var(--radius)',
    border: `1px solid ${correct ? 'var(--ok)' : 'var(--ng)'}`,
    background: correct ? 'var(--ok-weak)' : 'var(--ng-weak)',
    color: correct ? 'var(--ok)' : 'var(--ng)',
  };
}
