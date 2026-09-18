// EXPLAIN の結果（FORMAT JSON）をツリーにして見せる部品。第 11 章「実行計画を読む」の中心。
//
// 学習者に気づいてほしいことは 3 つある。
//   1. どのノードがどんな順番で動くのか（ツリーの形）
//   2. 見積り行数と実測行数がどれだけずれているか（ずれている所でプランナは判断を誤っている）
//   3. 時間がどのノードに吸われているか（横棒の長さ）

import { useMemo, useState } from 'react';

type Props = {
  /** ExplainResult.plan。EXPLAIN (FORMAT JSON) が返した中身をそのまま渡す */
  plan: unknown;
  /** 同じ計画の FORMAT TEXT 版。貼り付けたいときのために畳んで置く */
  text?: string;
};

/** 見積りと実測がこの倍率以上ずれていたら印を付ける */
const MISESTIMATE_RATIO = 10;

// ---------------------------------------------------------------- 画面に出す形

/** 画面に出すために整えたノード 1 つ分 */
type PlanNode = {
  /** 見出しに出す名前。Aggregate は Strategy も添える */
  title: string;
  /** 日本語の説明を引くためのキー */
  noteKey: string;
  /** 対象のテーブルなど。無ければ null */
  target: string | null;
  planRows: number | null;
  /** 1 ループあたりの実測行数。ループが複数ならこれは平均 */
  actualRows: number | null;
  loops: number | null;
  /** このノード以下にかかった合計時間 (ms)。ループ回数も掛けたもの */
  totalMs: number | null;
  /** そのうちこのノード自身が使った時間 (ms)。子の分を引いたもの */
  selfMs: number | null;
  totalCost: number | null;
  details: { label: string; value: string }[];
  children: PlanNode[];
};

type ParsedPlan = {
  root: PlanNode;
  planningTimeMs: number | null;
  executionTimeMs: number | null;
  /** ANALYZE 付きで取ったか（実測値があるか） */
  analyzed: boolean;
};

// ---------------------------------------------------------------- 本体

export default function ExplainTree({ plan, text }: Props) {
  const parsed = useMemo(() => parseExplain(plan), [plan]);
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});

  if (parsed === null) {
    return (
      <p className="notice small">
        実行計画を読み取れませんでした。EXPLAIN が想定した形の JSON を返していません。
      </p>
    );
  }

  const all = flatten(parsed.root, 'n');
  const misestimatedCount = all.filter((item) => misestimateRatio(item.node) !== null).length;
  // 横棒の基準。計画全体にかかった時間を 100% とする
  const baseMs = parsed.root.totalMs === null || parsed.root.totalMs <= 0 ? null : parsed.root.totalMs;

  /** すべてのノードを畳む / 開く */
  function setAllCollapsed(value: boolean) {
    const next: Record<string, boolean> = {};
    for (const item of all) {
      if (item.node.children.length > 0) next[item.path] = value;
    }
    setCollapsed(next);
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
      <div
        className="small muted"
        style={{ display: 'flex', flexWrap: 'wrap', gap: '0.75rem', alignItems: 'center' }}
      >
        <span>ノード {all.length} 個</span>
        {parsed.planningTimeMs !== null && <span>計画に {formatMs(parsed.planningTimeMs)}</span>}
        {parsed.executionTimeMs !== null && <span>実行に {formatMs(parsed.executionTimeMs)}</span>}
        {!parsed.analyzed && <span>見積りだけ（ANALYZE を付けると実測が出ます）</span>}
        <span style={{ marginLeft: 'auto', display: 'flex', gap: '0.4rem' }}>
          <button type="button" className="button small" onClick={() => setAllCollapsed(false)}>
            すべて開く
          </button>
          <button type="button" className="button small" onClick={() => setAllCollapsed(true)}>
            すべて畳む
          </button>
        </span>
      </div>

      {parsed.analyzed && misestimatedCount > 0 && (
        <p className="notice small">
          ⚠ 見積りと実測が {MISESTIMATE_RATIO} 倍以上ずれているノードが {misestimatedCount} 個あります。
          プランナはこの見積りをもとに「どう読むか」「どう結合するか」を選びます。
          見積りが外れているなら、その選択自体が間違っている可能性があります。
        </p>
      )}

      <div>
        <NodeView
          node={parsed.root}
          path="n"
          baseMs={baseMs}
          collapsed={collapsed}
          onToggle={(path) => setCollapsed((prev) => ({ ...prev, [path]: prev[path] !== true }))}
        />
      </div>

      {text !== undefined && text !== '' && (
        <details>
          <summary className="small muted" style={{ cursor: 'pointer' }}>
            文字の実行計画（EXPLAIN の出力そのまま。貼り付けたいときに）
          </summary>
          <pre
            className="mono small"
            style={{
              overflowX: 'auto',
              background: 'var(--bg-code)',
              border: '1px solid var(--border)',
              borderRadius: 'var(--radius)',
              padding: '0.7rem 0.9rem',
              marginTop: '0.5rem',
            }}
          >
            {text}
          </pre>
        </details>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- ノード 1 つ

function NodeView({
  node,
  path,
  baseMs,
  collapsed,
  onToggle,
}: {
  node: PlanNode;
  /** ツリーの中の位置。折りたたみ状態の鍵に使う */
  path: string;
  /** 横棒の 100% にあたる時間 (ms)。実測が無いときは null */
  baseMs: number | null;
  collapsed: Record<string, boolean>;
  onToggle: (path: string) => void;
}) {
  const isOpen = collapsed[path] !== true;
  const hasChildren = node.children.length > 0;
  const ratio = misestimateRatio(node);
  const note = NODE_NOTES[node.noteKey];
  const percent =
    baseMs === null || node.selfMs === null ? null : Math.min(100, (node.selfMs / baseMs) * 100);

  return (
    <div style={{ marginBottom: '0.4rem' }}>
      <div
        className="panel"
        style={{
          padding: '0.55rem 0.7rem',
          // ずれの大きいノードは左の線を太く濃くして、色以外でも目立たせる
          borderLeft: ratio === null ? '3px solid var(--border)' : '3px solid var(--warn)',
        }}
      >
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'baseline', gap: '0.5rem' }}>
          {hasChildren ? (
            <button
              type="button"
              className="button small"
              aria-expanded={isOpen}
              style={{ padding: '0 0.4rem', lineHeight: 1.4 }}
              onClick={() => onToggle(path)}
            >
              {isOpen ? '▾' : '▸'} {isOpen ? '畳む' : `開く（子 ${node.children.length}）`}
            </button>
          ) : (
            <span className="faint" style={{ width: '1rem', display: 'inline-block' }}>
              ・
            </span>
          )}

          <strong>{node.title}</strong>
          {node.target !== null && <span className="mono small muted">{node.target}</span>}

          {ratio !== null && (
            <span className="tag ng" title="見積りと実測が大きくずれている">
              ⚠ 見積りが {formatRatio(ratio)} 倍ずれ
            </span>
          )}
        </div>

        {note !== undefined && (
          <p className="small muted" style={{ margin: '0.3rem 0 0' }}>
            {note}
          </p>
        )}

        {/* 行数。見積りと実測を必ず並べて出す */}
        <div
          className="small"
          style={{ display: 'flex', flexWrap: 'wrap', gap: '0.9rem', marginTop: '0.35rem' }}
        >
          <span>
            <span className="faint">見積り </span>
            {node.planRows === null ? '—' : `${formatNumber(node.planRows)} 行`}
          </span>
          <span>
            <span className="faint">実測 </span>
            {node.actualRows === null ? '—' : `${formatNumber(node.actualRows)} 行`}
          </span>
          {node.loops !== null && node.loops > 1 && (
            <span title="このノードは何度も呼ばれている。実測行数は 1 回あたりの平均">
              <span className="faint">ループ </span>
              {formatNumber(node.loops)} 回
              {node.actualRows !== null && ` （合計 ${formatNumber(node.actualRows * node.loops)} 行）`}
            </span>
          )}
          <span>
            <span className="faint">このノードの時間 </span>
            {node.selfMs === null ? '—' : formatMs(node.selfMs)}
          </span>
          {node.totalMs !== null && hasChildren && (
            <span>
              <span className="faint">子を含めて </span>
              {formatMs(node.totalMs)}
            </span>
          )}
          {node.totalCost !== null && (
            <span className="faint" title="プランナが見積もったコスト（単位は無い相対値）">
              コスト {formatNumber(node.totalCost)}
            </span>
          )}
        </div>

        {/* 時間の横棒。どこに時間がかかっているかを一目で見せる */}
        {percent !== null && (
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginTop: '0.35rem' }}>
            <span
              aria-hidden="true"
              style={{
                display: 'inline-block',
                width: '10rem',
                maxWidth: '40%',
                height: '0.55rem',
                background: 'var(--bg-subtle)',
                border: '1px solid var(--border)',
                borderRadius: '999px',
                overflow: 'hidden',
              }}
            >
              <span
                style={{
                  display: 'block',
                  width: `${Math.max(percent, percent > 0 ? 2 : 0)}%`,
                  height: '100%',
                  background: percent >= 30 ? 'var(--warn)' : 'var(--accent)',
                }}
              />
            </span>
            <span className="small faint">全体の {percent.toFixed(1)} %</span>
          </div>
        )}

        {node.details.length > 0 && (
          <dl
            className="small"
            style={{
              display: 'grid',
              gridTemplateColumns: 'auto minmax(0, 1fr)',
              gap: '0.1rem 0.6rem',
              margin: '0.4rem 0 0',
            }}
          >
            {node.details.map((detail) => (
              <div key={detail.label} style={{ display: 'contents' }}>
                <dt className="faint">{detail.label}</dt>
                <dd className="mono" style={{ margin: 0, overflowWrap: 'anywhere' }}>
                  {detail.value}
                </dd>
              </div>
            ))}
          </dl>
        )}
      </div>

      {hasChildren && isOpen && (
        <div
          style={{
            marginLeft: '1rem',
            paddingLeft: '0.75rem',
            marginTop: '0.4rem',
            borderLeft: '1px solid var(--border-strong)',
          }}
        >
          {node.children.map((child, index) => (
            <NodeView
              key={index}
              node={child}
              path={`${path}.${index}`}
              baseMs={baseMs}
              collapsed={collapsed}
              onToggle={onToggle}
            />
          ))}
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- JSON を読む

/** EXPLAIN (FORMAT JSON) の中身を画面用の形に直す。読めなければ null */
function parseExplain(plan: unknown): ParsedPlan | null {
  // 返りは [{ "Plan": {...}, "Planning Time": 0.1, "Execution Time": 2.0 }] の形
  const first = Array.isArray(plan) ? plan[0] : plan;
  const wrapper = asRecord(first);
  if (wrapper === null) return null;
  const rootRecord = asRecord(wrapper['Plan']);
  if (rootRecord === null) return null;

  const root = buildNode(rootRecord);
  return {
    root,
    planningTimeMs: numberOf(wrapper, 'Planning Time'),
    executionTimeMs: numberOf(wrapper, 'Execution Time'),
    analyzed: root.actualRows !== null,
  };
}

/** ノード 1 つ分を組み立てる。子は再帰的に作る */
function buildNode(record: Record<string, unknown>): PlanNode {
  const nodeType = stringOf(record, 'Node Type') ?? '不明なノード';
  const strategy = stringOf(record, 'Strategy');
  const joinType = stringOf(record, 'Join Type');

  const childRecords = Array.isArray(record['Plans'])
    ? record['Plans'].map(asRecord).filter((item): item is Record<string, unknown> => item !== null)
    : [];
  const children = childRecords.map(buildNode);

  const loops = numberOf(record, 'Actual Loops');
  const actualTotalTime = numberOf(record, 'Actual Total Time');
  // Actual Total Time は 1 ループあたりの累計なので、ループ回数を掛けて実際の合計にする
  const totalMs = actualTotalTime === null ? null : actualTotalTime * (loops ?? 1);
  const childrenMs = children.reduce((sum, child) => sum + (child.totalMs ?? 0), 0);
  // 自分の時間 = 子を含めた時間 - 子の時間。誤差で負になることがあるので 0 で止める
  const selfMs = totalMs === null ? null : Math.max(0, totalMs - childrenMs);

  return {
    title: buildTitle(nodeType, strategy, joinType),
    noteKey: buildNoteKey(nodeType, strategy),
    target: buildTarget(record),
    planRows: numberOf(record, 'Plan Rows'),
    actualRows: numberOf(record, 'Actual Rows'),
    loops,
    totalMs,
    selfMs,
    totalCost: numberOf(record, 'Total Cost'),
    details: buildDetails(record),
    children,
  };
}

/** 見出しに出す名前。Aggregate の Hashed / Sorted や結合の種類も添える */
function buildTitle(nodeType: string, strategy: string | null, joinType: string | null): string {
  const extras: string[] = [];
  if (strategy !== null && strategy !== 'Plain') extras.push(strategy);
  if (joinType !== null && joinType !== 'Inner') extras.push(`${joinType} Join`);
  return extras.length === 0 ? nodeType : `${nodeType}（${extras.join(' / ')}）`;
}

/**
 * 説明を引くためのキー。
 * FORMAT JSON では集約が Node Type: "Aggregate" + Strategy になっていて、
 * 文字の EXPLAIN で見慣れた HashAggregate / GroupAggregate という名前が出てこない。
 * 学習者が両方を結び付けられるよう、ここで名前を戻す。
 */
function buildNoteKey(nodeType: string, strategy: string | null): string {
  if (nodeType === 'Aggregate') {
    if (strategy === 'Hashed') return 'HashAggregate';
    if (strategy === 'Sorted') return 'GroupAggregate';
  }
  return nodeType;
}

/** 対象のテーブル・索引・CTE 名など。「何を読んでいるか」を 1 行で出す */
function buildTarget(record: Record<string, unknown>): string | null {
  const relation = stringOf(record, 'Relation Name');
  const alias = stringOf(record, 'Alias');
  if (relation !== null) {
    const schema = stringOf(record, 'Schema');
    const name = schema === null || schema === 'public' ? relation : `${schema}.${relation}`;
    return alias !== null && alias !== relation ? `${name} （別名 ${alias}）` : name;
  }
  return (
    stringOf(record, 'CTE Name') ??
    stringOf(record, 'Function Name') ??
    stringOf(record, 'Subplan Name') ??
    alias
  );
}

/** ノードに添える詳細。条件や並べ替えの方法など、読むときに効くものだけを拾う */
function buildDetails(record: Record<string, unknown>): { label: string; value: string }[] {
  const details: { label: string; value: string }[] = [];
  for (const entry of DETAIL_KEYS) {
    const raw = record[entry.key];
    if (raw === undefined || raw === null) continue;
    // 0 件・0 回は出しても情報にならないので飛ばす
    if (typeof raw === 'number' && raw === 0) continue;
    const value = Array.isArray(raw)
      ? raw.map((item) => String(item)).join(', ')
      : typeof raw === 'number'
        ? formatNumber(raw)
        : String(raw);
    if (value === '') continue;
    details.push({ label: entry.label, value });
  }
  return details;
}

/** ノードに添えて出す項目。ここに無いキーは出さない */
const DETAIL_KEYS: { key: string; label: string }[] = [
  { key: 'Index Name', label: '使った索引' },
  { key: 'Scan Direction', label: '索引をたどる向き' },
  { key: 'Index Cond', label: '索引で絞る条件' },
  { key: 'Recheck Cond', label: '読んだ後に確かめる条件' },
  { key: 'Filter', label: '読んだ後に捨てる条件' },
  { key: 'Rows Removed by Filter', label: 'その条件で捨てた行数' },
  { key: 'Join Filter', label: '結合してから絞る条件' },
  { key: 'Rows Removed by Join Filter', label: 'その条件で捨てた行数' },
  { key: 'Hash Cond', label: 'ハッシュ結合の条件' },
  { key: 'Merge Cond', label: 'マージ結合の条件' },
  { key: 'Sort Key', label: '並べ替えのキー' },
  { key: 'Sort Method', label: '並べ替えの方法' },
  { key: 'Sort Space Used', label: '並べ替えに使った領域 (kB)' },
  { key: 'Group Key', label: 'グループ化のキー' },
  { key: 'Heap Fetches', label: '索引だけで足りず表を見に行った回数' },
  { key: 'Workers Launched', label: '実際に動いた並列ワーカー数' },
  { key: 'Shared Read Blocks', label: 'ディスクから読んだブロック数' },
  { key: 'Temp Read Blocks', label: '一時ファイルから読んだブロック数' },
];

// ---------------------------------------------------------------- ノード種別の説明

/**
 * ノード種別の短い日本語説明。
 * ここに無い種別は説明なしで名前だけ出す（PostgreSQL のノードは種類が多いので全部は網羅しない）。
 */
const NODE_NOTES: Record<string, string> = {
  'Seq Scan': '表を頭から最後まで全部読む。絞り込みが効かないとき、または表が小さいときに選ばれる。',
  'Index Scan': '索引をたどって、必要な行だけを表から読む。取り出す行が少ないときに効く。',
  'Index Only Scan': '索引の中だけで答えが揃うので表を読まない。いちばん安く済む読み方。',
  'Bitmap Index Scan': '索引を読んで「どのページに用があるか」の地図（ビットマップ）を作る。',
  'Bitmap Heap Scan': 'その地図をもとに、表をページの順にまとめて読む。行があちこちに散っているときに効く。',
  'Nested Loop': '外側の 1 行ごとに内側を引き直す結合。外側が少ないときに速い。',
  'Hash Join': '片方からハッシュ表を作り、もう片方を 1 回流して突き合わせる結合。大きい表どうしで強い。',
  'Merge Join': '両側を同じ順に並べてから、前から順に突き合わせる結合。すでに並んでいるときに強い。',
  Hash: 'Hash Join のために、片方の行をメモリ上のハッシュ表に積む。',
  Sort: '行を並べ替える。work_mem に収まらないとディスクを使う（並べ替えの方法を見る）。',
  Aggregate: 'count や sum などの集約をする。',
  HashAggregate: 'グループのキーをハッシュ表に入れて集約する。並べ替えが要らない。',
  GroupAggregate: '並んだ行を上から見て、キーの変わり目で区切って集約する。先に Sort が要る。',
  Limit: '必要な行数が取れた時点で、下のノードを途中で止める。',
  Materialize: '途中の結果をいったん貯めて、何度も読み直せるようにする。',
  Memoize: '内側の結果をキーごとに覚えておき、同じキーが来たら再利用する。',
  Gather: '並列ワーカーが出した行を集めて 1 本の流れにする。',
  'Gather Merge': '並列ワーカーが出した「並んだ行」を、順序を保ったまま 1 本にまとめる。',
  Append: '複数の子の結果を順につなげる（UNION ALL やパーティション）。',
  'Merge Append': '複数の子の「並んだ行」を、順序を保ったままつなげる。',
  Unique: '並んだ行から、隣り合う重複を取り除く。',
  WindowAgg: 'ウィンドウ関数（OVER の付いた関数）を計算する。',
  'CTE Scan': 'WITH で作った結果を読む。',
  'Subquery Scan': '副問い合わせの結果を読む。',
  'Function Scan': '関数が返す行を読む（generate_series など）。',
  'Values Scan': 'VALUES に書いた行をそのまま読む。',
  Result: '表を読まずに値を返す（定数だけの SELECT など）。',
  ModifyTable: 'INSERT / UPDATE / DELETE で実際に表を書き換える。',
  SetOp: 'INTERSECT や EXCEPT を計算する。',
  'Incremental Sort': '途中まで並んでいる行を、残りのキーだけ小分けに並べ替える。',
};

// ---------------------------------------------------------------- 小道具

/** ツリーを平らな配列にする。数を数えたり、まとめて畳んだりするのに使う */
function flatten(node: PlanNode, path: string): { node: PlanNode; path: string }[] {
  const items: { node: PlanNode; path: string }[] = [{ node, path }];
  node.children.forEach((child, index) => {
    items.push(...flatten(child, `${path}.${index}`));
  });
  return items;
}

/**
 * 見積りと実測が何倍ずれているかを返す。
 * 閾値未満、または実測が無い（ANALYZE 無し）ときは null。
 * 0 行は割り算できないので 1 とみなす。
 */
function misestimateRatio(node: PlanNode): number | null {
  if (node.planRows === null || node.actualRows === null) return null;
  const estimated = Math.max(node.planRows, 1);
  const actual = Math.max(node.actualRows, 1);
  const ratio = actual >= estimated ? actual / estimated : estimated / actual;
  return ratio >= MISESTIMATE_RATIO ? ratio : null;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

function numberOf(record: Record<string, unknown>, key: string): number | null {
  const value = record[key];
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function stringOf(record: Record<string, unknown>, key: string): string | null {
  const value = record[key];
  return typeof value === 'string' && value !== '' ? value : null;
}

/** 行数やコスト。小数は 1 桁までにして読みやすくする */
function formatNumber(value: number): string {
  if (Number.isInteger(value)) return value.toLocaleString('ja-JP');
  return value.toLocaleString('ja-JP', { maximumFractionDigits: 1 });
}

/** 時間。1 ミリ秒未満でも「0 ms」にならないようにする */
function formatMs(ms: number): string {
  if (ms < 10) return `${ms.toFixed(2)} ms`;
  if (ms < 1000) return `${Math.round(ms)} ms`;
  return `${(ms / 1000).toFixed(2)} s`;
}

/** 「12 倍」「1,200 倍」のように出す */
function formatRatio(ratio: number): string {
  if (ratio >= 100) return Math.round(ratio).toLocaleString('ja-JP');
  return ratio.toFixed(1);
}
