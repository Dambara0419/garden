// 進捗を細いバー 1 本で表す小さな部品。
// バーの色だけで伝わらないよう、右側に必ず「3/8」のような数字を添える。
//
// 見た目の骨組み（.progress-bar / .progress-bar-fill）は styles.css のものを使う。

import type { CSSProperties } from 'react';

type Props = {
  /** 済んだ数 */
  value: number;
  /** 全体の数。0 のときは空のバーを出す */
  max: number;
  /** 読み上げ用の説明。例:「第 3 章の節の既読数」 */
  label: string;
  /** バーの左に出す見出し。省略すると出さない */
  title?: string;
  /** バーの幅。省略すると styles.css の既定（9rem） */
  width?: string;
  /** 右に出す文字。省略すると「値/全体」 */
  text?: string;
};

export default function ProgressBar({ value, max, label, title, width, text }: Props) {
  // 進捗率。max が 0 のときや値がはみ出したときも 0〜100 に収める
  const done = Math.max(0, Math.min(value, max));
  const percent = max <= 0 ? 0 : Math.round((done / max) * 100);

  return (
    <span className="small muted" style={rowStyle}>
      {title !== undefined && <span>{title}</span>}
      <span
        className="progress-bar"
        role="progressbar"
        aria-label={label}
        aria-valuenow={percent}
        aria-valuemin={0}
        aria-valuemax={100}
        style={width === undefined ? undefined : { width }}
      >
        <span className="progress-bar-fill" style={{ width: `${percent}%` }} />
      </span>
      <span className="mono">{text ?? `${value}/${max}`}</span>
    </span>
  );
}

// 横並びにする。flex にしておくと中のバー（span）にも高さが効く
const rowStyle: CSSProperties = {
  display: 'inline-flex',
  alignItems: 'center',
  gap: '0.5rem',
};
