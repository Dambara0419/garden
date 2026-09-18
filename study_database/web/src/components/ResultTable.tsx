// SQL の実行結果（文 1 つ分）を表にして見せる。
// 値は api の時点で string | null に揃っているので、ここでは並べるだけでよい。

import type { FieldInfo, StatementResult } from '../types';

type Props = {
  /** RunResult.statements の 1 要素 */
  result: StatementResult;
  /** 表の高さの上限。既定は 24rem。超えたら縦にスクロールする */
  maxHeight?: string;
};

export default function ResultTable({ result, maxHeight }: Props) {
  const fields = result.fields;
  const hasColumns = fields.length > 0;

  return (
    <div className="result">
      <div className="result-head">
        <span className="result-command">{result.command || 'SQL'}</span>
        <span className="result-meta">
          <span>{formatRowCount(result)}</span>
          <span>{formatDuration(result.durationMs)}</span>
          {result.truncated && (
            <span className="tag" title="表示上限を超えたので途中までしか出していない">
              ✂ 途中で切り詰め
            </span>
          )}
        </span>
      </div>

      {hasColumns ? (
        result.rows.length === 0 ? (
          // 0 行でも列の見出しは出す。「何も返らなかった」ことが分かるようにするため
          <>
            <div className="result-scroll" style={{ maxHeight: maxHeight ?? '24rem' }}>
              <table>
                <Head fields={fields} />
              </table>
            </div>
            <div className="result-empty">0 行</div>
          </>
        ) : (
          <div className="result-scroll" style={{ maxHeight: maxHeight ?? '24rem' }}>
            <table>
              <Head fields={fields} />
              <tbody>
                {result.rows.map((row, rowIndex) => (
                  <tr key={rowIndex}>
                    {fields.map((field, colIndex) => (
                      <Cell key={colIndex} value={row[colIndex] ?? null} field={field} />
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )
      ) : (
        // SELECT 以外（INSERT / CREATE TABLE など）は返る列が無い
        <div className="result-empty">
          {result.rowCount === null
            ? 'この文は結果を返しません。'
            : `結果の列はありません（${result.rowCount} 行に影響）。`}
        </div>
      )}

      {result.notices.length > 0 && (
        <div className="result-notices">
          {result.notices.map((notice, index) => (
            <div key={index}>NOTICE: {notice}</div>
          ))}
        </div>
      )}
    </div>
  );
}

/** 列名とその下に型名を出す見出し */
function Head({ fields }: { fields: FieldInfo[] }) {
  return (
    <thead>
      <tr>
        {fields.map((field, index) => (
          <th key={index} className={isNumericType(field.dataType) ? 'num' : undefined}>
            <span className="result-col-name">{field.name}</span>
            <span className="result-col-type">{field.dataType}</span>
          </th>
        ))}
      </tr>
    </thead>
  );
}

/** 値 1 つ分のセル。NULL は空文字と区別できるように文字で出す */
function Cell({ value, field }: { value: string | null; field: FieldInfo }) {
  const className = isNumericType(field.dataType) ? 'num' : undefined;
  if (value === null) {
    return (
      <td className={className}>
        <span className="result-null">NULL</span>
      </td>
    );
  }
  return <td className={className}>{value}</td>;
}

// ---------------------------------------------------------------- 表示の整形

/** 右寄せにする列かどうかを PostgreSQL の型名から判断する */
function isNumericType(dataType: string): boolean {
  const name = dataType.toLowerCase();
  return (
    name.startsWith('numeric') ||
    name.startsWith('decimal') ||
    name.startsWith('int') ||
    name.startsWith('float') ||
    name === 'smallint' ||
    name === 'integer' ||
    name === 'bigint' ||
    name === 'real' ||
    name === 'double precision' ||
    name === 'money' ||
    name === 'oid'
  );
}

/** 「12 行」「3 行に影響」のような表示を作る */
function formatRowCount(result: StatementResult): string {
  if (result.fields.length > 0) {
    return `${result.rows.length} 行`;
  }
  if (result.rowCount === null) {
    return '—';
  }
  return `${result.rowCount} 行に影響`;
}

/** 所要時間。1 ミリ秒未満でも「0 ms」にならないようにする */
function formatDuration(ms: number): string {
  if (ms < 10) return `${ms.toFixed(1)} ms`;
  if (ms < 1000) return `${Math.round(ms)} ms`;
  return `${(ms / 1000).toFixed(2)} s`;
}
