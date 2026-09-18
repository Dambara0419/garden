// 章（レッスン）の画面。この学習アプリの中心。
//
// 読み進め方の決まりごと。
//   - 初めて読む章では最初の節だけを開く。節末のクイズに答えると次の節が開く。
//     クイズが無い節は「次へ」ボタンで開く。
//   - 一度読んだ節（Section.read）は最初からすべて開く。読み返すため。
//   - 節が開いたら POST /api/progress/section で既読にする。
//
// 画面の並びは上から、目次 → 導入文 → 節 → 章末演習 → メモ → 公式ドキュメント → 前後の章。

import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { Link, useParams } from 'react-router-dom';
import { getLesson, getSchema, markSectionRead, saveNote } from '../api';
import Quiz from '../components/Quiz';
import Markdown from '../components/Markdown';
import type { Lesson as LessonData, QuestionSummary, SchemaInfo, Section } from '../types';

/** 最後に開いた章を覚えておく localStorage のキー。Home.tsx がこれを読む */
const LAST_LESSON_KEY = 'study_database:last-lesson';

/** メモを自動保存するまでの待ち時間。入力が止まってからこれだけ待つ */
const NOTE_SAVE_DELAY_MS = 1000;

export default function Lesson() {
  const params = useParams();
  const lessonId = params['lessonId'] ?? '';

  const [lesson, setLesson] = useState<LessonData | null>(null);
  const [loading, setLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  /** どこまでの節を開いているか（0 始まりの添字） */
  const [openUpTo, setOpenUpTo] = useState(0);
  /** この画面で答えたクイズの ID。節を開く判定に使う */
  const [answeredQuizIds, setAnsweredQuizIds] = useState<string[]>([]);
  /** sql 型クイズの補完に使う。sql 型クイズがある章だけ読み込む */
  const [schema, setSchema] = useState<SchemaInfo | null>(null);

  // メモ欄
  const [note, setNote] = useState('');
  const [noteState, setNoteState] = useState<'saved' | 'dirty' | 'saving' | 'error'>('saved');
  const noteTimer = useRef<number | undefined>(undefined);
  /** まだ保存していないメモ。画面を離れるときに投げるために持っておく */
  const pendingNote = useRef<{ lessonId: string; body: string } | null>(null);

  /** 既読にする要求を二重に送らないための覚え書き。"03_join#2" の形で入れる */
  const markedSections = useRef<Set<string>>(new Set());

  // ---------------------------------------------------------------- 章を読み込む

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setLesson(null);
    setErrorMessage(null);
    setOpenUpTo(0);
    setAnsweredQuizIds([]);
    setNote('');
    setNoteState('saved');
    markedSections.current = new Set();

    void (async () => {
      const result = await getLesson(lessonId);
      if (!alive) return;
      setLoading(false);
      if (!result.ok) {
        setErrorMessage(result.error.message);
        return;
      }
      const data = result.data;
      setLesson(data);
      setNote(data.note);
      setOpenUpTo(initialOpenUpTo(data.sections));
      rememberLastLesson(data.id);
    })();

    return () => {
      alive = false;
      // 章を離れるとき、保存待ちのメモが残っていたら投げてから離れる
      if (noteTimer.current !== undefined) window.clearTimeout(noteTimer.current);
      const pending = pendingNote.current;
      pendingNote.current = null;
      if (pending !== null) void saveNote(pending.lessonId, pending.body);
    };
  }, [lessonId]);

  // sql 型のクイズがある章でだけ、補完用のスキーマを取りに行く
  useEffect(() => {
    if (lesson === null) return;
    const hasSqlQuiz = lesson.sections.some((section) =>
      section.quizzes.some((quiz) => quiz.type === 'sql'),
    );
    if (!hasSqlQuiz) return;
    let alive = true;
    void (async () => {
      const result = await getSchema();
      if (alive && result.ok) setSchema(result.data);
    })();
    return () => {
      alive = false;
    };
  }, [lesson]);

  // 開いている節を既読にする。同じ節は一度しか送らない
  useEffect(() => {
    if (lesson === null) return;
    for (let index = 0; index <= openUpTo && index < lesson.sections.length; index += 1) {
      const section = lesson.sections[index];
      if (section === undefined || section.read) continue;
      const key = `${lesson.id}#${section.no}`;
      if (markedSections.current.has(key)) continue;
      markedSections.current.add(key);
      void markSectionRead(lesson.id, section.no);
    }
  }, [lesson, openUpTo]);

  // 今いちばん下の節のクイズに全部答えたら、次の節を開く
  useEffect(() => {
    if (lesson === null) return;
    const current = lesson.sections[openUpTo];
    if (current === undefined) return;
    if (current.quizzes.length === 0) return; // クイズが無い節は「次へ」ボタンで進む
    if (!isSectionCleared(current, answeredQuizIds)) return;
    if (openUpTo >= lesson.sections.length - 1) return;
    setOpenUpTo(openUpTo + 1);
  }, [lesson, openUpTo, answeredQuizIds]);

  // ---------------------------------------------------------------- メモ

  /** メモを書き換えたとき。1 秒入力が止まったら保存する */
  function changeNote(value: string) {
    setNote(value);
    setNoteState('dirty');
    pendingNote.current = { lessonId, body: value };
    if (noteTimer.current !== undefined) window.clearTimeout(noteTimer.current);
    noteTimer.current = window.setTimeout(() => {
      void storeNote(value);
    }, NOTE_SAVE_DELAY_MS);
  }

  /** メモを api に保存する */
  async function storeNote(value: string) {
    setNoteState('saving');
    const result = await saveNote(lessonId, value);
    if (result.ok) {
      pendingNote.current = null;
      setNoteState('saved');
    } else {
      setNoteState('error');
    }
  }

  // ---------------------------------------------------------------- 表示

  if (loading) {
    return <p className="small faint">章を読み込んでいます…</p>;
  }

  if (lesson === null) {
    return (
      <div className="stack measure">
        <p className="notice">この章を読み込めませんでした。{errorMessage ?? ''}</p>
        <p className="small">
          <Link to="/">ホームへ戻る</Link>
        </p>
      </div>
    );
  }

  const sections = lesson.sections;

  return (
    <div className="stack">
      {/* 目次。既読の節（開いている節）へ飛べる */}
      <nav className="panel" style={tocStyle} aria-label="この章の目次">
        <span className="small muted">目次</span>
        <ol style={tocListStyle}>
          {sections.map((section, index) => {
            const opened = index <= openUpTo;
            return (
              <li key={section.no}>
                {opened ? (
                  <button type="button" className="button small" onClick={() => scrollToSection(section.no)}>
                    {section.no}. {section.heading}
                    {isRead(section, index, openUpTo) && ' ✓'}
                  </button>
                ) : (
                  <span className="button small" style={lockedStyle} title="まだ開いていません">
                    {section.no}. {section.heading}
                  </span>
                )}
              </li>
            );
          })}
        </ol>
      </nav>

      {lesson.intro.trim() !== '' && <Markdown>{lesson.intro}</Markdown>}

      {sections.length === 0 && <p className="notice measure">この章にはまだ節がありません。</p>}

      {/* 節。開いているところまでを順に出す */}
      {sections.slice(0, openUpTo + 1).map((section, index) => (
        <section key={section.no} id={`section-${section.no}`} style={sectionStyle}>
          <h2 style={headingStyle}>
            <span className="muted mono" style={{ fontSize: '0.85rem' }}>
              {section.no}.
            </span>{' '}
            {section.heading}
          </h2>

          <Markdown>{section.markdown}</Markdown>

          {section.quizzes.map((quiz, quizIndex) => (
            <Quiz
              key={quiz.id}
              quiz={quiz}
              schema={schema}
              label={section.quizzes.length > 1 ? `クイズ ${quizIndex + 1}` : 'クイズ'}
              onAnswered={() =>
                setAnsweredQuizIds((current) =>
                  current.includes(quiz.id) ? current : [...current, quiz.id],
                )
              }
            />
          ))}

          {/* その節で学んだことを使う演習。読んだ直後に手を動かせるようここに置く */}
          <SectionQuestions
            questions={lesson.questions.filter((q) => q.section === section.no)}
          />

          {/* いちばん下の節にだけ「次へ」を出す。まだ節が残っているときだけ */}
          {index === openUpTo && index < sections.length - 1 && (
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.8rem', flexWrap: 'wrap' }}>
              {section.quizzes.length === 0 || isSectionCleared(section, answeredQuizIds) ? (
                <button type="button" className="button primary" onClick={() => setOpenUpTo(openUpTo + 1)}>
                  次へ: {sections[index + 1]?.heading ?? '次の節'}
                </button>
              ) : (
                <>
                  <span className="small muted">上のクイズに答えると次の節が開きます。</span>
                  <button type="button" className="button small" onClick={() => setOpenUpTo(openUpTo + 1)}>
                    答えずに次へ進む
                  </button>
                </>
              )}
            </div>
          )}
        </section>
      ))}

      {/* 章末の演習 */}
      {lesson.questions.length > 0 && (
        <section className="panel" style={panelStyle}>
          <h2 style={headingStyle}>この章の演習（まとめ）</h2>
          <p className="small muted" style={{ margin: 0 }}>
            解説を読み終えたら、実際に SQL を書いて確かめます。
          </p>
          <ul style={questionListStyle}>
            {lesson.questions.map((question) => (
              <li key={question.id}>
                <Link to={`/questions/${question.id}`} style={questionLinkStyle}>
                  <span className={statusClassName(question.status)}>{STATUS_LABEL[question.status]}</span>
                  <span>{question.title}</span>
                  <span className="small faint mono" style={{ marginLeft: 'auto' }}>
                    {'★'.repeat(question.difficulty)}
                    {question.type === 'mutation' ? '・書き換え' : ''}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* 章のメモ。書くと 1 秒後に自動保存する */}
      <section className="panel" style={panelStyle}>
        <div style={{ display: 'flex', alignItems: 'baseline', gap: '0.6rem' }}>
          <h2 style={headingStyle}>この章のメモ</h2>
          <span className="small faint">{NOTE_STATE_LABEL[noteState]}</span>
        </div>
        <textarea
          className="button"
          style={noteAreaStyle}
          value={note}
          placeholder="あとで自分が読み返すためのメモ。書くと自動で保存します。"
          onChange={(event) => changeNote(event.target.value)}
          aria-label="この章のメモ"
        />
      </section>

      {/* 公式ドキュメントへのリンク */}
      {lesson.docs.length > 0 && (
        <section className="panel" style={panelStyle}>
          <h2 style={headingStyle}>公式ドキュメント</h2>
          <ul className="small" style={{ margin: 0, paddingLeft: '1.2rem' }}>
            {lesson.docs.map((doc) => (
              <li key={doc.url}>
                <a href={doc.url} target="_blank" rel="noopener noreferrer">
                  {doc.title}
                </a>
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* 前後の章 */}
      <nav style={pagerStyle} aria-label="前後の章">
        {lesson.prevLessonId === null ? (
          <span className="small faint">これが最初の章です</span>
        ) : (
          <Link className="button" style={linkButtonStyle} to={`/lessons/${lesson.prevLessonId}`}>
            ← 前の章
          </Link>
        )}
        {lesson.nextLessonId === null ? (
          <span className="small faint">これが最後の章です</span>
        ) : (
          <Link className="button" style={linkButtonStyle} to={`/lessons/${lesson.nextLessonId}`}>
            次の章 →
          </Link>
        )}
      </nav>
    </div>
  );
}

// ---------------------------------------------------------------- 計算と小道具

/**
 * 最初に開いておく節の位置（0 始まりの添字）。
 * 既読の節はすべて開き、その次の 1 節も開く。初めての章なら最初の節だけになる。
 */
function initialOpenUpTo(sections: Section[]): number {
  let lastRead = -1;
  sections.forEach((section, index) => {
    if (section.read) lastRead = index;
  });
  return Math.max(0, Math.min(lastRead + 1, sections.length - 1));
}

/** その節のクイズに全部答えたか。前に答えたものも数える */
function isSectionCleared(section: Section, answeredQuizIds: string[]): boolean {
  return section.quizzes.every((quiz) => quiz.answered || answeredQuizIds.includes(quiz.id));
}

/** 目次に ✓ を出すか。api が既読と言っているか、この画面で開いた節なら既読 */
function isRead(section: Section, index: number, openUpTo: number): boolean {
  return section.read || index <= openUpTo;
}

/** 目次から節へ飛ぶ */
function scrollToSection(no: number) {
  const element = document.getElementById(`section-${no}`);
  element?.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

/** 最後に開いた章を覚えておく。使えないブラウザ設定でも画面は壊さない */
function rememberLastLesson(lessonId: string) {
  try {
    window.localStorage.setItem(LAST_LESSON_KEY, lessonId);
  } catch {
    // プライベートウィンドウなどで localStorage が使えないことがある。覚えないだけで害は無い
  }
}

const STATUS_LABEL: Record<QuestionSummary['status'], string> = {
  todo: '未着手',
  in_progress: '取り組み中',
  done: '○ 完了',
  skipped: '飛ばした',
};

/** 状態に合わせたタグの色。完了だけ緑にする */
function statusClassName(status: QuestionSummary['status']): string {
  return status === 'done' ? 'tag ok' : 'tag';
}

const NOTE_STATE_LABEL: Record<'saved' | 'dirty' | 'saving' | 'error', string> = {
  saved: '保存済み',
  dirty: '未保存（入力が止まると保存します）',
  saving: '保存中…',
  error: '保存に失敗しました',
};

// ---------------------------------------------------------------- 見た目
// styles.css は別の担当者のファイルなので、この画面でしか使わない指定はここに置く。

const panelStyle: CSSProperties = {
  padding: '1rem 1.1rem',
  display: 'flex',
  flexDirection: 'column',
  gap: '0.6rem',
};

const tocStyle: CSSProperties = {
  padding: '0.7rem 1rem',
  display: 'flex',
  alignItems: 'baseline',
  gap: '0.7rem',
  flexWrap: 'wrap',
  position: 'sticky',
  top: 0,
  zIndex: 1,
};

const tocListStyle: CSSProperties = {
  listStyle: 'none',
  display: 'flex',
  flexWrap: 'wrap',
  gap: '0.35rem',
  margin: 0,
  padding: 0,
};

/** まだ開いていない節。押せないことが見て分かるように薄くする */
const lockedStyle: CSSProperties = {
  opacity: 0.5,
  cursor: 'default',
};

const sectionStyle: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: '0.9rem',
  scrollMarginTop: '4rem',
};

const headingStyle: CSSProperties = {
  margin: 0,
  fontSize: '1.1rem',
};

const questionListStyle: CSSProperties = {
  listStyle: 'none',
  margin: 0,
  padding: 0,
  display: 'flex',
  flexDirection: 'column',
  gap: '0.3rem',
};

const questionLinkStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: '0.6rem',
  padding: '0.35rem 0.5rem',
  borderRadius: 'var(--radius)',
  color: 'inherit',
  textDecoration: 'none',
  border: '1px solid var(--border)',
};

const noteAreaStyle: CSSProperties = {
  width: '100%',
  minHeight: '7rem',
  resize: 'vertical',
  fontFamily: 'inherit',
  lineHeight: 1.8,
};

const pagerStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  gap: '1rem',
  flexWrap: 'wrap',
};

const linkButtonStyle: CSSProperties = {
  textDecoration: 'none',
  display: 'inline-block',
};


/**
 * 1 つの節の直後に出す演習。
 * 章末まで待たずに、読んだことをその場で使ってもらうための入口。
 */
function SectionQuestions({ questions }: { questions: QuestionSummary[] }) {
  if (questions.length === 0) return null;

  const allDone = questions.every((q) => q.status === 'done');

  return (
    <div
      className="panel"
      style={{
        padding: '0.9rem 1.1rem',
        borderLeft: '3px solid var(--accent)',
        display: 'grid',
        gap: '0.6rem',
      }}
    >
      <div className="small muted">
        {allDone
          ? 'この節の演習 — 解き終わっています'
          : 'この節で学んだことを使って解いてみましょう'}
      </div>
      <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'grid', gap: '0.4rem' }}>
        {questions.map((question) => (
          <li key={question.id} style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
            <span
              className="small"
              style={{
                minWidth: '3.4rem',
                textAlign: 'center',
                padding: '0.1rem 0.4rem',
                borderRadius: '999px',
                border: '1px solid var(--border)',
                color: question.status === 'done' ? 'var(--ok)' : 'var(--muted)',
              }}
            >
              {question.status === 'done' ? '完了' : '未着手'}
            </span>
            <Link to={`/questions/${question.id}`}>{question.title}</Link>
            <span className="small faint">
              {'★'.repeat(question.difficulty)}
              {question.type === 'mutation' ? '・書き換え' : ''}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
