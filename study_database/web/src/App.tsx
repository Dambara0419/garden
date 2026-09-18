// アプリ全体の骨格。ルーティングと、左のナビゲーション・上のヘッダー・右の本文の配置を持つ。

import { useEffect, useState } from 'react';
import { BrowserRouter, NavLink, Route, Routes, useLocation } from 'react-router-dom';
import { getCourse } from './api';
import SchemaSidebar from './components/SchemaSidebar';
import Home from './pages/Home';
import Lesson from './pages/Lesson';
import Playground from './pages/Playground';
import Question from './pages/Question';
import Review from './pages/Review';
import Sessions from './pages/Sessions';
import type { Course, LessonSummary } from './types';

export default function App() {
  return (
    <BrowserRouter>
      <Layout />
    </BrowserRouter>
  );
}

function Layout() {
  const location = useLocation();
  const [course, setCourse] = useState<Course | null>(null);
  const [courseError, setCourseError] = useState<string | null>(null);
  const [showSchema, setShowSchema] = useState(false);

  // 進捗はどのページでも操作されうるので、ページを移るたびに取り直して
  // ヘッダーの進捗バーを最新にしておく。失敗しても画面は出す。
  useEffect(() => {
    let alive = true;
    void (async () => {
      const result = await getCourse();
      if (!alive) return;
      if (result.ok) {
        setCourse(result.data);
        setCourseError(null);
      } else {
        setCourseError(result.error.message);
      }
    })();
    return () => {
      alive = false;
    };
  }, [location.pathname]);

  const where = describeLocation(location.pathname, course);

  return (
    <div className={showSchema ? 'app with-drawer' : 'app'}>
      <nav className="nav" aria-label="全体のナビゲーション">
        <div className="nav-brand">{course?.title ?? 'PostgreSQL 実践コース'}</div>
        <ul className="nav-list">
          <li>
            <NavItem to="/" mark="■" label="ホーム" />
          </li>
          <li>
            <NavItem
              to="/review"
              mark="◆"
              label="復習"
              badge={course === null || course.summary.quizzesDue === 0 ? undefined : String(course.summary.quizzesDue)}
            />
          </li>
          <li>
            <NavItem to="/playground" mark="▶" label="Playground" />
          </li>
          <li>
            <NavItem to="/sessions" mark="⇉" label="2 つの接続" />
          </li>
          <li>
            {/* スキーマだけはページではなく、右から開く引き出し */}
            <button
              type="button"
              className={showSchema ? 'nav-item is-current' : 'nav-item'}
              aria-pressed={showSchema}
              onClick={() => setShowSchema((open) => !open)}
            >
              <span className="nav-item-mark">▤</span>
              <span>スキーマ</span>
            </button>
          </li>
        </ul>
      </nav>

      <div className="main">
        <header className="header">
          <div className="header-row">
            <h1 className="header-title">{where.title}</h1>
            {where.sub !== '' && <span className="header-sub">{where.sub}</span>}
            <CourseProgress course={course} failed={courseError !== null} />
          </div>
        </header>

        <main className="content">
          {courseError !== null && (
            <p className="notice measure">
              コース情報の読み込みに失敗しました。api が起動しているか確認してください。（{courseError}）
            </p>
          )}
          <Routes>
            <Route path="/" element={<Home />} />
            <Route path="/lessons/:lessonId" element={<Lesson />} />
            {/*
              演習 ID は "03_join/q01" のようにスラッシュを含む。
              /questions/03_join/q01 という 2 段のパスでも受けたいので、
              :questionId の形と、残り全部を受ける形の両方を置いてある。
              ページ側は useParams() の questionId、無ければ params['*'] を見ること。
            */}
            <Route path="/questions/:questionId" element={<Question />} />
            <Route path="/questions/*" element={<Question />} />
            <Route path="/playground" element={<Playground />} />
            <Route path="/review" element={<Review />} />
            <Route path="/sessions" element={<Sessions />} />
            <Route path="*" element={<NotFound />} />
          </Routes>
        </main>
      </div>

      {showSchema && (
        <aside className="drawer" aria-label="スキーマ">
          <SchemaSidebar onClose={() => setShowSchema(false)} />
        </aside>
      )}
    </div>
  );
}

/** ナビゲーションの 1 項目。現在地は色だけでなく太字と左の縦線でも示す */
function NavItem({
  to,
  mark,
  label,
  badge,
}: {
  to: string;
  mark: string;
  label: string;
  badge?: string;
}) {
  return (
    <NavLink to={to} end={to === '/'} className={({ isActive }) => (isActive ? 'nav-item is-current' : 'nav-item')}>
      <span className="nav-item-mark">{mark}</span>
      <span>{label}</span>
      {badge !== undefined && <span className="nav-badge">{badge}</span>}
    </NavLink>
  );
}

/** ヘッダー右側の、コース全体の進捗バー */
function CourseProgress({ course, failed }: { course: Course | null; failed: boolean }) {
  if (course === null) {
    return <span className="header-progress faint">{failed ? '進捗は取得できていません' : '進捗を読み込み中…'}</span>;
  }
  const s = course.summary;
  const total = s.questionCount + s.quizCount;
  const done = s.questionsDone + s.quizzesAnswered;
  const percent = total === 0 ? 0 : Math.round((done / total) * 100);
  return (
    <span className="header-progress">
      <span>
        演習 {s.questionsDone}/{s.questionCount}・クイズ {s.quizzesAnswered}/{s.quizCount}
      </span>
      <span
        className="progress-bar"
        role="progressbar"
        aria-valuenow={percent}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-label="コース全体の進捗"
      >
        <span className="progress-bar-fill" style={{ width: `${percent}%` }} />
      </span>
      <span>{percent}%</span>
    </span>
  );
}

function NotFound() {
  return (
    <div className="placeholder measure">
      <h2>ページがありません</h2>
      <p>この URL に対応する画面はありません。左のナビゲーションから移動してください。</p>
    </div>
  );
}

// ---------------------------------------------------------------- ヘッダーの見出し

/** 今どこを見ているかを、ヘッダーに出す文言にする */
function describeLocation(pathname: string, course: Course | null): { title: string; sub: string } {
  const lessonMatch = /^\/lessons\/([^/]+)/.exec(pathname);
  if (lessonMatch !== null) {
    const lessonId = decodeURIComponent(lessonMatch[1] ?? '');
    const lesson = findLesson(course, lessonId);
    return { title: lesson?.title ?? lessonId, sub: lessonId };
  }

  const questionMatch = /^\/questions\/(.+)/.exec(pathname);
  if (questionMatch !== null) {
    const questionId = decodeURIComponent(questionMatch[1] ?? '');
    const lessonId = questionId.split('/')[0] ?? '';
    const lesson = findLesson(course, lessonId);
    return { title: lesson === null ? '演習' : `${lesson.title}｜演習`, sub: questionId };
  }

  if (pathname === '/playground') return { title: 'Playground', sub: '自由に SQL を試す場所' };
  if (pathname === '/review') return { title: '復習', sub: '今日やるべきクイズ' };
  if (pathname === '/sessions') return { title: '2 つの接続', sub: 'トランザクションとロックの観察' };
  if (pathname === '/') return { title: course?.title ?? 'PostgreSQL 実践コース', sub: '' };
  return { title: 'PostgreSQL 実践コース', sub: '' };
}

/** コースの目次から章を探す。見つからなければ null */
function findLesson(course: Course | null, lessonId: string): LessonSummary | null {
  if (course === null) return null;
  for (const part of course.parts) {
    for (const lesson of part.lessons) {
      if (lesson.id === lessonId) return lesson;
    }
  }
  return null;
}
