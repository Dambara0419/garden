// ============================================================================
// content/ 以下の教材ファイルを読んでメモリに持つ。
//
// 教材は「ファイルが唯一の正」。DB には進捗しか入っていない。
// そのため api は起動時に content/ をまるごと読み、開発中はファイルの変更を
// 見張って読み直す。形式は docs/CONTRACT.md「教材ファイルの形式」が仕様。
//
// 読み込みで見つけた不備は例外にせず problems に文章でためる。
//   - 章が 1 つ壊れていてもサーバは動き続ける（他の章は読める）
//   - verify（src/verify.ts）が problems を読んで教材の不備として報告する
// エラー文は教材を書く人が最も頻繁に見るものなので、
// 「どのファイルの何が悪いか」が分かる日本語で書く。
// ============================================================================

import fs from 'node:fs';
import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import matter from 'gray-matter';
import { parse as parseYaml } from 'yaml';

// ---------------------------------------------------------------- 教材の置き場所

/** 教材ディレクトリ。docker では /content、ホストで動かすときは CONTENT_DIR を渡す */
export const CONTENT_DIR = process.env.CONTENT_DIR ?? '/content';

// ---------------------------------------------------------------- 読み込んだ教材の型

export type QuizType = 'choice' | 'multi' | 'predict' | 'sql';

/** クイズ 1 問。答え（answer）も入っているので、そのままクライアントに渡してはいけない */
export type QuizContent = {
  /** 全体の ID。"00_intro#tables-and-rows" */
  id: string;
  /** 章の中での ID。"tables-and-rows" */
  localId: string;
  lessonId: string;
  /** どの節にあるか（1 始まり） */
  sectionNo: number;
  type: QuizType;
  question: string;
  explain: string;
  /** choice / multi と、選択式の predict で使う */
  choices: string[] | null;
  /** choice は添字、multi は添字の配列、predict は添字か文字列、sql は模範解答の SQL */
  answer: number | number[] | string;
  /** predict で学習者に見せて実行する SQL */
  sql: string | null;
  /** sql 型でエディタの初期値にする文字列 */
  starter: string | null;
  /** sql 型の模範解答 */
  solution: string | null;
  /** sql 型で行の順序まで一致させるか */
  ordered: boolean;
};

/** 章の中の 1 節。## 見出しごとに 1 つできる */
export type SectionContent = {
  no: number;
  heading: string;
  /** quiz ブロックを取り除いた本文 */
  markdown: string;
  quizzes: QuizContent[];
};

/** 章末演習 1 問。付随する SQL ファイルもここに読み込んでおく */
export type QuestionContent = {
  /** 全体の ID。"00_intro/q01" */
  id: string;
  /** ファイル名から拡張子を取ったもの。"q01" */
  name: string;
  lessonId: string;
  lessonTitle: string;
  title: string;
  type: 'query' | 'mutation';
  difficulty: 1 | 2 | 3;
  /** この演習が振り返る節の番号（1 始まり）。lesson.md の ## の並び順に対応する。
   *  指定が無ければ null で、章末にだけ並ぶ。 */
  section: number | null;
  ordered: boolean;
  hints: string[];
  starter: string;
  /** 問題文（frontmatter を除いた本文） */
  markdown: string;
  /** qNN.solution.sql。type: query では必須 */
  solutionSql: string | null;
  /** qNN.setup.sql。採点前に同じトランザクションで流す */
  setupSql: string | null;
  /** qNN.check.sql。type: mutation では必須 */
  checkSql: string | null;
};

export type LessonContent = {
  id: string;
  title: string;
  summary: string;
  partId: string;
  /** コース全体での通し番号（1 始まり） */
  order: number;
  docs: { title: string; url: string }[];
  /** 最初の ## より前の本文 */
  intro: string;
  sections: SectionContent[];
  questions: QuestionContent[];
};

export type PartContent = {
  id: string;
  title: string;
  description: string;
  lessonIds: string[];
};

/** 読み込んだ教材の全体。ルーターはこれを引いて応答を組み立てる */
export type CourseContent = {
  title: string;
  parts: PartContent[];
  /** course.yaml に並んだ順の章 ID */
  lessonIds: string[];
  lessons: Map<string, LessonContent>;
  /** "00_intro#xxx" で引ける */
  quizzes: Map<string, QuizContent>;
  /** "00_intro/q01" で引ける */
  questions: Map<string, QuestionContent>;
  /** 読み込み中に見つかった不備。verify がそのまま報告する */
  problems: string[];
  loadedAt: Date;
};

// ---------------------------------------------------------------- 小さな道具

/** エラー文に出すための、content/ から見た相対パス */
function rel(file: string): string {
  return path.relative(CONTENT_DIR, file) || path.basename(file);
}

/** 値が「中身のある文字列」か */
function isText(value: unknown): value is string {
  return typeof value === 'string' && value.trim() !== '';
}

/** ファイルが無ければ null を返す読み込み。無いこと自体が正常な付随ファイル用 */
async function readIfExists(file: string): Promise<string | null> {
  try {
    return await readFile(file, 'utf8');
  } catch (err) {
    if (isNotFound(err)) return null;
    throw err;
  }
}

function isNotFound(err: unknown): boolean {
  return typeof err === 'object' && err !== null && 'code' in err && err.code === 'ENOENT';
}

/** 例外から 1 行の説明を取り出す */
function reason(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

/** 例外の説明を 1 行にまとめる。YAML のエラーは何行にもなって読みにくいので詰める */
function oneLine(err: unknown): string {
  const text = reason(err).replace(/\s+/g, ' ').trim();
  return text.length > 200 ? `${text.slice(0, 200)}…` : text;
}

// ============================================================================
// 1. course.yaml を読む
// ============================================================================

type CourseFile = {
  title: string;
  parts: PartContent[];
};

/**
 * course.yaml を読んで部（part）と章の並びを取り出す。
 * ここが壊れていると何も組み立てられないので、この関数だけは例外を投げる。
 */
async function loadCourseFile(): Promise<CourseFile> {
  const file = path.join(CONTENT_DIR, 'course.yaml');
  const text = await readIfExists(file);
  if (text === null) {
    throw new Error(`${rel(file)} がありません。教材の目次ファイルなので必ず置いてください。`);
  }

  let data: unknown;
  try {
    data = parseYaml(text);
  } catch (err) {
    throw new Error(`${rel(file)} を YAML として読めません: ${oneLine(err)}`);
  }
  if (typeof data !== 'object' || data === null) {
    throw new Error(`${rel(file)} の中身が空です。title と parts を書いてください。`);
  }

  const record = data as Record<string, unknown>;
  if (!isText(record['title'])) {
    throw new Error(`${rel(file)} に title がありません。コース名を書いてください。`);
  }
  const rawParts = record['parts'];
  if (!Array.isArray(rawParts) || rawParts.length === 0) {
    throw new Error(`${rel(file)} の parts が配列ではありません。部を 1 つ以上並べてください。`);
  }

  const parts: PartContent[] = [];
  for (let i = 0; i < rawParts.length; i++) {
    const where = `${rel(file)} の parts[${i}]`;
    const part = rawParts[i];
    if (typeof part !== 'object' || part === null) {
      throw new Error(`${where} が id / title / lessons を持つ対応表ではありません。`);
    }
    const p = part as Record<string, unknown>;
    if (!isText(p['id'])) throw new Error(`${where} に id がありません。`);
    if (!isText(p['title'])) throw new Error(`${where}（${String(p['id'])}）に title がありません。`);
    const lessons = p['lessons'];
    if (!Array.isArray(lessons) || lessons.length === 0) {
      throw new Error(`${where}（${String(p['id'])}）の lessons が空です。章 ID を並べてください。`);
    }
    const lessonIds: string[] = [];
    for (const lessonId of lessons) {
      if (!isText(lessonId)) {
        throw new Error(`${where}（${String(p['id'])}）の lessons に文字列でない項目があります。`);
      }
      lessonIds.push(lessonId.trim());
    }
    parts.push({
      id: p['id'].trim(),
      title: p['title'].trim(),
      description: isText(p['description']) ? p['description'].trim() : '',
      lessonIds,
    });
  }

  return { title: record['title'].trim(), parts };
}

// ============================================================================
// 2. lesson.md を節に割り、quiz ブロックを取り出す
// ============================================================================

/** ``` や ~~~ で始まる行か。中身のフェンス記号と情報文字列を返す */
function readFence(line: string): { marker: string; info: string } | null {
  const match = /^\s*(`{3,}|~{3,})(.*)$/.exec(line);
  if (match === null) return null;
  return { marker: match[1]!, info: (match[2] ?? '').trim() };
}

type BodyParts = {
  intro: string;
  sections: { heading: string; lines: string[]; quizzes: RawQuiz[] }[];
};

type RawQuiz = { yaml: string; line: number };

/**
 * lesson.md の本文を節に割り、quiz コードブロックを取り出す。
 *
 * - `##` で始まる行が節の境目。`###` 以下は節を作らない。
 * - コードブロック（``` や ~~~）の中の `##` は見出しとして扱わない。
 *   SQL のコメントや markdown の例が誤って節になるのを防ぐため。
 * - ```quiz のブロックは本文から取り除き、YAML の文字列として集める。
 *   節の中での並び順はそのまま保つ。
 */
function splitBody(body: string, file: string, problems: string[]): BodyParts {
  const lines = body.split('\n');
  const introLines: string[] = [];
  const sections: BodyParts['sections'] = [];

  /** 今書き込んでいる場所。節がまだ始まっていなければ intro */
  let currentLines = introLines;
  let currentQuizzes: RawQuiz[] | null = null;

  let fence: string | null = null; // 開いているコードブロックのフェンス記号
  let quizLines: string[] | null = null; // quiz ブロックを読んでいる最中の中身
  let quizStartLine = 0;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    const fenceHere = readFence(line);

    // ---- コードブロックの中
    if (fence !== null) {
      const closes =
        fenceHere !== null && fenceHere.marker[0] === fence[0] && fenceHere.marker.length >= fence.length && fenceHere.info === '';
      if (closes) {
        if (quizLines !== null) {
          // quiz ブロックが閉じた。本文には残さず、クイズとして積む
          const quiz: RawQuiz = { yaml: quizLines.join('\n'), line: quizStartLine };
          if (currentQuizzes === null) {
            problems.push(
              `${rel(file)} の ${quizStartLine} 行目: 最初の ## より前に quiz ブロックがあります。` +
                `クイズは節（## 見出し）の中に置いてください。`,
            );
          } else {
            currentQuizzes.push(quiz);
          }
          quizLines = null;
        } else {
          currentLines.push(line);
        }
        fence = null;
        continue;
      }
      if (quizLines !== null) quizLines.push(line);
      else currentLines.push(line);
      continue;
    }

    // ---- コードブロックの外
    if (fenceHere !== null) {
      fence = fenceHere.marker;
      if (fenceHere.info === 'quiz') {
        quizLines = [];
        quizStartLine = i + 1;
      } else {
        currentLines.push(line);
      }
      continue;
    }

    const heading = /^##\s+(.*\S)\s*$/.exec(line);
    if (heading !== null && !line.startsWith('###')) {
      const section = { heading: heading[1]!, lines: [] as string[], quizzes: [] as RawQuiz[] };
      sections.push(section);
      currentLines = section.lines;
      currentQuizzes = section.quizzes;
      continue;
    }

    currentLines.push(line);
  }

  if (fence !== null) {
    problems.push(
      `${rel(file)}: コードブロック（${fence}）が閉じていません。同じ記号の行で閉じてください。`,
    );
    if (quizLines !== null) {
      problems.push(`${rel(file)} の ${quizStartLine} 行目: quiz ブロックが閉じていません。`);
    }
  }

  return { intro: introLines.join('\n').trim(), sections };
}

/** quiz ブロックの YAML を 1 問のクイズにする。壊れていれば problems に書いて null を返す */
function parseQuiz(
  raw: RawQuiz,
  lessonId: string,
  sectionNo: number,
  file: string,
  problems: string[],
): QuizContent | null {
  const where = `${rel(file)} の ${raw.line} 行目の quiz`;

  let data: unknown;
  try {
    data = parseYaml(raw.yaml);
  } catch (err) {
    problems.push(`${where}: YAML として読めません: ${oneLine(err)}`);
    return null;
  }
  if (typeof data !== 'object' || data === null) {
    problems.push(`${where}: 中身が空です。id / type / question / explain を書いてください。`);
    return null;
  }
  const q = data as Record<string, unknown>;

  if (!isText(q['id'])) {
    problems.push(`${where}: id がありません。章の中で一意な文字列を付けてください。`);
    return null;
  }
  const localId = q['id'].trim();
  const label = `${where}（id: ${localId}）`;

  const type = q['type'];
  if (type !== 'choice' && type !== 'multi' && type !== 'predict' && type !== 'sql') {
    problems.push(`${label}: type が ${String(type)} です。choice / multi / predict / sql のどれかにしてください。`);
    return null;
  }
  if (!isText(q['question'])) {
    problems.push(`${label}: question がありません。設問の文を書いてください。`);
    return null;
  }
  if (!isText(q['explain'])) {
    problems.push(`${label}: explain がありません。答えを見せた後の解説を書いてください。`);
    return null;
  }

  // choices は choice / multi で必須、predict では任意
  let choices: string[] | null = null;
  const rawChoices = q['choices'];
  if (rawChoices !== undefined && rawChoices !== null) {
    if (!Array.isArray(rawChoices) || rawChoices.length === 0) {
      problems.push(`${label}: choices は選択肢の配列にしてください。`);
      return null;
    }
    choices = rawChoices.map((choice) => String(choice));
  }

  const quiz: QuizContent = {
    id: `${lessonId}#${localId}`,
    localId,
    lessonId,
    sectionNo,
    type,
    question: q['question'],
    explain: q['explain'],
    choices,
    answer: 0,
    sql: null,
    starter: null,
    solution: null,
    ordered: q['ordered'] === true,
  };

  if (type === 'choice') {
    if (choices === null) {
      problems.push(`${label}: choice には choices が必要です。`);
      return null;
    }
    const answer = q['answer'];
    if (typeof answer !== 'number' || !Number.isInteger(answer) || answer < 0 || answer >= choices.length) {
      problems.push(
        `${label}: answer が ${String(answer)} です。choices の添字（0 〜 ${choices.length - 1}）で書いてください。`,
      );
      return null;
    }
    quiz.answer = answer;
    return quiz;
  }

  if (type === 'multi') {
    if (choices === null) {
      problems.push(`${label}: multi には choices が必要です。`);
      return null;
    }
    const answer = q['answer'];
    if (!Array.isArray(answer) || answer.length === 0) {
      problems.push(`${label}: answer が配列ではありません。正解の添字を [0, 2] のように並べてください。`);
      return null;
    }
    const indexes: number[] = [];
    for (const value of answer) {
      if (typeof value !== 'number' || !Number.isInteger(value) || value < 0 || value >= choices.length) {
        problems.push(
          `${label}: answer に ${String(value)} が入っています。choices の添字（0 〜 ${choices.length - 1}）で書いてください。`,
        );
        return null;
      }
      indexes.push(value);
    }
    quiz.answer = [...new Set(indexes)].sort((a, b) => a - b);
    return quiz;
  }

  if (type === 'predict') {
    if (!isText(q['sql'])) {
      problems.push(`${label}: predict には sql が必要です。結果を予想させる SQL を書いてください。`);
      return null;
    }
    quiz.sql = q['sql'].trim();
    const answer = q['answer'];
    if (choices !== null) {
      if (typeof answer !== 'number' || !Number.isInteger(answer) || answer < 0 || answer >= choices.length) {
        problems.push(
          `${label}: choices があるので answer は添字（0 〜 ${choices.length - 1}）で書いてください。今は ${String(answer)} です。`,
        );
        return null;
      }
      quiz.answer = answer;
    } else {
      if (answer === undefined || answer === null) {
        problems.push(`${label}: answer がありません。実行結果として期待する文字列を書いてください。`);
        return null;
      }
      quiz.answer = String(answer);
    }
    return quiz;
  }

  // type === 'sql'
  if (!isText(q['solution'])) {
    problems.push(`${label}: sql 型には solution が必要です。模範解答の SQL を書いてください。`);
    return null;
  }
  quiz.solution = q['solution'].trim();
  quiz.answer = quiz.solution;
  quiz.starter = isText(q['starter']) ? q['starter'] : '';
  return quiz;
}

// ============================================================================
// 3. 章末演習（questions/qNN.md）を読む
// ============================================================================

/** 演習 ID に使える名前か。URL のパスに組み立てるので記号を絞る */
const QUESTION_NAME_PATTERN = /^[A-Za-z0-9_-]+$/;

async function loadQuestions(
  lessonId: string,
  lessonTitle: string,
  lessonDir: string,
  problems: string[],
): Promise<QuestionContent[]> {
  const dir = path.join(lessonDir, 'questions');
  let entries: string[];
  try {
    entries = await readdir(dir);
  } catch (err) {
    if (isNotFound(err)) return []; // 演習が無い章もありうる
    throw err;
  }

  const names = entries
    .filter((name) => name.endsWith('.md'))
    .map((name) => name.slice(0, -'.md'.length))
    .sort();

  const questions: QuestionContent[] = [];
  for (const name of names) {
    const file = path.join(dir, `${name}.md`);
    if (!QUESTION_NAME_PATTERN.test(name)) {
      problems.push(`${rel(file)}: ファイル名に使えない文字があります。英数字と _ - だけにしてください。`);
      continue;
    }
    const question = await loadQuestion(lessonId, lessonTitle, dir, name, problems);
    if (question !== null) questions.push(question);
  }
  return questions;
}

async function loadQuestion(
  lessonId: string,
  lessonTitle: string,
  dir: string,
  name: string,
  problems: string[],
): Promise<QuestionContent | null> {
  const file = path.join(dir, `${name}.md`);
  const text = await readFile(file, 'utf8');

  let parsed: { data: Record<string, unknown>; content: string };
  try {
    const result = matter(text);
    parsed = { data: result.data as Record<string, unknown>, content: result.content };
  } catch (err) {
    problems.push(`${rel(file)}: frontmatter を読めません: ${reason(err)}`);
    return null;
  }
  const front = parsed.data;

  if (!isText(front['title'])) {
    problems.push(`${rel(file)}: frontmatter に title がありません。演習の題名を書いてください。`);
    return null;
  }
  const type = front['type'];
  if (type !== 'query' && type !== 'mutation') {
    problems.push(`${rel(file)}: type が ${String(type)} です。query か mutation にしてください。`);
    return null;
  }
  const difficulty = front['difficulty'];
  if (difficulty !== 1 && difficulty !== 2 && difficulty !== 3) {
    problems.push(`${rel(file)}: difficulty が ${String(difficulty)} です。1 / 2 / 3 のどれかにしてください。`);
    return null;
  }
  if (parsed.content.trim() === '') {
    problems.push(`${rel(file)}: 本文が空です。frontmatter の下に問題文を書いてください。`);
    return null;
  }

  // section: この演習がどの節を振り返るものか
  let section: number | null = null;
  const rawSection = front['section'];
  if (rawSection !== undefined && rawSection !== null) {
    if (typeof rawSection !== 'number' || !Number.isInteger(rawSection) || rawSection < 1) {
      problems.push(`${rel(file)}: section は 1 以上の整数にしてください（lesson.md の ## の何番目か）。`);
      return null;
    }
    section = rawSection;
  }

  const hints: string[] = [];
  const rawHints = front['hints'];
  if (rawHints !== undefined && rawHints !== null) {
    if (!Array.isArray(rawHints)) {
      problems.push(`${rel(file)}: hints は文字列の配列にしてください。`);
      return null;
    }
    for (const hint of rawHints) hints.push(String(hint));
  }

  const solutionSql = await readIfExists(path.join(dir, `${name}.solution.sql`));
  const setupSql = await readIfExists(path.join(dir, `${name}.setup.sql`));
  const checkSql = await readIfExists(path.join(dir, `${name}.check.sql`));

  if (type === 'query' && solutionSql === null) {
    problems.push(`${rel(file)}: type: query なので ${name}.solution.sql が必要です。模範解答を置いてください。`);
    return null;
  }
  if (type === 'mutation' && checkSql === null) {
    problems.push(
      `${rel(file)}: type: mutation なので ${name}.check.sql が必要です。` +
        `(name text, pass boolean, detail text) を返す SELECT を置いてください。`,
    );
    return null;
  }

  return {
    id: `${lessonId}/${name}`,
    name,
    lessonId,
    lessonTitle,
    title: front['title'].trim(),
    type,
    difficulty,
    section,
    ordered: front['ordered'] === true,
    hints,
    starter: typeof front['starter'] === 'string' ? front['starter'] : '',
    markdown: parsed.content.trim(),
    solutionSql,
    setupSql,
    checkSql,
  };
}

// ============================================================================
// 4. 章 1 つを読む
// ============================================================================

async function loadLesson(
  lessonId: string,
  partId: string,
  order: number,
  problems: string[],
): Promise<LessonContent | null> {
  const dir = path.join(CONTENT_DIR, 'lessons', lessonId);
  const file = path.join(dir, 'lesson.md');
  const text = await readIfExists(file);
  if (text === null) {
    problems.push(`${rel(file)} がありません。章 ${lessonId} の解説を置いてください。`);
    return null;
  }

  let front: Record<string, unknown>;
  let body: string;
  try {
    const result = matter(text);
    front = result.data as Record<string, unknown>;
    body = result.content;
  } catch (err) {
    problems.push(`${rel(file)}: frontmatter を読めません: ${reason(err)}`);
    return null;
  }

  if (!isText(front['title'])) {
    problems.push(`${rel(file)}: frontmatter に title がありません。章の題名を書いてください。`);
    return null;
  }
  if (!isText(front['summary'])) {
    problems.push(`${rel(file)}: frontmatter に summary がありません。章の一行説明を書いてください。`);
    return null;
  }

  const docs: { title: string; url: string }[] = [];
  const rawDocs = front['docs'];
  if (Array.isArray(rawDocs)) {
    for (let i = 0; i < rawDocs.length; i++) {
      const doc = rawDocs[i];
      if (typeof doc !== 'object' || doc === null) {
        problems.push(`${rel(file)}: docs[${i}] が title と url の対応表ではありません。`);
        continue;
      }
      const d = doc as Record<string, unknown>;
      if (!isText(d['title']) || !isText(d['url'])) {
        problems.push(`${rel(file)}: docs[${i}] に title か url がありません。`);
        continue;
      }
      docs.push({ title: d['title'].trim(), url: d['url'].trim() });
    }
  } else if (rawDocs !== undefined && rawDocs !== null) {
    problems.push(`${rel(file)}: docs は {title, url} の配列にしてください。`);
  }

  // 本文を節に割り、quiz ブロックを取り出す
  const parts = splitBody(body, file, problems);
  if (parts.sections.length === 0) {
    problems.push(`${rel(file)}: ## の見出しが 1 つもありません。節に分けてください。`);
  }

  const sections: SectionContent[] = [];
  const seenQuizIds = new Set<string>();
  for (let i = 0; i < parts.sections.length; i++) {
    const raw = parts.sections[i]!;
    const no = i + 1;
    const quizzes: QuizContent[] = [];
    for (const rawQuiz of raw.quizzes) {
      const quiz = parseQuiz(rawQuiz, lessonId, no, file, problems);
      if (quiz === null) continue;
      if (seenQuizIds.has(quiz.localId)) {
        problems.push(
          `${rel(file)} の ${rawQuiz.line} 行目: クイズの id「${quiz.localId}」が章の中で重複しています。`,
        );
        continue;
      }
      seenQuizIds.add(quiz.localId);
      quizzes.push(quiz);
    }
    sections.push({ no, heading: raw.heading, markdown: raw.lines.join('\n').trim(), quizzes });
  }

  const title = front['title'].trim();
  const questions = await loadQuestions(lessonId, title, dir, problems);

  return {
    id: lessonId,
    title,
    summary: front['summary'].trim(),
    partId,
    order,
    docs,
    intro: parts.intro,
    sections,
    questions,
  };
}

// ============================================================================
// 5. 全部まとめて読む
// ============================================================================

/** content/ を丸ごと読み直す。course.yaml が壊れているときだけ例外を投げる */
export async function loadContent(): Promise<CourseContent> {
  const problems: string[] = [];
  const course = await loadCourseFile();

  const lessons = new Map<string, LessonContent>();
  const quizzes = new Map<string, QuizContent>();
  const questions = new Map<string, QuestionContent>();
  const lessonIds: string[] = [];

  let order = 0;
  for (const part of course.parts) {
    for (const lessonId of part.lessonIds) {
      if (lessons.has(lessonId)) {
        problems.push(`content/course.yaml: 章 ${lessonId} が 2 回並んでいます。`);
        continue;
      }
      order++;
      const lesson = await loadLesson(lessonId, part.id, order, problems);
      if (lesson === null) {
        // 読めなかった章は飛ばす。他の章は読めるようにしておく
        order--;
        continue;
      }
      lessons.set(lessonId, lesson);
      lessonIds.push(lessonId);
      for (const section of lesson.sections) {
        for (const quiz of section.quizzes) quizzes.set(quiz.id, quiz);
      }
      for (const question of lesson.questions) questions.set(question.id, question);
    }
  }

  // course.yaml に載っていないディレクトリがあれば知らせる（書いたのに目次に足し忘れた場合）
  const listed = new Set(course.parts.flatMap((part) => part.lessonIds));
  const lessonsDir = path.join(CONTENT_DIR, 'lessons');
  let entries: fs.Dirent[] = [];
  try {
    entries = await readdir(lessonsDir, { withFileTypes: true });
  } catch (err) {
    if (!isNotFound(err)) throw err;
    problems.push(`content/lessons/ がありません。章のディレクトリを置く場所です。`);
  }
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    if (!listed.has(entry.name)) {
      problems.push(
        `content/lessons/${entry.name}/ は course.yaml に載っていません。目次に足すか、ディレクトリを消してください。`,
      );
    }
  }

  // course.yaml の並び順のうち、実際に読めた章だけを parts に残す
  const parts: PartContent[] = course.parts.map((part) => ({
    ...part,
    lessonIds: part.lessonIds.filter((id) => lessons.has(id)),
  }));

  return {
    title: course.title,
    parts,
    lessonIds,
    lessons,
    quizzes,
    questions,
    problems,
    loadedAt: new Date(),
  };
}

// ============================================================================
// 6. 読み込んだものを保持し、変更を見張る
// ============================================================================

let current: CourseContent | null = null;
let loading: Promise<CourseContent> | null = null;

/** 空の教材。course.yaml が読めないときでもサーバが動くようにするための置き換え */
function emptyContent(problem: string): CourseContent {
  return {
    title: '教材を読み込めませんでした',
    parts: [],
    lessonIds: [],
    lessons: new Map(),
    quizzes: new Map(),
    questions: new Map(),
    problems: [problem],
    loadedAt: new Date(),
  };
}

/**
 * 教材を読み直す。
 * 失敗しても例外は投げず、前に読めていた内容をそのまま保つ（サーバは落とさない）。
 */
export async function reloadContent(): Promise<CourseContent> {
  try {
    const content = await loadContent();
    current = content;
    console.log(
      `[content] ${rel(CONTENT_DIR)} を読み込みました: ${content.lessons.size} 章 / ` +
        `クイズ ${content.quizzes.size} 問 / 演習 ${content.questions.size} 問`,
    );
    // 不備が多いときに起動ログが埋まらないよう、ここでは先頭だけ出す。
    // 全部を読みたいときは verify（npm run verify）を使う
    for (const problem of content.problems.slice(0, 5)) console.warn(`[content] 注意: ${problem}`);
    if (content.problems.length > 5) {
      console.warn(
        `[content] 注意: ほかにも ${content.problems.length - 5} 件あります。npm run verify で全部見られます。`,
      );
    }
    return content;
  } catch (err) {
    const message = reason(err);
    console.error(`[content] 教材を読み込めませんでした: ${message}`);
    if (current !== null) {
      console.error('[content] 前回読み込んだ内容をそのまま使います。');
      return current;
    }
    current = emptyContent(`教材を読み込めませんでした: ${message}`);
    return current;
  }
}

/** 読み込み済みの教材を返す。まだなら最初の読み込みを待つ */
export function getContent(): Promise<CourseContent> {
  if (current !== null) return Promise.resolve(current);
  if (loading === null) loading = reloadContent();
  return loading;
}

/** 起動してから一度でも読み込めていれば、その時刻。/api/health が使う */
export function contentLoadedAt(): Date | null {
  return current === null ? null : current.loadedAt;
}

// ---------------------------------------------------------------- 変更の監視

let reloadTimer: NodeJS.Timeout | null = null;

/**
 * content/ 以下の変更を見張って読み直す。
 * エディタは保存のたびに何度もイベントを出すので 1 秒まとめてから読む。
 */
function watchContent(): void {
  try {
    const watcher = fs.watch(CONTENT_DIR, { recursive: true }, (_event, filename) => {
      if (reloadTimer !== null) clearTimeout(reloadTimer);
      reloadTimer = setTimeout(() => {
        reloadTimer = null;
        console.log(`[content] ${filename ?? '教材'} が変わったので読み直します`);
        void reloadContent();
      }, 1000);
      // 読み直しの待ち時間でプロセスを生かし続けない
      reloadTimer.unref();
    });
    // 監視のためだけにプロセスを生かし続けない（verify はこれで終われる）
    watcher.unref();
    watcher.on('error', (err) => {
      console.warn(`[content] 変更の監視を続けられません: ${reason(err)}`);
    });
  } catch (err) {
    // 監視できなくても学習はできる。起動は続ける
    console.warn(`[content] 変更の監視を始められません: ${reason(err)}`);
  }
}

// 起動時に 1 回読み、そのあとは変更を見張る
void getContent();
watchContent();
