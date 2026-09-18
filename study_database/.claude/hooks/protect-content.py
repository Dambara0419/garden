#!/usr/bin/env python3
"""質問モード（make tutor）で教材を守るための判定。

Claude Code はツールを実行する直前に、このプログラムの標準入力へ
    {"tool_name": "...", "tool_input": {...}, "cwd": "..."}
という JSON を渡してくる。止めたいときは標準エラーに理由を出して終了コード 2 で終わる。

--------------------------------------------------------------------------------
なぜ許可リストなのか

最初は「危ないコマンドを並べて止める」禁止リスト方式で書いた。実際に試すと、
次のように次々と穴が見つかった。

    echo x &> content/course.yaml        # &> が 2>&1 の仲間と誤判定されて素通り
    awk 'BEGIN{print "x" > "f"}'         # 書き込みが引用符の中に隠れて見えない
    osascript -e 'do shell script "..."' # 別のシェルを起動して判定を丸ごと迂回
    sort -o f / ex -sc x f / split / psql -o f / ditto / xz f / crontab f

シェルには「ファイルを書く方法」がいくらでもある。数え上げる側が必ず負ける。
そこで向きを反対にした。読むだけのコマンドをここに並べ、それ以外は名前を知らなくても止める。
新しく使いたいコマンドが出てきたら ALLOWED_COMMANDS に足す。
--------------------------------------------------------------------------------
"""

import json
import os
import re
import shlex
import sys

NOTES_DIR = os.path.realpath(os.environ["NOTES_DIR"])

MESSAGE = (
    "質問モードでは教材を変更できません。"
    "変更したいことがあれば notes/ にメモして、学習者に伝えてください。"
)


def block(reason):
    """ツールの実行を止める。終了コード 2 が Claude Code への『止めろ』の合図。"""
    sys.stderr.write(reason + "\n\n" + MESSAGE + "\n")
    sys.exit(2)


def allow():
    sys.exit(0)


# ==============================================================================
# 読むだけのコマンド。ここに無いものは全部止める。
# ==============================================================================
ALLOWED_COMMANDS = {
    # 中身を見る
    "cat", "head", "tail", "less", "more", "nl", "strings", "bat",
    # 探す
    "ls", "find", "grep", "egrep", "fgrep", "rg", "tree",
    # 数える・整える（結果は画面に出すだけ）
    "wc", "sort", "uniq", "cut", "paste", "column", "fold", "tr", "rev",
    "diff", "comm", "jq", "yq",
    # 場所と素性を調べる
    "pwd", "basename", "dirname", "realpath", "readlink", "file", "stat",
    "du", "df", "which", "type", "command", "whereis",
    # 表示する
    "echo", "printf", "date", "cal", "seq", "expr", "test", "true", "false",
    # 環境を見る
    "env", "printenv", "uname", "whoami", "id", "hostname", "locale",
    # 開発まわり。下の個別ルールでさらに絞る
    "git", "docker", "make",
    # 一覧に入れてあるが必ず止める。「知らないコマンド」ではなく
    # 「なぜ駄目でどうすれば良いか」を伝えるために名前だけ載せている
    "psql", "node", "npx", "npm", "sed", "awk", "perl", "python", "python3", "ruby",
}

# 許可リストに入っているが、この使い方だけは書き込みになる、というもの
DENIED_FLAGS = {
    "sort": {"-o", "--output"},                       # 結果をファイルに書ける
    "jq": {"-i", "--in-place"},
    "yq": {"-i", "--inplace", "--in-place"},
    "find": {                                          # -delete や -exec で何でもできる
        "-delete", "-exec", "-execdir", "-ok", "-okdir",
        "-fprint", "-fprint0", "-fprintf", "-fls",
    },
    "diff": {"-r"},                                    # 誤爆防止ではなく巨大出力の抑制
}

GIT_READONLY = {
    "status", "log", "show", "diff", "branch", "ls-files", "ls-tree", "blame",
    "cat-file", "rev-parse", "describe", "shortlog", "tag", "reflog", "grep",
    "whatchanged", "count-objects", "check-ignore", "var", "help", "remote",
}

DOCKER_READONLY = {"ps", "logs", "images", "inspect", "stats", "top", "version", "info", "port"}
DOCKER_COMPOSE_READONLY = {"ps", "logs", "config", "top", "version", "images", "exec"}

# 学習者のデータや環境を壊さない make のターゲットだけ
MAKE_SAFE_TARGETS = {
    "help", "ps", "logs", "logs-api", "psql", "sql", "verify", "verify-lesson", "typecheck",
}

# リダイレクト先として許すもの。捨て先と画面だけ。
SAFE_REDIRECT_TARGETS = {"/dev/null", "/dev/stdout", "/dev/stderr", "/dev/tty"}


def under_notes(path, cwd):
    """そのパスが notes/ の下かどうか。

    ~ を展開し、相対パスは cwd から解決し、シンボリックリンクも辿る。
    notes/ の中に content/ を指すリンクを置いて迂回する手を塞ぐため realpath を使う。
    """
    expanded = os.path.expanduser(path)
    if not os.path.isabs(expanded):
        expanded = os.path.join(cwd, expanded)
    resolved = os.path.realpath(expanded)
    return resolved == NOTES_DIR or resolved.startswith(NOTES_DIR + os.sep)


# ==============================================================================
# Write / Edit 系: 書き込み先が notes/ の下かどうかだけ見る
# ==============================================================================
def check_file_write(tool_input, cwd):
    path = (
        tool_input.get("file_path")
        or tool_input.get("notebook_path")
        or tool_input.get("path")
    )
    if not isinstance(path, str) or path == "":
        block("書き込み先のパスが読み取れませんでした。念のため止めます。")

    if under_notes(path, cwd):
        allow()

    block(path + " は notes/ の外にあるため書き込めません。")


# ==============================================================================
# Bash: 許可リストで判定する
# ==============================================================================

# 引用符で囲まれた部分を目印に置き換える。
# こうしておくと、引用符の中のセミコロンや > を区切りと誤判定しない。
QUOTED = re.compile(r"'[^']*'|\"(?:\\.|[^\"\\])*\"", re.DOTALL)


def mask_quotes(command):
    parts = []

    def keep(m):
        parts.append(m.group(0))
        return "\x00%d\x00" % (len(parts) - 1)

    return QUOTED.sub(keep, command), parts


def unmask(text, parts):
    return re.sub(r"\x00(\d+)\x00", lambda m: parts[int(m.group(1))], text)


# 書き込みになりうる向きを全部拾う。1>&2 のような複製も一度拾ってから選り分ける。
REDIRECT = re.compile(r"(\d*)(&>>|&>|>>|>&|<>|>)\s*([^\s;|&()<>]*)")


def check_redirects(masked, parts, cwd):
    for m in REDIRECT.finditer(masked):
        operator = m.group(2)
        target = unmask(m.group(3), parts).strip("'\"")

        # 1>&2 のようなファイル記述子の複製は書き込みではない
        if operator == ">&" and target.isdigit():
            continue
        if operator in (">", ">>") and target.startswith("&") and target[1:].isdigit():
            continue
        if target in SAFE_REDIRECT_TARGETS:
            continue
        # notes/ の下へ書くのは許す（メモを追記するため）
        if target and under_notes(target, cwd):
            continue
        block("リダイレクト（" + operator + " " + (target or "") + "）でファイルに書き込もうとしています。")


def check_substitution(masked, command):
    # $( ) と ` ` は中で何でも実行できる。二重引用符の中でも展開されるので、
    # 引用符を外す前の元の文字列も見る。
    for text in (masked, command):
        if "$(" in text or "`" in text:
            block("コマンド置換（$( ) や ` `）は、中で何が動くか判定できないため使えません。")
    if "<(" in masked or ">(" in masked:
        block("プロセス置換（<( ) や >( )）は使えません。")


def segment_command(masked):
    """; | && || & 改行 で区切って、コマンドごとの断片に分ける。

    リダイレクトは check_redirects で検査済みなので、ここでは先に取り除く。
    取り除かないと 1>&2 の & を「コマンドの区切り」と読み違えて、
    その後ろの 2 を知らないコマンド名だと判定してしまう。
    """
    without_redirects = REDIRECT.sub(" ", masked)
    return [s for s in re.split(r"\|\||&&|[;|&\n]", without_redirects) if s.strip()]


def check_git(tokens):
    sub = ""
    for t in tokens[1:]:
        if not t.startswith("-"):
            sub = t
            break
    if sub not in GIT_READONLY:
        block("git " + sub + " は読むだけの操作ではないため使えません。")
    if sub == "remote":
        for t in tokens:
            if t in ("add", "remove", "rm", "set-url", "rename"):
                block("git remote の変更はできません。")


def check_docker(tokens):
    rest = [t for t in tokens[1:] if not t.startswith("-")]
    if not rest:
        block("docker の使い方が読み取れませんでした。念のため止めます。")
    if rest[0] == "compose":
        sub = rest[1] if len(rest) > 1 else ""
        if sub not in DOCKER_COMPOSE_READONLY:
            block("docker compose " + sub + " は環境を変えるため使えません。")
        if sub == "exec":
            # コンテナには入れるが、psql で DB を見る用途だけに限る。
            # リポジトリは全部 :ro でマウントしてあるので、コンテナ側からは書き換えられない。
            if "psql" not in rest[2:]:
                block("docker compose exec で使えるのは psql だけです。")
        return
    if rest[0] not in DOCKER_READONLY:
        block("docker " + rest[0] + " は読むだけの操作ではないため使えません。")


def check_make(tokens):
    targets = [t for t in tokens[1:] if not t.startswith("-") and "=" not in t]
    if not targets:
        return  # 引数なしの make は help
    for t in targets:
        if t not in MAKE_SAFE_TARGETS:
            block("make " + t + " は環境や学習の記録を変えるため、質問モードでは使えません。")


SPECIAL_CHECKS = {
    "git": check_git,
    "docker": check_docker,
    "make": check_make,
    "psql": lambda tokens: block(
        "ホストの psql ではなく docker compose exec -T db psql を使ってください。"
        "（ホストの psql は -o や \\o でファイルを書けてしまうため）"
    ),
    "node": lambda tokens: block("node は任意のコードを実行できるため使えません。"),
    "npx": lambda tokens: block("npx は任意のパッケージを実行できるため使えません。"),
    "npm": lambda tokens: block("npm は任意のスクリプトを実行できるため使えません。"),
    # sed と awk はプログラムが引用符の中にあるため、書き込み（sed の w、awk の print > file）を
    # 外から判定できない。行を抜き出したいときは head / tail / grep / nl を組み合わせる。
    "sed": lambda tokens: block(
        "sed はプログラムの中で書き込みができ、外から判定できないため使えません。"
        "行を抜き出したいときは head と tail と grep を組み合わせてください。"
        "（例: 1〜20 行目なら head -20）"
    ),
    "awk": lambda tokens: block(
        "awk はプログラムの中で書き込みができ、外から判定できないため使えません。"
        "cut や grep で代用してください。"
    ),
    "perl": lambda tokens: block("perl は任意のコードを実行できるため使えません。"),
    "python": lambda tokens: block("python は任意のコードを実行できるため使えません。"),
    "python3": lambda tokens: block("python3 は任意のコードを実行できるため使えません。"),
    "ruby": lambda tokens: block("ruby は任意のコードを実行できるため使えません。"),
}

ENV_ASSIGN = re.compile(r"[A-Za-z_][A-Za-z0-9_]*=")


def check_segment(segment, parts):
    try:
        tokens = shlex.split(unmask(segment, parts))
    except ValueError as exc:
        block("コマンドを解釈できませんでした（" + str(exc) + "）。念のため止めます。")

    # 先頭の VAR=value と、無害な前置きを読み飛ばす
    while tokens:
        head = tokens[0]
        if ENV_ASSIGN.match(head) or head in ("!", "time", "builtin", "nice"):
            tokens = tokens[1:]
            continue
        break

    if not tokens:
        return

    name = os.path.basename(tokens[0].lstrip("\\"))

    if name not in ALLOWED_COMMANDS:
        block(
            name + " は質問モードで許可されたコマンドの一覧にありません。\n"
            "使えるのは、ファイルを読む・探す・数えるコマンドと、\n"
            "git / docker compose / make の読むだけの操作です。"
        )

    for token in tokens[1:]:
        base = token.split("=", 1)[0]
        if base in DENIED_FLAGS.get(name, ()):
            block(name + " の " + base + " は使えません。")

    special = SPECIAL_CHECKS.get(name)
    if special is not None:
        special(tokens)


def check_bash(tool_input, cwd):
    command = tool_input.get("command")
    if not isinstance(command, str) or command.strip() == "":
        allow()

    masked, parts = mask_quotes(command)
    check_substitution(masked, command)
    check_redirects(masked, parts, cwd)

    for segment in segment_command(masked):
        check_segment(segment, parts)

    allow()


# ==============================================================================
def main():
    try:
        payload = json.load(sys.stdin)
    except Exception:
        block("フックに渡された入力を解釈できませんでした。念のため止めます。")

    tool_name = payload.get("tool_name", "")
    tool_input = payload.get("tool_input") or {}
    cwd = payload.get("cwd") or os.getcwd()

    if not isinstance(tool_input, dict):
        block("ツールの入力を解釈できませんでした。念のため止めます。")

    if tool_name in ("Write", "Edit", "MultiEdit", "NotebookEdit"):
        check_file_write(tool_input, cwd)
    elif tool_name == "Bash":
        check_bash(tool_input, cwd)

    allow()


main()
