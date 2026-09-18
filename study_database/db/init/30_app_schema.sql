-- ============================================================================
-- 学習アプリ自身が使うテーブル群。
--
-- ここに入るのは「あなたの学習の進み具合」であって、練習の題材ではない。
-- そのため make reset-data で Pagila を初期状態に戻しても app スキーマは残る。
--
-- 練習で自分のテーブルを作るときは lab スキーマを使う（Playground で
--   CREATE TABLE lab.my_table (...);
-- のように書く）。public スキーマは Pagila 専用と考えておくと混乱しない。
-- ============================================================================

CREATE SCHEMA IF NOT EXISTS app;
CREATE SCHEMA IF NOT EXISTS lab;

COMMENT ON SCHEMA app IS '学習アプリの進捗データ。reset-data では消えない';
COMMENT ON SCHEMA lab IS '自分で自由にテーブルを作ってよい練習用スキーマ';

-- ----------------------------------------------------------------------------
-- 演習の提出履歴。正解・不正解にかかわらず全部残す
-- ----------------------------------------------------------------------------
CREATE TABLE app.attempts (
    id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    question_id  text        NOT NULL,
    lesson_id    text        NOT NULL,
    sql          text        NOT NULL,
    passed       boolean     NOT NULL,
    error        text,
    duration_ms  integer,
    created_at   timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX attempts_question_created_idx
    ON app.attempts (question_id, created_at DESC);

COMMENT ON TABLE app.attempts IS '演習の提出履歴。第 11 章で自分のクエリ履歴を分析する題材にもなる';

-- ----------------------------------------------------------------------------
-- 演習ごとの到達状況
-- ----------------------------------------------------------------------------
CREATE TYPE app.progress_status AS ENUM ('todo', 'in_progress', 'done', 'skipped');

CREATE TABLE app.question_progress (
    question_id   text PRIMARY KEY,
    lesson_id     text        NOT NULL,
    status        app.progress_status NOT NULL DEFAULT 'todo',
    attempt_count integer     NOT NULL DEFAULT 0,
    last_sql      text,
    completed_at  timestamptz,
    updated_at    timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX question_progress_lesson_idx ON app.question_progress (lesson_id);

-- ----------------------------------------------------------------------------
-- 解説の節ごとの既読。ここまで読んだ、を覚えておくために使う
-- ----------------------------------------------------------------------------
CREATE TABLE app.section_progress (
    lesson_id   text    NOT NULL,
    section_no  integer NOT NULL,
    read_at     timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (lesson_id, section_no)
);

-- ----------------------------------------------------------------------------
-- 解説の途中に挟まるクイズの結果。
-- box は Leitner 方式の箱番号で、正解するたびに 1 つ上がり復習間隔が伸びる。
-- ----------------------------------------------------------------------------
CREATE TABLE app.quiz_results (
    quiz_id       text PRIMARY KEY,
    lesson_id     text        NOT NULL,
    section_no    integer,
    box           integer     NOT NULL DEFAULT 0,
    correct_count integer     NOT NULL DEFAULT 0,
    wrong_count   integer     NOT NULL DEFAULT 0,
    last_correct  boolean,
    answered_at   timestamptz NOT NULL DEFAULT now(),
    due_on        date        NOT NULL DEFAULT CURRENT_DATE,
    CONSTRAINT quiz_results_box_range CHECK (box BETWEEN 0 AND 5)
);

CREATE INDEX quiz_results_due_idx ON app.quiz_results (due_on);

COMMENT ON COLUMN app.quiz_results.box IS
    'Leitner の箱。0=間違えた直後（翌日）, 1=+1日, 2=+3日, 3=+7日, 4=+14日, 5=+30日';

CREATE TABLE app.quiz_attempts (
    id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    quiz_id     text        NOT NULL,
    lesson_id   text        NOT NULL,
    answer      jsonb       NOT NULL,
    correct     boolean     NOT NULL,
    created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX quiz_attempts_quiz_idx ON app.quiz_attempts (quiz_id, created_at DESC);

-- ----------------------------------------------------------------------------
-- 章ごとの自由メモ
-- ----------------------------------------------------------------------------
CREATE TABLE app.notes (
    lesson_id  text PRIMARY KEY,
    body       text        NOT NULL DEFAULT '',
    updated_at timestamptz NOT NULL DEFAULT now()
);

-- ----------------------------------------------------------------------------
-- 第 12 章「ビュー・関数・トリガー・権限」で使う練習用ロール。
-- 権限の実験をするときの相手役。ログインはできるが何の権限も持たせていない。
-- ----------------------------------------------------------------------------
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'apprentice') THEN
        CREATE ROLE apprentice LOGIN PASSWORD 'apprentice';
    END IF;
END
$$;

COMMENT ON ROLE apprentice IS '第 12 章の権限演習で使う、権限をほとんど持たない練習用ロール';
