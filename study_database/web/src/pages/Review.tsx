// 復習の画面。GET /api/review が返したクイズを 1 問ずつ出す。
// クイズの表示と採点は Quiz.tsx に任せ、このページは順番と結果の集計だけを持つ。
//
// 復習は間隔反復（Leitner）で回っている。正解すると箱が 1 つ上がって次に出るのが先になり、
// 間違えると箱 0 に戻って明日また出てくる。

import { useEffect, useState, type CSSProperties } from 'react';
import { Link } from 'react-router-dom';
import { getCourse, getReview, getSchema } from '../api';
import Quiz from '../components/Quiz';
import type { Course, LessonSummary, ReviewItem, SchemaInfo } from '../types';

/** 1 問分の結果。まとめを出すために覚えておく */
type AnswerRecord = {
  quizId: string;
  correct: boolean;
  /** 次にこのクイズが出る日 */
  dueOn: string;
};

export default function Review() {
  const [items, setItems] = useState<ReviewItem[] | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  /** 今何問目か（0 始まり）。items.length になったら終わり */
  const [index, setIndex] = useState(0);
  const [answers, setAnswers] = useState<AnswerRecord[]>([]);
  const [schema, setSchema] = useState<SchemaInfo | null>(null);
  /** 復習が 0 問のときに「次に読むと良い章」を出すために使う */
  const [course, setCourse] = useState<Course | null>(null);

  // 復習の待ち行列を取る
  useEffect(() => {
    let alive = true;
    void (async () => {
      const result = await getReview();
      if (!alive) return;
      setLoading(false);
      if (result.ok) {
        setItems(result.data.items);
        setErrorMessage(null);
      } else {
        setErrorMessage(result.error.message);
      }
    })();
    return () => {
      alive = false;
    };
  }, []);

  // sql 型のクイズが混ざっていれば、エディタの補完用にスキーマを取る
  useEffect(() => {
    if (items === null) return;
    if (!items.some((item) => item.quiz.type === 'sql')) return;
    let alive = true;
    void (async () => {
      const result = await getSchema();
      if (alive && result.ok) setSchema(result.data);
    })();
    return () => {
      alive = false;
    };
  }, [items]);

  // 復習が 0 問のときだけ、次に読むと良い章を探すためにコースを取る
  useEffect(() => {
    if (items === null || items.length > 0) return;
    let alive = true;
    void (async () => {
      const result = await getCourse();
      if (alive && result.ok) setCourse(result.data);
    })();
    return () => {
      alive = false;
    };
  }, [items]);

  /** 1 問答えたときの記録。同じ問題に答え直したら上書きする */
  function record(quizId: string, correct: boolean, dueOn: string) {
    setAnswers((current) => [...current.filter((a) => a.quizId !== quizId), { quizId, correct, dueOn }]);
  }

  if (loading) {
    return <p className="small faint">今日の復習を読み込んでいます…</p>;
  }

  if (items === null) {
    return <p className="notice measure">復習を読み込めませんでした。{errorMessage ?? ''}</p>;
  }

  // ---------------------------------------------------------------- 復習が無い日

  if (items.length === 0) {
    const next = pickNextLesson(course);
    return (
      <div className="stack measure">
        <section className="panel" style={panelStyle}>
          <h2 style={headingStyle}>今日の復習はありません</h2>
          <p className="small muted" style={{ margin: 0 }}>
            覚え直しが必要なクイズはまだ出てきていません。先に進みましょう。
          </p>
        </section>

        {next !== null && (
          <section className="panel" style={panelStyle}>
            <span className="small muted">次に読むと良い章</span>
            <strong>{next.title}</strong>
            <p className="small muted" style={{ margin: 0 }}>
              {next.summary}
            </p>
            <div>
              <Link className="button primary" style={linkButtonStyle} to={`/lessons/${next.id}`}>
                この章を開く
              </Link>
            </div>
          </section>
        )}

        {next === null && (
          <p className="small">
            <Link to="/">ホームから章を選ぶ</Link>
          </p>
        )}
      </div>
    );
  }

  // ---------------------------------------------------------------- 終わったとき

  if (index >= items.length) {
    const correctCount = answers.filter((a) => a.correct).length;
    const wrongCount = answers.length - correctCount;
    return (
      <div className="stack measure">
        <section className="panel" style={panelStyle}>
          <h2 style={headingStyle}>今日の復習が終わりました</h2>
          <ul style={{ margin: 0, paddingLeft: '1.2rem' }}>
            <li>
              答えた: {answers.length} 問 / {items.length} 問
            </li>
            <li>
              正解: <strong>{correctCount} 問</strong>（箱が 1 つ上がり、次に出るのは先になりました）
            </li>
            <li>
              不正解: <strong>{wrongCount} 問</strong>
              {wrongCount > 0 && '（箱 0 に戻ったので、明日また出てきます）'}
            </li>
          </ul>
          <div style={{ display: 'flex', gap: '0.6rem', flexWrap: 'wrap' }}>
            <Link className="button primary" style={linkButtonStyle} to="/">
              ホームへ
            </Link>
            <button
              type="button"
              className="button"
              onClick={() => {
                setIndex(0);
                setAnswers([]);
              }}
            >
              もう一周する
            </button>
          </div>
        </section>

        {/* 間違えた問題がどの章のものか分かるようにしておく */}
        {wrongCount > 0 && (
          <section className="panel" style={panelStyle}>
            <span className="small muted">間違えたクイズ</span>
            <ul className="small" style={{ margin: 0, paddingLeft: '1.2rem' }}>
              {answers
                .filter((a) => !a.correct)
                .map((a) => {
                  const item = items.find((candidate) => candidate.quiz.id === a.quizId);
                  return (
                    <li key={a.quizId}>
                      {item === undefined ? (
                        <span className="mono">{a.quizId}</span>
                      ) : (
                        <Link to={`/lessons/${item.lessonId}`}>{item.lessonTitle}</Link>
                      )}
                      <span className="faint">（次に出るのは {a.dueOn}）</span>
                    </li>
                  );
                })}
            </ul>
          </section>
        )}
      </div>
    );
  }

  // ---------------------------------------------------------------- 1 問ずつ出す

  const item = items[index];
  if (item === undefined) {
    return <p className="notice measure">問題を取り出せませんでした。ページを開き直してください。</p>;
  }
  const answered = answers.some((a) => a.quizId === item.quiz.id);
  const isLast = index === items.length - 1;

  return (
    <div className="stack">
      <div style={counterStyle}>
        <span className="small muted">
          {items.length} 問中 <strong>{index + 1}</strong> 問目
        </span>
        <span className="small faint">
          <Link to={`/lessons/${item.lessonId}`}>{item.lessonTitle}</Link>
          {item.sectionNo !== null && ` の第 ${item.sectionNo} 節`}
        </span>
      </div>

      <Quiz
        key={item.quiz.id}
        quiz={item.quiz}
        schema={schema}
        label={`復習 ${index + 1}/${items.length}`}
        startAnswering
        onAnswered={(result) => record(item.quiz.id, result.correct, result.dueOn)}
      />

      <div style={{ display: 'flex', gap: '0.6rem', alignItems: 'center', flexWrap: 'wrap' }}>
        <button
          type="button"
          className="button primary"
          disabled={!answered}
          onClick={() => setIndex(index + 1)}
        >
          {isLast ? '結果を見る' : '次の問題へ'}
        </button>
        {!answered && <span className="small faint">答えると次へ進めます。</span>}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- 小道具

/** 次に読むと良い章。まだ終わっていない最初の章を選ぶ */
function pickNextLesson(course: Course | null): LessonSummary | null {
  if (course === null) return null;
  const lessons = course.parts.flatMap((part) => part.lessons);
  const unfinished = lessons.find(
    (lesson) =>
      lesson.sectionsRead < lesson.sectionCount ||
      lesson.quizzesCorrect < lesson.quizCount ||
      lesson.questionsDone < lesson.questionCount,
  );
  return unfinished ?? lessons[0] ?? null;
}

// ---------------------------------------------------------------- 見た目

const panelStyle: CSSProperties = {
  padding: '1rem 1.1rem',
  display: 'flex',
  flexDirection: 'column',
  gap: '0.6rem',
};

const headingStyle: CSSProperties = {
  margin: 0,
  fontSize: '1.1rem',
};

const counterStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'baseline',
  justifyContent: 'space-between',
  gap: '1rem',
  flexWrap: 'wrap',
};

const linkButtonStyle: CSSProperties = {
  textDecoration: 'none',
  display: 'inline-block',
};
