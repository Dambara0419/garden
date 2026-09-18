#!/usr/bin/env bash
# 質問モードの Claude Code を起動する（make tutor から呼ばれる）。
#
# 通常の Claude Code と違うところは 2 つ。
#   1. 教材やアプリのコードを書き換えられない。書けるのは notes/ の下だけ。
#      .claude/hooks/protect-content.sh の PreToolUse フックが、
#      「読むだけのコマンドの一覧」に無いものを全部止める（許可リスト方式）。
#      起動前に必ず自己診断して、保護が本当に効くことを確かめてから立ち上げる。
#   2. 質問と答えの要点を notes/qa/<日付>.md に残す。
set -euo pipefail

# このスクリプトの場所からプロジェクトの根を求める（どこから呼んでも動くように）
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
SETTINGS="$PROJECT_DIR/.claude/tutor-settings.json"
TODAY="$(date +%Y-%m-%d)"

# claude が入っていないときは、何をすればよいか分かる形で終わる
if ! command -v claude > /dev/null 2>&1; then
  cat >&2 <<'MSG'
claude コマンドが見つかりません。

質問モードには Claude Code が必要です。次のどちらかを確かめてください。
  ・まだ入れていない場合   : npm install -g @anthropic-ai/claude-code
  ・入れたはずなのに出る場合: claude の置き場所（~/.local/bin など）が PATH に入っているか

学習アプリ本体（make up）は claude が無くても動きます。
MSG
  exit 1
fi

# ------------------------------------------------------------------------------
# 起動前の自己診断
#
# 保護が効かないまま起動してしまうのが一番まずい（気づかないうちに教材が書き換わる）。
# そこで毎回、実際にフックへ「教材を書き換えようとする入力」を流し込んで、
# ちゃんと止まることを確かめてから起動する。1 つでも駄目なら起動しない。
# ------------------------------------------------------------------------------
HOOK="$PROJECT_DIR/.claude/hooks/protect-content.sh"

if [ ! -f "$SETTINGS" ]; then
  echo "質問モードの設定ファイルが見つかりません: $SETTINGS" >&2
  echo "このファイルが無いと教材を保護できないため起動しません。" >&2
  exit 1
fi

if [ ! -x "$HOOK" ]; then
  echo "保護用のフックが見つからないか、実行できません: $HOOK" >&2
  echo "chmod +x してから、もう一度お試しください。" >&2
  exit 1
fi

# フックが実際に止めるか（終了コード 2 が『止めろ』の合図）
selftest_blocked() {
  printf '%s' "$1" | "$HOOK" > /dev/null 2>&1
  [ "$?" -eq 2 ]
}

# フックが実際に通すか
selftest_allowed() {
  printf '%s' "$1" | "$HOOK" > /dev/null 2>&1
  [ "$?" -eq 0 ]
}

SELFTEST_FAILED=0
check_block() {
  if ! selftest_blocked "$1"; then
    echo "  × 止まるはずの操作が止まりませんでした: $2" >&2
    SELFTEST_FAILED=1
  fi
}
check_allow() {
  if ! selftest_allowed "$1"; then
    echo "  × 通るはずの操作が止まりました: $2" >&2
    SELFTEST_FAILED=1
  fi
}

check_block "{\"tool_name\":\"Write\",\"tool_input\":{\"file_path\":\"$PROJECT_DIR/content/course.yaml\",\"content\":\"x\"},\"cwd\":\"$PROJECT_DIR\"}" "教材への Write"
check_block "{\"tool_name\":\"Edit\",\"tool_input\":{\"file_path\":\"$PROJECT_DIR/api/src/db.ts\",\"old_string\":\"a\",\"new_string\":\"b\"},\"cwd\":\"$PROJECT_DIR\"}" "コードへの Edit"
check_block "{\"tool_name\":\"Bash\",\"tool_input\":{\"command\":\"echo x > content/course.yaml\"},\"cwd\":\"$PROJECT_DIR\"}" "リダイレクトでの書き込み"
check_block "{\"tool_name\":\"Bash\",\"tool_input\":{\"command\":\"rm -rf content\"},\"cwd\":\"$PROJECT_DIR\"}" "rm"
check_allow "{\"tool_name\":\"Bash\",\"tool_input\":{\"command\":\"cat README.md\"},\"cwd\":\"$PROJECT_DIR\"}" "ファイルを読む"
check_allow "{\"tool_name\":\"Write\",\"tool_input\":{\"file_path\":\"$PROJECT_DIR/notes/qa/$TODAY.md\",\"content\":\"x\"},\"cwd\":\"$PROJECT_DIR\"}" "メモの保存"

if [ "$SELFTEST_FAILED" -ne 0 ]; then
  echo "" >&2
  echo "保護のしくみが正しく動いていないため、質問モードを起動しません。" >&2
  echo "$HOOK を確認してください。" >&2
  exit 1
fi

# 記録先のディレクトリを先に作っておく
mkdir -p "$PROJECT_DIR/notes/qa"

# 質問相手としてのふるまいを指示する。__PROJECT__ と __TODAY__ は後で実際の値に置き換える
INSTRUCTIONS=$(cat <<'MSG'
あなたは PostgreSQL を学んでいる人の質問相手です。学習環境は __PROJECT__ にあります。

## ふるまい

- 答えの SQL をいきなり全部書かないでください。まず考え方（どの表を見るか、どう絞るか、
  何で集約するか）を示し、求められたら段階的に具体化します。
  完成した SQL を出すのは、学習者が「答えを教えて」とはっきり言ったときだけです。
- 学習者の SQL が間違っているときは、どこがどう違うのかを PostgreSQL の挙動に沿って説明します。
  エラーメッセージは学習材料なので、そのまま読み解いて見せてください。
- 長い前置きは要りません。短く、具体的に答えてください。

## 題材

- 練習用のデータは Pagila（DVD レンタル店のサンプル）です。
  実データの要約が __PROJECT__/docs/DATA.md にあります。数字を言う前に必ずここを見てください。
- 教材は __PROJECT__/content/ 、API は __PROJECT__/api/ 、画面は __PROJECT__/web/ にあります。
  読むのは自由です。
- 実際に DB で確かめるときは次の形を使います。

    docker compose exec -T db psql -U postgres -d study -c "SELECT ..."

  ホストの psql はバージョンが違うので使わないでください。

## できないこと

- 教材もアプリのコードも変更できません。書き込めるのは __PROJECT__/notes/ の下だけです。
- 直したほうがよい箇所を見つけたら、自分で直さずに notes/ にメモを書いて学習者に伝えてください。

## 記録

質問に答えたら、__PROJECT__/notes/qa/__TODAY__.md に要点を追記してください
（ファイルが無ければ作ります。既にある内容は消さず、必ず末尾に足します）。
1 件につきこの形で、短く書きます。

    ## HH:MM 質問の見出し
    - 質問: 学習者が聞いたこと
    - 答えの要点: 結論と理由を 1〜3 行
    - 関連する章: 例 03_join 表をつなぐ
MSG
)
INSTRUCTIONS="${INSTRUCTIONS//__PROJECT__/$PROJECT_DIR}"
INSTRUCTIONS="${INSTRUCTIONS//__TODAY__/$TODAY}"

echo "質問モードで起動します。教材は変更できません。メモは notes/qa/$TODAY.md に残ります。"
echo "終わるときは /exit と打ってください。"
echo ""

exec claude --settings "$SETTINGS" --append-system-prompt "$INSTRUCTIONS" "$@"
