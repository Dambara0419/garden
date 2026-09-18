// 採点で不合格だったときに、期待した結果と実際の結果の違いを 1 つの表で見せる部品。
//
// 色が見えなくても分かるように、行の先頭には必ず記号を付ける。
//   =  期待どおりだった行
//   -  期待にあるのに出てこなかった行（足りない行）
//   +  期待に無いのに出てきた行（余分な行）

import type { CellValue, FieldInfo, ResultDiff as ResultDiffType } from '../types';

type Props = {
  /** GradeResult.diff */
  diff: ResultDiffType;
  /** GradeResult.expected。あると「期待どおりだった行」も出せる */
  expected?: {
    fields: FieldInfo[];
    rows: CellValue[][];
    rowCount: number;
    truncated: boolean;
  };
  /** 学習者の結果の列。列数が違うときに、何列だったかを伝えるのに使う */
  actualFields?: FieldInfo[];
};

/** 表に出す行数の上限。これを超えた分は件数だけ伝える */
const MAX_ROWS = 20;

/** 表の 1 行。印の種類で色と記号を変える */
type DiffRow = {
  mark: '=' | '-' | '+';
  cells: CellValue[];
};

export default function ResultDiff({ diff, expected, actualFields }: Props) {
  // 列数が違うなら、行を突き合わせても意味が無い。まずそれだけを大きく伝える
  if (diff.columnCountMismatch) {
    return (
      <ColumnCountMismatch
        expectedFields={expected?.fields}
        actualFields={actualFields}
      />
    );
  }

  // 並び順だけの違いなら、行を並べても同じものが 2 回出るだけなので出さない
  if (diff.orderOnly) {
    return (
      <div className="panel" style={{ padding: '0.8rem 1rem' }}>
        <p style={{ margin: 0, fontWeight: 600 }}>行の中身は合っていますが、並び順が違います。</p>
        <p className="small muted" style={{ margin: '0.4rem 0 0' }}>
          この問題は行の順序も採点の対象です。ORDER BY を付けるか、並べ替えのキーと向き（ASC / DESC）を見直してください。
          同じ値が並ぶときは、順序が一意に決まるよう 2 つ目のキーを足すと安定します。
        </p>
      </div>
    );
  }

  const rows = buildRows(diff, expected);
  const shown = rows.slice(0, MAX_ROWS);
  const hiddenCount = rows.length - shown.length;
  const columnCount = countColumns(rows, expected);

  if (rows.length === 0) {
    return (
      <p className="small muted">
        行の違いは見つかりませんでした。列の順番や値の形（前後の空白、大文字小文字）を確かめてください。
      </p>
    );
  }

  return (
    <div>
      <Legend diff={diff} />

      <div className="result" style={{ marginTop: '0.5rem' }}>
        <div className="result-scroll" style={{ maxHeight: '28rem' }}>
          <table>
            <thead>
              <tr>
                <th style={{ width: '6.5rem' }}>印</th>
                {headerLabels(expected?.fields, columnCount).map((label, index) => (
                  <th key={index}>
                    <span className="result-col-name">{label}</span>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {shown.map((row, rowIndex) => (
                <tr key={rowIndex}>
                  <td style={{ whiteSpace: 'nowrap', ...markStyle(row.mark) }}>
                    <span className="mono" style={{ fontWeight: 700 }}>
                      {row.mark}
                    </span>{' '}
                    <span className="small">{MARK_LABELS[row.mark]}</span>
                  </td>
                  {Array.from({ length: columnCount }, (_, colIndex) => (
                    <td key={colIndex} style={markStyle(row.mark)}>
                      {row.cells[colIndex] === undefined || row.cells[colIndex] === null ? (
                        <span className="result-null">NULL</span>
                      ) : (
                        row.cells[colIndex]
                      )}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {hiddenCount > 0 && (
        <p className="small muted" style={{ marginTop: '0.4rem' }}>
          ほかに {hiddenCount} 行あります（最初の {MAX_ROWS} 行だけ出しています）。
        </p>
      )}
      {(diff.missing.length >= MAX_ROWS || diff.unexpected.length >= MAX_ROWS) && (
        <p className="small muted" style={{ marginTop: '0.4rem' }}>
          違う行は api から最大 {MAX_ROWS} 行までしか返りません。実際にはこれより多い可能性があります。
        </p>
      )}
      {expected?.fields !== undefined && (
        <p className="small faint" style={{ marginTop: '0.4rem' }}>
          列の見出しは模範解答のものです。採点では列名は見ないので、別名の付け方は自由です。
        </p>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- 部分

/** 印の意味と、それぞれ何行あるかの説明 */
function Legend({ diff }: { diff: ResultDiffType }) {
  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem', alignItems: 'center' }}>
      {diff.missing.length > 0 && (
        <span className="tag ng">− 足りない行 {diff.missing.length}</span>
      )}
      {diff.unexpected.length > 0 && (
        <span className="tag ng">＋ 余分な行 {diff.unexpected.length}</span>
      )}
      <span className="small muted">
        −（マイナス）は期待にあるのに出なかった行、＋（プラス）は期待に無いのに出た行です。
      </span>
    </div>
  );
}

/** 列数が違うときの表示。行の比較より先に、これだけを大きく伝える */
function ColumnCountMismatch({
  expectedFields,
  actualFields,
}: {
  expectedFields?: FieldInfo[];
  actualFields?: FieldInfo[];
}) {
  return (
    <div className="panel" style={{ padding: '0.9rem 1rem', borderLeft: '3px solid var(--ng)' }}>
      <p style={{ margin: 0, fontSize: '1.05rem', fontWeight: 700 }}>
        ✕ 列の数が違います
        {expectedFields !== undefined && actualFields !== undefined && (
          <>
            （期待 {expectedFields.length} 列 / あなたの結果 {actualFields.length} 列）
          </>
        )}
      </p>
      <p className="small muted" style={{ margin: '0.4rem 0 0' }}>
        列の数が違うので、行の中身は比べていません。まず SELECT に並べる列を合わせてください。
      </p>

      {(expectedFields !== undefined || actualFields !== undefined) && (
        <div
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            gap: '1.5rem',
            marginTop: '0.7rem',
          }}
        >
          <ColumnList title="期待している列" fields={expectedFields} />
          <ColumnList title="あなたの結果の列" fields={actualFields} />
        </div>
      )}
    </div>
  );
}

/** 列の一覧を縦に並べる */
function ColumnList({ title, fields }: { title: string; fields?: FieldInfo[] }) {
  if (fields === undefined) return null;
  return (
    <div>
      <div className="small faint">{title}</div>
      <ol className="small mono" style={{ margin: '0.2rem 0 0', paddingLeft: '1.4rem' }}>
        {fields.map((field, index) => (
          <li key={index}>
            {field.name} <span className="faint">{field.dataType}</span>
          </li>
        ))}
      </ol>
      {fields.length === 0 && <p className="small faint">（列がありません）</p>}
    </div>
  );
}

// ---------------------------------------------------------------- 表を組み立てる

/**
 * 1 つの表にまとめる。
 * 違いに先に目が行くよう、足りない行 → 余分な行 → 期待どおりの行 の順に並べる。
 * （行数の上限で切られたときに、違う行が落ちてしまわないようにするため）
 */
function buildRows(diff: ResultDiffType, expected: Props['expected']): DiffRow[] {
  const rows: DiffRow[] = [];
  for (const cells of diff.missing) rows.push({ mark: '-', cells });
  for (const cells of diff.unexpected) rows.push({ mark: '+', cells });
  for (const cells of matchedRows(diff, expected)) rows.push({ mark: '=', cells });
  return rows;
}

/**
 * 期待どおりだった行＝模範解答の結果から「足りない行」を取り除いたもの。
 * 同じ内容の行が複数あることがあるので、1 行ずつ数えて消す。
 */
function matchedRows(diff: ResultDiffType, expected: Props['expected']): CellValue[][] {
  if (expected === undefined) return [];
  const remaining = new Map<string, number>();
  for (const row of diff.missing) {
    const key = rowKey(row);
    remaining.set(key, (remaining.get(key) ?? 0) + 1);
  }
  const matched: CellValue[][] = [];
  for (const row of expected.rows) {
    const key = rowKey(row);
    const count = remaining.get(key) ?? 0;
    if (count > 0) {
      remaining.set(key, count - 1);
      continue;
    }
    matched.push(row);
  }
  return matched;
}

/**
 * 行を照合するための鍵。
 * 採点側と同じ加減で正規化する（前後の空白を落とし、数値は表記ゆれを吸収する）。
 */
function rowKey(row: CellValue[]): string {
  return JSON.stringify(row.map(normalizeCell));
}

/** セル 1 つ分の正規化。null は文字列と区別が付く形にする */
function normalizeCell(value: CellValue): string | null {
  if (value === null) return null;
  const trimmed = value.trim();
  if (trimmed === '') return '';
  const asNumber = Number(trimmed);
  // "12.00" と "12" を同じとみなす。数値に見えないものはそのまま
  return Number.isFinite(asNumber) ? String(asNumber) : trimmed;
}

/** 表の列数。模範解答の列数を優先し、無ければ実際に出てきた行から決める */
function countColumns(rows: DiffRow[], expected: Props['expected']): number {
  if (expected !== undefined && expected.fields.length > 0) return expected.fields.length;
  let max = 0;
  for (const row of rows) max = Math.max(max, row.cells.length);
  return max;
}

/** 見出しの文字列。模範解答の列名が無ければ「1 列目」のように振る */
function headerLabels(fields: FieldInfo[] | undefined, columnCount: number): string[] {
  return Array.from({ length: columnCount }, (_, index) => fields?.[index]?.name ?? `${index + 1} 列目`);
}

const MARK_LABELS: Record<DiffRow['mark'], string> = {
  '=': '期待どおり',
  '-': '足りない',
  '+': '余分',
};

/** 印ごとの背景色。色が分からなくても記号と文字で区別できるようにしてある */
function markStyle(mark: DiffRow['mark']): { background?: string } {
  if (mark === '-') return { background: 'var(--ng-weak)' };
  if (mark === '+') return { background: 'var(--warn-weak)' };
  return {};
}
