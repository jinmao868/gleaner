#!/usr/bin/env python3
"""拾句 Gleaner 本地连接：Chrome 扩展 <-> 本机 Claude Code

Chrome 通过 Native Messaging 启动这个程序，扩展发来片段和整理要求，
这里在后台调用 `claude -p`（关掉所有工具、不保存会话），把生成的文字一段段传回去。
只用 Python 标准库。
"""
import json
import os
import struct
import subprocess
import sys
import threading

BASE = os.path.dirname(os.path.abspath(__file__))  # 安装后就是 ~/.gleaner
CFG_PATH = os.path.join(BASE, "config.json")
WORKDIR = os.path.join(BASE, "workspace")  # 空文件夹，避免读到别的项目的设置

out_lock = threading.Lock()
state = {"proc": None, "cancelled": False}


# ---------- Chrome Native Messaging：4 字节长度 + JSON ----------
def send(obj):
    data = json.dumps(obj, ensure_ascii=False).encode("utf-8")
    with out_lock:
        sys.stdout.buffer.write(struct.pack("<I", len(data)))
        sys.stdout.buffer.write(data)
        sys.stdout.buffer.flush()


def read_exact(n):
    buf = b""
    while len(buf) < n:
        chunk = sys.stdin.buffer.read(n - len(buf))
        if not chunk:
            return None
        buf += chunk
    return buf


def read_msg():
    raw = read_exact(4)
    if raw is None:
        return None
    (n,) = struct.unpack("<I", raw)
    body = read_exact(n)
    if body is None:
        return None
    return json.loads(body.decode("utf-8"))


# ---------- 配置（install.sh 写入：claude 的位置和终端里的 PATH） ----------
def load_cfg():
    try:
        with open(CFG_PATH, encoding="utf-8") as f:
            return json.load(f)
    except Exception:
        return {}


def child_env(cfg):
    env = os.environ.copy()
    if cfg.get("path"):
        env["PATH"] = cfg["path"]  # Chrome 启动时的 PATH 很短，用安装时记下的
    return env


def find_claude(cfg):
    p = cfg.get("claude")
    if p and os.path.exists(p):
        return p
    return None


# ---------- 检查连接 ----------
def ping():
    cfg = load_cfg()
    claude = find_claude(cfg)
    if not claude:
        send({"type": "pong", "ok": False, "error": "找不到 claude 命令。装好 Claude Code 后，重新运行一次 install.sh"})
        return
    try:
        os.makedirs(WORKDIR, exist_ok=True)
        r = subprocess.run([claude, "--version"], capture_output=True, text=True,
                           timeout=60, env=child_env(cfg), cwd=WORKDIR)
        version = (r.stdout or r.stderr).strip().splitlines()
        send({"type": "pong", "ok": r.returncode == 0, "version": version[0] if version else "",
              "error": "" if r.returncode == 0 else (r.stderr or "").strip()[-300:]})
    except Exception as e:
        send({"type": "pong", "ok": False, "error": str(e)})


# ---------- 整理 ----------
def rewrite(msg):
    cfg = load_cfg()
    claude = find_claude(cfg)
    if not claude:
        send({"type": "error", "code": "no_claude",
              "message": "找不到 claude 命令。装好 Claude Code 后，重新运行一次 install.sh"})
        return

    args = [claude, "-p",
            "--output-format", "stream-json", "--verbose", "--include-partial-messages",
            "--tools", "",                 # 不给任何工具：不读写文件、不执行命令
            "--no-session-persistence",    # 不保存会话
            "--strict-mcp-config"]         # 不加载 MCP 服务
    if msg.get("system"):
        args += ["--system-prompt", msg["system"]]
    if msg.get("model"):
        args += ["--model", msg["model"]]

    os.makedirs(WORKDIR, exist_ok=True)
    try:
        proc = subprocess.Popen(args, stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                                stderr=subprocess.PIPE, env=child_env(cfg), cwd=WORKDIR)
    except Exception as e:
        send({"type": "error", "message": f"启动 Claude Code 失败：{e}"})
        return
    state["proc"] = proc
    state["cancelled"] = False

    def feed():
        try:
            proc.stdin.write((msg.get("prompt") or "").encode("utf-8"))
            proc.stdin.close()
        except Exception:
            pass

    err = []

    def drain():
        try:
            err.append(proc.stderr.read().decode("utf-8", "replace"))
        except Exception:
            pass

    threading.Thread(target=feed, daemon=True).start()
    t_err = threading.Thread(target=drain, daemon=True)
    t_err.start()

    got_result = False
    for raw in proc.stdout:
        line = raw.decode("utf-8", "replace").strip()
        if not line:
            continue
        try:
            ev = json.loads(line)
        except ValueError:
            continue
        typ = ev.get("type")
        if typ == "stream_event":
            e = ev.get("event") or {}
            if e.get("type") == "content_block_delta":
                d = e.get("delta") or {}
                if d.get("type") == "text_delta" and d.get("text"):
                    send({"type": "delta", "text": d["text"]})
        elif typ == "system" and ev.get("subtype") == "init":
            send({"type": "started", "model": ev.get("model", "")})
        elif typ == "result":
            got_result = True
            text = ev.get("result") or ""
            if ev.get("is_error") or ev.get("subtype") not in (None, "success"):
                send({"type": "error", "message": text or ev.get("subtype") or "Claude Code 出错了"})
            else:
                send({"type": "done", "text": text})

    proc.wait()
    t_err.join(timeout=2)
    state["proc"] = None
    if not got_result and not state["cancelled"]:
        tail = "".join(err).strip()[-600:]
        send({"type": "error", "message": tail or f"Claude Code 意外退出（代码 {proc.returncode}）"})


def stop():
    p = state.get("proc")
    if p and p.poll() is None:
        state["cancelled"] = True
        try:
            p.terminate()
        except Exception:
            pass


def main():
    while True:
        msg = read_msg()
        if msg is None:  # 扩展断开（比如点了「停止」）
            break
        kind = msg.get("type")
        if kind == "ping":
            threading.Thread(target=ping, daemon=True).start()
        elif kind == "rewrite":
            threading.Thread(target=rewrite, args=(msg,), daemon=True).start()
        elif kind == "cancel":
            stop()
    stop()


if __name__ == "__main__":
    main()
