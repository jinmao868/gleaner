#!/bin/bash
# 拾句 Gleaner：安装「本地连接」，让扩展能调用你电脑上的 Claude Code
# 用法：打开「终端」，输入 bash 和一个空格，把这个文件拖进去，回车。
# 卸载：bash install.sh --uninstall

set -e
EXT_ID="jdmefejlkkpifnkibfgabjmpfjdaknkb"
HOST_NAME="com.gleaner.claude"
HERE="$(cd "$(dirname "$0")" && pwd)"
BASE="$HOME/.gleaner"

green() { printf "\033[32m%s\033[0m\n" "$1"; }
red()   { printf "\033[31m%s\033[0m\n" "$1"; }
bold()  { printf "\033[1m%s\033[0m\n" "$1"; }

# 各浏览器存放 Native Messaging 配置的位置
host_dirs() {
  if [ -n "$GLEANER_HOST_DIR" ]; then echo "$GLEANER_HOST_DIR"; return; fi
  if [ "$(uname)" = "Darwin" ]; then
    local S="$HOME/Library/Application Support"
    echo "$S/Google/Chrome/NativeMessagingHosts"
    for b in "Google/Chrome Beta" "Google/Chrome Canary" "Chromium" "BraveSoftware/Brave-Browser" "Microsoft Edge" "Arc/User Data"; do
      [ -d "$S/$b" ] && echo "$S/$b/NativeMessagingHosts"
    done
  else
    echo "$HOME/.config/google-chrome/NativeMessagingHosts"
    [ -d "$HOME/.config/chromium" ] && echo "$HOME/.config/chromium/NativeMessagingHosts"
  fi
  return 0
}

if [ "$1" = "--uninstall" ]; then
  while IFS= read -r d; do rm -f "$d/$HOST_NAME.json"; done < <(host_dirs)
  rm -rf "$BASE"
  green "已卸载本地连接。"
  exit 0
fi

bold "拾句 Gleaner · 安装本地连接"
echo

# 1. 找 Claude Code
CLAUDE_BIN="$(command -v claude 2>/dev/null || true)"
for c in "$HOME/.local/bin/claude" "$HOME/.claude/local/claude" /opt/homebrew/bin/claude /usr/local/bin/claude "$HOME/.npm-global/bin/claude"; do
  if [ -z "$CLAUDE_BIN" ] && [ -x "$c" ]; then CLAUDE_BIN="$c"; fi
done
if [ -z "$CLAUDE_BIN" ]; then
  red "✗ 没找到 Claude Code（claude 命令）。"
  echo "  先安装：curl -fsSL https://claude.ai/install.sh | bash"
  echo "  装好后运行一次 claude 登录，再重新运行这个安装脚本。"
  exit 1
fi
green "✓ Claude Code：$CLAUDE_BIN"

# 2. 找 Python 3（本地连接用它运行，只用标准库）
PY_BIN="$(command -v python3 2>/dev/null || true)"
if [ -z "$PY_BIN" ] || ! "$PY_BIN" -c "import json, struct, subprocess" >/dev/null 2>&1; then
  red "✗ 没找到可用的 Python 3。"
  echo "  在终端运行 xcode-select --install 装好命令行工具后，再重新运行这个脚本。"
  exit 1
fi
green "✓ Python：$PY_BIN"

# 3. 把本地连接放到 ~/.gleaner
mkdir -p "$BASE/workspace"
cp "$HERE/host/gleaner_host.py" "$BASE/gleaner_host.py"
CHILD_PATH="$(dirname "$CLAUDE_BIN"):$PATH:/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin"
NODE_BIN="$(command -v node 2>/dev/null || true)"
[ -n "$NODE_BIN" ] && CHILD_PATH="$(dirname "$NODE_BIN"):$CHILD_PATH"
"$PY_BIN" - "$BASE/config.json" "$CLAUDE_BIN" "$CHILD_PATH" <<'PYEOF'
import json, sys
json.dump({"claude": sys.argv[2], "path": sys.argv[3]}, open(sys.argv[1], "w", encoding="utf-8"), ensure_ascii=False, indent=2)
PYEOF
cat > "$BASE/gleaner_host" <<EOF
#!/bin/bash
exec "$PY_BIN" "$BASE/gleaner_host.py" "\$@"
EOF
chmod +x "$BASE/gleaner_host"
green "✓ 本地连接：$BASE"

# 4. 告诉 Chrome 这个本地连接在哪、只允许拾句扩展使用
while IFS= read -r d; do
  mkdir -p "$d"
  cat > "$d/$HOST_NAME.json" <<EOF
{
  "name": "$HOST_NAME",
  "description": "拾句 Gleaner 本地连接（调用 Claude Code）",
  "path": "$BASE/gleaner_host",
  "type": "stdio",
  "allowed_origins": ["chrome-extension://$EXT_ID/"]
}
EOF
  green "✓ 已登记到：$d"
done < <(host_dirs)

# 5. 试一下 Claude Code 能不能用（会用掉一点点额度）
echo
echo "正在测试 Claude Code 是否已登录…"
RESULT="$(echo "只回复两个字：好的" | "$CLAUDE_BIN" -p --tools "" --no-session-persistence --output-format json 2>&1 || true)"
if echo "$RESULT" | "$PY_BIN" -c "import json,sys; d=json.loads(sys.stdin.read()); sys.exit(0 if not d.get('is_error') else 1)" >/dev/null 2>&1; then
  green "✓ Claude Code 可以正常使用"
  echo
  bold "安装完成。回到 Chrome，在拾句侧边栏点「整理成长文」就可以了。"
else
  red "! 安装好了，但 Claude Code 现在还用不了："
  echo "$RESULT" | "$PY_BIN" -c "import json,sys
t=sys.stdin.read()
try: print('  ' + (json.loads(t).get('result') or t)[:300])
except Exception: print('  ' + t[:300])"
  echo "  通常是还没登录：在终端运行 claude，按提示登录后再试。"
fi
