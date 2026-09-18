#!/usr/bin/env bash
# 質問モード（make tutor）で使う PreToolUse フック。
#
# 教材やアプリのコードを書き換えようとする操作を止める。書き込んでよいのは notes/ の下だけ。
# 判定の中身は隣の protect-content.py にある（jq が無い環境でも動くよう python3 で書いてある）。
#
# Claude Code からの JSON は標準入力で渡ってくるので、そのまま python に流す。
set -uo pipefail

HOOK_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

# .claude/hooks/ から 2 つ上がプロジェクトの根
NOTES_DIR="$(cd "$HOOK_DIR/../.." && pwd)/notes"
export NOTES_DIR

if ! command -v python3 >/dev/null 2>&1; then
    # 判定できないなら通さない。安全側に倒す。
    echo "python3 が見つからないため、安全のためこの操作を止めました。" >&2
    exit 2
fi

exec python3 "$HOOK_DIR/protect-content.py"
