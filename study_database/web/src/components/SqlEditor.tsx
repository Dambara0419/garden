// SQL を書くためのエディタ。CodeMirror 6 を PostgreSQL 方言で使う。
// キーボードだけで操作を完結できるようにしてある（Ctrl/Cmd + Enter で実行、Escape で抜ける）。

import { useEffect, useMemo, useRef, useState } from 'react';
import CodeMirror from '@uiw/react-codemirror';
import { githubDark, githubLight } from '@uiw/codemirror-theme-github';
import { PostgreSQL, sql } from '@codemirror/lang-sql';
import { Prec, type Extension } from '@codemirror/state';
import { Decoration, EditorView, keymap } from '@codemirror/view';
import type { SchemaInfo } from '../types';

type Props = {
  /** エディタの中身 */
  value: string;
  /** 中身が変わったときに呼ばれる */
  onChange: (value: string) => void;
  /** Ctrl/Cmd + Enter で呼ばれる。渡さなければ実行のキー操作は付かない */
  onRun?: () => void;
  /** 補完に使うテーブルと列。GET /api/schema の結果をそのまま渡す */
  schema?: SchemaInfo | null;
  /** 読み取り専用にする（クイズの題材 SQL を見せるときなど） */
  readOnly?: boolean;
  /** 最低限の高さ。既定は 9rem */
  minHeight?: string;
  /** PgError.position（1 始まりの文字位置）。渡すとその位置に波線を引く */
  errorPosition?: number;
  /** 空のときに薄く出す案内文 */
  placeholder?: string;
};

/** インデント 1 つ分 */
const INDENT = '  ';

export default function SqlEditor({
  value,
  onChange,
  onRun,
  schema,
  readOnly = false,
  minHeight = '9rem',
  errorPosition,
  placeholder,
}: Props) {
  const dark = useDarkMode();

  // onRun は呼ばれるたびに新しい関数になりがちなので、
  // キーマップを作り直さずに済むよう ref 経由で参照する
  const onRunRef = useRef(onRun);
  useEffect(() => {
    onRunRef.current = onRun;
  }, [onRun]);

  const completionSchema = useMemo(() => buildCompletionSchema(schema), [schema]);

  const extensions = useMemo<Extension[]>(
    () => [
      sql({
        dialect: PostgreSQL,
        schema: completionSchema,
        // 検索パスに public が入っているので、修飾なしでも public のテーブルを補完する
        defaultSchema: 'public',
        upperCaseKeywords: true,
      }),
      EditorView.lineWrapping,
      errorUnderline(errorPosition),
      // basicSetup の既定キーより先に効かせたいので最優先にする
      Prec.highest(
        keymap.of([
          {
            key: 'Mod-Enter',
            preventDefault: true,
            run: () => {
              const run = onRunRef.current;
              if (run === undefined) return false;
              run();
              return true;
            },
          },
          {
            // Escape でフォーカスを外す。Tab がインデントに使われているため、
            // これが無いとキーボードだけでエディタから出られなくなる
            key: 'Escape',
            run: (view) => {
              view.contentDOM.blur();
              return true;
            },
          },
          { key: 'Tab', run: indentSelection, shift: outdentSelection },
        ]),
      ),
    ],
    [completionSchema, errorPosition],
  );

  return (
    <div className="sql-editor">
      <CodeMirror
        value={value}
        onChange={onChange}
        extensions={extensions}
        theme={dark ? githubDark : githubLight}
        editable={!readOnly}
        readOnly={readOnly}
        minHeight={minHeight}
        placeholder={placeholder}
        basicSetup={{ highlightActiveLine: !readOnly, highlightActiveLineGutter: !readOnly }}
      />
      <div className="sql-editor-hint">
        {onRun !== undefined && (
          <span>
            <kbd>{isMac() ? 'Cmd' : 'Ctrl'}</kbd> + <kbd>Enter</kbd> で実行
          </span>
        )}
        <span>
          <kbd>Tab</kbd> でインデント / <kbd>Esc</kbd> でエディタから抜ける
        </span>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- 補完用のスキーマ

/**
 * GET /api/schema の形を lang-sql の補完が使える形に変換する。
 * { public: { film: ['film_id', 'title', ...] }, lab: {...} } という入れ子にする。
 */
function buildCompletionSchema(
  info: SchemaInfo | null | undefined,
): Record<string, Record<string, string[]>> {
  const namespace: Record<string, Record<string, string[]>> = {};
  if (info === null || info === undefined) return namespace;
  for (const entry of info.schemas) {
    const tables: Record<string, string[]> = {};
    for (const table of entry.tables) {
      tables[table.name] = table.columns.map((column) => column.name);
    }
    namespace[entry.name] = tables;
  }
  return namespace;
}

// ---------------------------------------------------------------- エラー位置の下線

/**
 * PostgreSQL が返した文字位置に波線を引く拡張を作る。
 * position は 1 始まりなので 1 引いてから使う。位置が無いときは何もしない拡張を返す。
 */
function errorUnderline(position: number | undefined): Extension {
  if (position === undefined || position < 1) return [];
  return EditorView.decorations.of((view) => {
    const doc = view.state.doc;
    const from = Math.min(position - 1, doc.length);
    if (from >= doc.length) return Decoration.none;
    // 1 文字だけだと見づらいので、そこから続く語の終わりまで引く
    const line = doc.lineAt(from);
    const rest = line.text.slice(from - line.from);
    const word = /^[A-Za-z0-9_$."]+/.exec(rest);
    const width = word === null ? 1 : (word[0]?.length ?? 1);
    const to = Math.min(from + width, doc.length);
    return Decoration.set([Decoration.mark({ class: 'cm-error-underline' }).range(from, to)]);
  });
}

// ---------------------------------------------------------------- Tab の扱い

/** Tab: カーソル位置にインデントを入れる。複数行を選んでいるときは各行の先頭に入れる */
function indentSelection(view: EditorView): boolean {
  const state = view.state;
  const range = state.selection.main;
  const startLine = state.doc.lineAt(range.from);
  const endLine = state.doc.lineAt(range.to);
  if (startLine.number === endLine.number) {
    view.dispatch(state.replaceSelection(INDENT));
    return true;
  }
  const changes: { from: number; insert: string }[] = [];
  for (let n = startLine.number; n <= endLine.number; n += 1) {
    changes.push({ from: state.doc.line(n).from, insert: INDENT });
  }
  view.dispatch({ changes });
  return true;
}

/** Shift + Tab: 行頭のインデントを 1 つ外す */
function outdentSelection(view: EditorView): boolean {
  const state = view.state;
  const range = state.selection.main;
  const startLine = state.doc.lineAt(range.from);
  const endLine = state.doc.lineAt(range.to);
  const changes: { from: number; to: number }[] = [];
  for (let n = startLine.number; n <= endLine.number; n += 1) {
    const line = state.doc.line(n);
    const spaces = /^ {1,2}/.exec(line.text);
    if (spaces !== null) {
      changes.push({ from: line.from, to: line.from + (spaces[0]?.length ?? 0) });
    }
  }
  if (changes.length === 0) return true;
  view.dispatch({ changes });
  return true;
}

// ---------------------------------------------------------------- 小道具

/** OS の配色設定が暗いかどうかを見る。切り替えにも追従する */
function useDarkMode(): boolean {
  const [dark, setDark] = useState(() => matchDark().matches);
  useEffect(() => {
    const query = matchDark();
    const handle = (event: MediaQueryListEvent) => setDark(event.matches);
    query.addEventListener('change', handle);
    return () => query.removeEventListener('change', handle);
  }, []);
  return dark;
}

function matchDark(): MediaQueryList {
  return window.matchMedia('(prefers-color-scheme: dark)');
}

/** キーの表示を Cmd にするか Ctrl にするかの判定 */
function isMac(): boolean {
  return navigator.userAgent.includes('Mac');
}
