// GET /api/schema の結果を折りたたみ式で出すサイドバー。
// テーブル名を押すと列・型・外部キーが開く。名前を押すとクリップボードにコピーする。

import { useEffect, useMemo, useRef, useState } from 'react';
import { getSchema } from '../api';
import type { SchemaEntry, SchemaInfo, TableInfo } from '../types';

type Props = {
  /** 閉じるボタンを出したいとき */
  onClose?: () => void;
};

export default function SchemaSidebar({ onClose }: Props) {
  const [schema, setSchema] = useState<SchemaInfo | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState('');
  const [openTables, setOpenTables] = useState<Record<string, boolean>>({});
  const [copied, setCopied] = useState<string | null>(null);
  const copyTimer = useRef<number | undefined>(undefined);

  useEffect(() => {
    let alive = true;
    void (async () => {
      const result = await getSchema();
      if (!alive) return;
      setLoading(false);
      if (result.ok) {
        setSchema(result.data);
        setErrorMessage(null);
      } else {
        setErrorMessage(result.error.message);
      }
    })();
    return () => {
      alive = false;
    };
  }, []);

  // コピーの「コピーしました」表示を消すタイマーの後始末
  useEffect(() => {
    return () => {
      if (copyTimer.current !== undefined) window.clearTimeout(copyTimer.current);
    };
  }, []);

  /** 名前をクリップボードにコピーして、少しの間だけ知らせる */
  async function copy(text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(text);
    } catch {
      // ブラウザがコピーを許さない場合（https でない、権限が無い、など）
      setCopied(null);
      setErrorMessage('クリップボードにコピーできませんでした。手で選んでコピーしてください。');
      return;
    }
    if (copyTimer.current !== undefined) window.clearTimeout(copyTimer.current);
    copyTimer.current = window.setTimeout(() => setCopied(null), 1500);
  }

  const filtered = useMemo(() => filterSchema(schema, filter), [schema, filter]);

  return (
    <div className="schema">
      <div className="schema-head">
        <h2 className="schema-title">スキーマ</h2>
        {copied !== null && <span className="schema-copied">✓ コピーしました</span>}
        {onClose !== undefined && (
          <button type="button" className="button small" style={{ marginLeft: 'auto' }} onClick={onClose}>
            閉じる
          </button>
        )}
      </div>

      <input
        type="search"
        className="button"
        style={{ width: '100%', marginBottom: '0.6rem' }}
        placeholder="テーブル名・列名で絞り込む"
        value={filter}
        onChange={(event) => setFilter(event.target.value)}
      />

      {loading && <p className="small faint">読み込んでいます…</p>}

      {errorMessage !== null && (
        <p className="notice small">スキーマの読み込みに失敗しました。{errorMessage}</p>
      )}

      {!loading && errorMessage === null && filtered.length === 0 && (
        <p className="small faint">一致するテーブルがありません。</p>
      )}

      {filtered.map((entry) => (
        <div className="schema-group" key={entry.name}>
          <div className="schema-group-name">{entry.name}</div>
          {entry.tables.map((table) => {
            const key = `${entry.name}.${table.name}`;
            const isOpen = openTables[key] === true;
            return (
              <div className="schema-table" key={key}>
                <button
                  type="button"
                  className="schema-table-button"
                  aria-expanded={isOpen}
                  onClick={() => setOpenTables((prev) => ({ ...prev, [key]: !isOpen }))}
                >
                  <span className="schema-caret">{isOpen ? '▾' : '▸'}</span>
                  <span>{table.name}</span>
                  {table.kind !== 'table' && <span className="schema-col-mark">{kindLabel(table.kind)}</span>}
                  <span className="schema-rowcount">約 {table.rowEstimate.toLocaleString('ja-JP')} 行</span>
                </button>
                {isOpen && (
                  <TableBody
                    table={table}
                    qualifiedName={entry.name === 'public' ? table.name : key}
                    onCopy={copy}
                  />
                )}
              </div>
            );
          })}
        </div>
      ))}
    </div>
  );
}

/** 開いたときに出る中身。列・型・外部キー */
function TableBody({
  table,
  qualifiedName,
  onCopy,
}: {
  table: TableInfo;
  /** SQL にそのまま貼れる名前。public のテーブルはスキーマ名を付けない */
  qualifiedName: string;
  onCopy: (text: string) => void;
}) {
  return (
    <div className="schema-body">
      {table.comment !== null && <p className="schema-comment">{table.comment}</p>}

      <button type="button" className="schema-col" onClick={() => onCopy(qualifiedName)}>
        <span className="schema-col-mark">⧉ {qualifiedName}</span>
        <span className="schema-col-type">テーブル名をコピー</span>
      </button>

      {table.columns.map((column) => (
        <button
          type="button"
          className="schema-col"
          key={column.name}
          title="クリックで列名をコピー"
          onClick={() => onCopy(column.name)}
        >
          <span>{column.name}</span>
          {column.isPrimaryKey && <span className="schema-col-mark">PK</span>}
          {column.notNull && !column.isPrimaryKey && <span className="schema-col-mark">NN</span>}
          <span className="schema-col-type">{column.dataType}</span>
        </button>
      ))}

      {table.foreignKeys.map((fk, index) => (
        <div className="schema-fk" key={index}>
          → {fk.columns.join(', ')} は {fk.refTable}({fk.refColumns.join(', ')}) を参照
        </div>
      ))}
    </div>
  );
}

// ---------------------------------------------------------------- 小道具

/** 絞り込み。テーブル名か列名のどちらかが一致すれば残す */
function filterSchema(schema: SchemaInfo | null, filter: string): SchemaEntry[] {
  if (schema === null) return [];
  const needle = filter.trim().toLowerCase();
  if (needle === '') return schema.schemas;
  return schema.schemas
    .map((entry) => ({
      ...entry,
      tables: entry.tables.filter(
        (table) =>
          table.name.toLowerCase().includes(needle) ||
          table.columns.some((column) => column.name.toLowerCase().includes(needle)),
      ),
    }))
    .filter((entry) => entry.tables.length > 0);
}

/** テーブル以外の種類に付ける短い札 */
function kindLabel(kind: TableInfo['kind']): string {
  if (kind === 'view') return 'ビュー';
  if (kind === 'matview') return 'MV';
  if (kind === 'partitioned') return 'パーティション';
  return '';
}
