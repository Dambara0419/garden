# 続きからやること

## いまどこまでできているか

学習環境も教材も完成している。**全 15 章（節 109・クイズ 189 問・演習 127 問）**が
`make verify` を通る。

| | 状態 |
|---|---|
| Docker 環境（db / api / web） | 完成。`make up` で起動する |
| 学習アプリの全画面 | 完成。ホーム・解説・演習・復習・Playground・2 つの接続 |
| 質問モード（`make tutor`） | 完成。許可リスト方式で保護し、起動時に自己診断する |
| Part 1（第 0〜6 章） | 完成。演習は節ごとに結び付け済み。`make verify` で全問通る |
| Part 2（第 7〜10 章） | 完成 |
| Part 3（第 11〜14 章） | 完成 |

章を 1 つだけ確かめたいときは `make verify-lesson L=03_join` のように指定する。

すべての章は、書いたあと別の担当が事実確認と教え方の点検を行い、指摘を反映してある。
教材に出てくる数値と SQL は実際の DB で確かめたもの。

## 教材を足す・直すとき

書き方の基準は `docs/AUTHORING.md`、ファイル形式は `docs/CONTRACT.md`、
題材データの実態は `docs/DATA.md`。手本は `content/lessons/00_intro/`。

```
content/lessons/<章ID>/
├── lesson.md                  # 節ごとに ## で区切り、節の末尾に quiz ブロック
└── questions/
    ├── qNN.md                 # frontmatter に type / difficulty / section / hints / starter
    ├── qNN.solution.sql       # 模範解答（type: query のとき必須）
    ├── qNN.setup.sql          # 任意。採点前に同じトランザクションで流す
    └── qNN.check.sql          # type: mutation のとき必須
```

**演習は章末の課題ではなく、節ごとの振り返り。**
frontmatter の `section:` にその演習が振り返る節の番号（`##` の何番目か）を書くと、
学習アプリはその節を読み終えた直後に演習への入口を出す。
節は 1 つ残らず最低 1 問の演習を持つこと。

直したら `make verify-lesson L=<章ID>` を通す。

## 分かっている宿題

- デッドロック（SQLSTATE 40P01）をブラウザの「2 つの接続」画面で手動で踏んでいない。
  第 10 章の第 7 節の手順どおりに一度試して、画面に出る待ち相手の表示を確かめると良い。
- OS の配色が暗いときの見え方を実機で確認していない。
- 学習を一周したあとで、難易度の配分や分量が実感と合っているかを見直すと良い。
  演習が多すぎると感じたら `section` を頼りに間引ける。
