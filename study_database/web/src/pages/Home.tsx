// ホーム画面。コース全体の入口。
// ここでやることは 4 つ。
//   1. 「続きから」を一番目立つ場所に置く
//   2. 今日復習すべきクイズが何問あるかを知らせる
//   3. Part ごとに章のカードを並べ、章ごとの進み具合（節・クイズ・演習）を見せる
//   4. コース全体の進捗を出す

import { useEffect, useState, type CSSProperties } from 'react';
import { Link } from 'react-router-dom';
import { getCourse } from '../api';
import ProgressBar from '../components/ProgressBar';
import type { Course, LessonSummary } from '../types';

/**
 * 最後に開いた章を覚えておく localStorage のキー。
 * Lesson.tsx が書き、このページが読む。api には「最後に見た章」を持つ場所が無いので、
 * ブラウザ側だけで覚えておく。
 */
const LAST_LESSON_KEY = 'study_database:last-lesson';

export default function Home() {
  const [course, setCourse] = useState<Course | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let alive = true;
    void (async () => {
      const result = await getCourse();
      if (!alive) return;
      setLoading(false);
      if (result.ok) {
        setCourse(result.data);
        setErrorMessage(null);
      } else {
        setErrorMessage(result.error.message);
      }
    })();
    return () => {
      alive = false;
    };
  }, []);

  if (loading) {
    return <p className="small faint">コースを読み込んでいます…</p>;
  }

  if (course === null) {
    return (
      <p className="notice measure">
        コースの目次を読み込めませんでした。{errorMessage ?? ''}
      </p>
    );
  }

  const lessons = allLessons(course);
  const resume = pickResumeLesson(course);
  const totals = countTotals(lessons);
  const due = course.summary.quizzesDue;

  return (
    <div className="stack">
      {lessons.length === 0 && (
        <p className="notice measure">
          章がまだ 1 つもありません。content/lessons に教材を置いて api を読み直させてください。
        </p>
      )}

      {/* 1. 続きから。最後に開いた章、無ければ最初の未完了の章 */}
      {resume !== null && (
        <section className="panel" style={resumeStyle}>
          <div>
            <p className="small muted" style={{ margin: '0 0 0.2rem' }}>
              続きから
            </p>
            <h2 style={{ margin: '0 0 0.3rem', fontSize: '1.15rem' }}>
              {resume.lesson.title}
            </h2>
            <p className="small muted" style={{ margin: 0 }}>
              {resume.reason}
            </p>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '1rem', flexWrap: 'wrap' }}>
            <ProgressBar
              value={resume.lesson.sectionsRead}
              max={resume.lesson.sectionCount}
              label={`${resume.lesson.title} の節の既読数`}
              title="節"
            />
            <Link className="button primary" style={linkButtonStyle} to={`/lessons/${resume.lesson.id}`}>
              この章を開く
            </Link>
          </div>
        </section>
      )}

      {/* 2. 今日の復習。0 問のときは出さない */}
      {due > 0 && (
        <section className="panel" style={reviewStyle}>
          <span>
            今日復習すべきクイズが <strong>{due} 問</strong> あります。
          </span>
          <Link className="button" style={linkButtonStyle} to="/review">
            復習を始める
          </Link>
        </section>
      )}

      {/* 3. コース全体の進捗 */}
      <section className="panel" style={panelStyle}>
        <h2 style={sectionTitleStyle}>コース全体の進み具合</h2>
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem' }}>
          <ProgressBar
            value={totals.sectionsRead}
            max={totals.sectionCount}
            label="コース全体で読んだ節の数"
            title="節を読む　"
            width="14rem"
          />
          <ProgressBar
            value={course.summary.quizzesAnswered}
            max={course.summary.quizCount}
            label="コース全体で答えたクイズの数"
            title="クイズ　　"
            width="14rem"
          />
          <ProgressBar
            value={course.summary.questionsDone}
            max={course.summary.questionCount}
            label="コース全体で終えた演習の数"
            title="演習　　　"
            width="14rem"
          />
        </div>
        <p className="small muted" style={{ margin: 0 }}>
          全 {course.summary.lessonCount} 章。クイズは一度答えると復習の箱に入り、間隔をあけて出てきます。
        </p>
      </section>

      {/* 4. Part ごとの章の一覧 */}
      {course.parts.map((part) => (
        <section key={part.id}>
          <h2 style={sectionTitleStyle}>{part.title}</h2>
          <p className="small muted" style={{ margin: '0 0 0.7rem' }}>
            {part.description}
          </p>
          {part.lessons.length === 0 ? (
            <p className="small faint" style={{ margin: 0 }}>
              この部にはまだ章がありません。
            </p>
          ) : (
            <div style={cardGridStyle}>
              {part.lessons.map((lesson) => (
                <LessonCard key={lesson.id} lesson={lesson} />
              ))}
            </div>
          )}
        </section>
      ))}
    </div>
  );
}

// ---------------------------------------------------------------- 章のカード

/** 章 1 つ分のカード。押すとその章へ行く */
function LessonCard({ lesson }: { lesson: LessonSummary }) {
  const done = isLessonDone(lesson);
  return (
    <Link to={`/lessons/${lesson.id}`} className="panel" style={cardStyle}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', flexWrap: 'wrap' }}>
        <span className="tag mono">第 {lesson.order} 章</span>
        {done && <span className="tag ok">○ 一通り終了</span>}
      </div>
      <strong>{lesson.title}</strong>
      <p className="small muted" style={{ margin: 0 }}>
        {lesson.summary}
      </p>
      <div style={{ display: 'flex', flexDirection: 'column', gap: '0.2rem' }}>
        <ProgressBar
          value={lesson.sectionsRead}
          max={lesson.sectionCount}
          label={`${lesson.title} で読んだ節の数`}
          title="節　"
          width="6rem"
        />
        <ProgressBar
          value={lesson.quizzesCorrect}
          max={lesson.quizCount}
          label={`${lesson.title} で正解したクイズの数`}
          title="クイズ"
          width="6rem"
        />
        <ProgressBar
          value={lesson.questionsDone}
          max={lesson.questionCount}
          label={`${lesson.title} で終えた演習の数`}
          title="演習　"
          width="6rem"
        />
      </div>
    </Link>
  );
}

// ---------------------------------------------------------------- 計算

/** コース全体の章を、Part の並び順のまま 1 本の配列にする */
function allLessons(course: Course): LessonSummary[] {
  return course.parts.flatMap((part) => part.lessons);
}

/** その章を一通り終えたか。節も読み、クイズも正解し、演習も終えている状態 */
function isLessonDone(lesson: LessonSummary): boolean {
  return (
    lesson.sectionsRead >= lesson.sectionCount &&
    lesson.quizzesCorrect >= lesson.quizCount &&
    lesson.questionsDone >= lesson.questionCount
  );
}

/** 節の合計。CourseSummary には節の数が無いので章から足し上げる */
function countTotals(lessons: LessonSummary[]): { sectionCount: number; sectionsRead: number } {
  let sectionCount = 0;
  let sectionsRead = 0;
  for (const lesson of lessons) {
    sectionCount += lesson.sectionCount;
    sectionsRead += lesson.sectionsRead;
  }
  return { sectionCount, sectionsRead };
}

/**
 * 「続きから」に出す章を決める。
 *   1. 最後に開いた章（localStorage）。ただし今のコースに残っている章に限る
 *   2. 無ければ最初の未完了の章
 *   3. それも無ければ（全部終わっていれば）最初の章
 */
function pickResumeLesson(course: Course): { lesson: LessonSummary; reason: string } | null {
  const lessons = allLessons(course);
  const first = lessons[0];
  if (first === undefined) return null;

  const lastId = readLastLessonId();
  const last = lessons.find((lesson) => lesson.id === lastId);
  if (last !== undefined) {
    return { lesson: last, reason: '最後に開いた章です。' };
  }

  const unfinished = lessons.find((lesson) => !isLessonDone(lesson));
  if (unfinished !== undefined) {
    return { lesson: unfinished, reason: 'まだ終わっていない最初の章です。' };
  }

  return { lesson: first, reason: '全部終わっています。読み返すならここから。' };
}

/** localStorage から最後に開いた章の ID を読む。読めなければ null */
function readLastLessonId(): string | null {
  try {
    return window.localStorage.getItem(LAST_LESSON_KEY);
  } catch {
    // プライベートウィンドウなどで localStorage が使えないことがある
    return null;
  }
}

// ---------------------------------------------------------------- 見た目
// styles.css は別の担当者のファイルなので、このページでしか使わない指定はここに置く。

const panelStyle: CSSProperties = {
  padding: '1rem 1.1rem',
  display: 'flex',
  flexDirection: 'column',
  gap: '0.7rem',
};

const resumeStyle: CSSProperties = {
  ...panelStyle,
  flexDirection: 'row',
  alignItems: 'center',
  justifyContent: 'space-between',
  flexWrap: 'wrap',
  gap: '1rem',
  borderLeft: '3px solid var(--accent)',
};

const reviewStyle: CSSProperties = {
  padding: '0.7rem 1.1rem',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  flexWrap: 'wrap',
  gap: '0.8rem',
  borderLeft: '3px solid var(--warn)',
  background: 'var(--warn-weak)',
};

const sectionTitleStyle: CSSProperties = {
  margin: '0 0 0.2rem',
  fontSize: '1.05rem',
};

const cardGridStyle: CSSProperties = {
  display: 'grid',
  gridTemplateColumns: 'repeat(auto-fill, minmax(17rem, 1fr))',
  gap: '0.8rem',
};

const cardStyle: CSSProperties = {
  padding: '0.9rem 1rem',
  display: 'flex',
  flexDirection: 'column',
  gap: '0.45rem',
  color: 'inherit',
  textDecoration: 'none',
};

/** Link を button のように見せるときの微調整 */
const linkButtonStyle: CSSProperties = {
  textDecoration: 'none',
  display: 'inline-block',
};
