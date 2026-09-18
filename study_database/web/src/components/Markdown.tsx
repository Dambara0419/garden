// 教材の Markdown を描画する。
// 使い方:  <Markdown>{lesson.intro}</Markdown>
//
// ふつうの Markdown に加えて次のことをする。
//   - GFM（表、取り消し線、チェックリスト）
//   - ```sql のコードブロックに薄い背景を付ける
//   - ```mermaid のコードブロックを図にする（mermaid は重いので動的 import）
//   - 外部リンクは新しいタブで開き、外部である印を付ける

import { useEffect, useState } from 'react';
import ReactMarkdown, { type Components } from 'react-markdown';
import remarkGfm from 'remark-gfm';

type Props = {
  /** 描画する Markdown 本文 */
  children: string;
  /** 外側の div に足すクラス名 */
  className?: string;
};

export default function Markdown({ children, className }: Props) {
  return (
    <div className={className === undefined ? 'md' : `md ${className}`}>
      <ReactMarkdown remarkPlugins={[remarkGfm]} components={components}>
        {children}
      </ReactMarkdown>
    </div>
  );
}

// ---------------------------------------------------------------- 差し替える要素

const components: Components = {
  // fenced code block は <pre><code> の入れ子で来る。
  // pre は素通しにして、中身の組み立ては code 側に任せる。
  pre({ children }) {
    return <>{children}</>;
  },

  code({ className, children }) {
    const raw = String(children ?? '');
    const matched = /language-([\w-]+)/.exec(className ?? '');
    const lang = matched?.[1] ?? '';

    // 文中のコードとコードブロックの見分け方。
    // コードブロックは言語名が class に付くか、中身の末尾に改行が付いて渡ってくる。
    // 文中のコードに改行は入らないので、これで区別できる。
    const isBlock = lang !== '' || raw.includes('\n');
    const text = raw.replace(/\n$/, '');
    if (!isBlock) {
      return <code className="md-code-inline">{text}</code>;
    }
    if (lang === 'mermaid') {
      return <MermaidBlock code={text} />;
    }
    return <CodeBlock lang={lang} text={text} />;
  },

  // 表は横にはみ出すことがあるので、囲いを付けて横スクロールさせる
  table({ children }) {
    return (
      <div className="md-table-wrap">
        <table>{children}</table>
      </div>
    );
  },

  a({ href, children }) {
    const url = href ?? '';
    if (!isExternalLink(url)) {
      return <a href={url}>{children}</a>;
    }
    return (
      <a href={url} target="_blank" rel="noopener noreferrer" title="外部サイトを新しいタブで開く">
        {children}
        <span className="md-external-mark">↗</span>
      </a>
    );
  },
};

// ---------------------------------------------------------------- コードブロック

/** 等幅のコードブロック。言語が sql のときだけ薄く背景を付ける */
function CodeBlock({ lang, text }: { lang: string; text: string }) {
  return (
    <div className={lang === 'sql' ? 'md-codeblock is-sql' : 'md-codeblock'}>
      {lang !== '' && <span className="md-codeblock-lang">{lang}</span>}
      <pre>
        <code>{text}</code>
      </pre>
    </div>
  );
}

// ---------------------------------------------------------------- mermaid の図

/**
 * mermaid の記述を図にする。
 * mermaid 本体は数百 KB あるので、図が出てくるページでだけ読み込む。
 * 読み込みにも描画にも失敗しうるので、失敗したらコードのまま出して画面は壊さない。
 */
function MermaidBlock({ code }: { code: string }) {
  const [svg, setSvg] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const dark = useDarkMode();

  useEffect(() => {
    let alive = true;
    setSvg(null);
    setFailed(false);

    import('mermaid')
      .then(async (module) => {
        const mermaid = module.default;
        mermaid.initialize({
          startOnLoad: false,
          theme: dark ? 'dark' : 'neutral',
          securityLevel: 'strict',
        });
        // 同じ id が重なると描画が壊れるので、その都度ばらばらの id を作る
        const id = `mermaid-${Math.random().toString(36).slice(2)}`;
        const rendered = await mermaid.render(id, code);
        if (alive) setSvg(rendered.svg);
      })
      .catch(() => {
        if (alive) setFailed(true);
      });

    return () => {
      alive = false;
    };
  }, [code, dark]);

  if (failed) {
    return <CodeBlock lang="mermaid" text={code} />;
  }
  if (svg === null) {
    return <div className="md-mermaid faint small">図を描画しています…</div>;
  }
  return <div className="md-mermaid" dangerouslySetInnerHTML={{ __html: svg }} />;
}

// ---------------------------------------------------------------- 小道具

/** このアプリの外に出るリンクかどうか */
function isExternalLink(href: string): boolean {
  if (!/^https?:\/\//i.test(href)) return false;
  return !href.startsWith(window.location.origin);
}

/** OS の配色設定が暗いかどうか。mermaid の配色を合わせるのに使う */
function useDarkMode(): boolean {
  const [dark, setDark] = useState(() => window.matchMedia('(prefers-color-scheme: dark)').matches);
  useEffect(() => {
    const query = window.matchMedia('(prefers-color-scheme: dark)');
    const handle = (event: MediaQueryListEvent) => setDark(event.matches);
    query.addEventListener('change', handle);
    return () => query.removeEventListener('change', handle);
  }, []);
  return dark;
}
