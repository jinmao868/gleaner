// 拾句 Gleaner — 侧边栏
// 两部分：「摘录」可直接改写、看原文、排序；「整理稿」由本机的 Claude Code 生成，可编辑、可复制

const HOST = "com.gleaner.claude"; // install.sh 登记的本地连接
const MODEL_NAMES = { "": "Claude Code", sonnet: "Sonnet", opus: "Opus", haiku: "Haiku" };
const SYSTEM_PROMPT = "你是一位细致的中文写作编辑。用户会给你一组他从 AI 对话中挑选、并亲手修改过的片段。请按用户的整理要求，把它们写成一篇连贯、可读性高的文章。只输出文章正文，不要提问，不要解释你做了什么。";
const DEFAULT_INSTRUCTIONS = [
  "1. 按片段的顺序组织全文（顺序是我排好的），把零碎的句子合并成完整的自然段，补上必要的过渡，让逻辑一环扣一环；",
  "2. 以我改写后的文字为准，保留原意和语气；不要加入片段里没有的观点；",
  "3. 重复或相近的内容合并；用自然段写，不要写成要点列表；",
  "4. 内容跨几个主题时，可以用一行简短的小标题分节；",
  "5. 不要用 Markdown 符号（如 #、**、-），方便直接粘贴进笔记；",
  "6. 直接输出正文，不要开场白，也不要结尾说明；语言跟片段保持一致。"
].join("\n");

const $ = (s) => document.querySelector(s);
const isMac = /Mac/.test(navigator.platform);
document.querySelectorAll(".key-label").forEach((k) => (k.textContent = isMac ? "⌥S" : "Alt+S"));

let snippets = [];
const dirty = new Map();          // 还没存的摘录编辑：id -> 文字
const openOriginals = new Set();  // 展开了原文的卡片
let settings = { model: "", instructions: DEFAULT_INSTRUCTIONS };
let draft = null;                 // { text, createdAt, model, basedOn, count }
let draftPrev = null;             // 上一版整理稿，重新整理前自动备份
let controller = null;            // 正在生成时：{ port, stop() }
let currentView = "snips";
let returnView = "snips";

// =====================================================================
// 启动
// =====================================================================
async function load() {
  const data = await chrome.storage.local.get(["snippets", "settings", "draft", "draftPrev"]);
  snippets = data.snippets || [];
  const saved = data.settings || {};
  settings = { model: MODEL_NAMES[saved.model] !== undefined ? saved.model : "", instructions: saved.instructions || DEFAULT_INSTRUCTIONS };
  if (!settings.instructions) settings.instructions = DEFAULT_INSTRUCTIONS;
  draft = data.draft || null;
  draftPrev = data.draftPrev || null;
  if (migrate()) await saveSnips();
  renderSnips();
  renderDraft();
}

// 兼容旧版数据
function migrate() {
  let changed = false;
  for (const s of snippets) {
    if (s.original === undefined) { s.original = s.text; changed = true; }
    if (s.note !== undefined) {
      if (s.note.trim()) s.text = `${s.text}\n\n${s.note.trim()}`;
      delete s.note;
      changed = true;
    }
  }
  return changed;
}

// =====================================================================
// 视图切换
// =====================================================================
function showView(name) {
  currentView = name;
  document.querySelectorAll(".view").forEach((v) => v.classList.toggle("active", v.id === `view-${name}`));
  document.querySelectorAll(".tab").forEach((t) => t.classList.toggle("active", t.dataset.view === name));
  if (name === "draft") $("#draft-dot").hidden = true;
}
document.querySelectorAll(".tab").forEach((t) => t.addEventListener("click", () => showView(t.dataset.view)));

// =====================================================================
// 摘录
// =====================================================================
async function saveSnips() {
  dirty.clear();
  await chrome.storage.local.set({ snippets });
}
let snipTimer;
function saveSnipsSoon() { clearTimeout(snipTimer); snipTimer = setTimeout(saveSnips, 400); }
function flushSnips() { if (dirty.size) { clearTimeout(snipTimer); saveSnips(); } }

chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== "local" || !changes.snippets) return;
  const incoming = changes.snippets.newValue || [];
  if (JSON.stringify(incoming) === JSON.stringify(snippets)) return; // 自己刚存的
  for (const s of incoming) if (dirty.has(s.id)) s.text = dirty.get(s.id);
  const before = snippets.length;
  snippets = incoming;
  renderSnips();
  if (snippets.length > before && currentView === "snips") {
    const last = $("#list").lastElementChild;
    last && last.scrollIntoView({ behavior: "smooth", block: "end" });
  }
});

function renderSnips() {
  const active = document.activeElement;
  const focusId = active && active.classList && active.classList.contains("text") ? active.dataset.id : null;
  const selA = focusId ? active.selectionStart : 0;
  const selB = focusId ? active.selectionEnd : 0;

  const list = $("#list");
  list.replaceChildren();
  $("#count").textContent = snippets.length;
  $("#empty").style.display = snippets.length ? "none" : "block";
  ["#btn-rewrite", "#btn-copy-snips", "#btn-clear"].forEach((id) => ($(id).disabled = snippets.length === 0));

  snippets.forEach((s, i) => {
    const card = el("div", "card");

    const meta = el("div", "meta");
    meta.append(el("span", "num", `#${i + 1}`));
    if (s.url) {
      const a = el("a", "", s.title || s.source || "来源");
      a.href = s.url; a.target = "_blank"; a.title = s.url;
      meta.append(a);
    }
    const badge = el("span", "edited", "已改");
    badge.hidden = s.text === s.original;
    meta.append(badge, el("span", "time", fmtTime(s.createdAt)));
    card.append(meta);

    const ta = document.createElement("textarea");
    ta.className = "text";
    ta.value = s.text;
    ta.dataset.id = s.id;
    ta.spellcheck = false;
    ta.addEventListener("input", () => {
      grow(ta);
      s.text = ta.value;
      dirty.set(s.id, ta.value);
      badge.hidden = s.text === s.original;
      saveSnipsSoon();
      updateStale();
    });
    card.append(ta);

    const foot = el("div", "foot");
    const orig = el("div", "original");
    const isOpen = openOriginals.has(s.id);
    if (isOpen) orig.classList.add("open");
    const toggle = btn(isOpen ? "收起原文 ▾" : "显示原文 ▸", () => {
      const open = orig.classList.toggle("open");
      open ? openOriginals.add(s.id) : openOriginals.delete(s.id);
      toggle.textContent = open ? "收起原文 ▾" : "显示原文 ▸";
    });
    toggle.className = "toggle";
    const up = btn("↑", () => move(i, -1)); up.disabled = i === 0; up.title = "上移";
    const down = btn("↓", () => move(i, 1)); down.disabled = i === snippets.length - 1; down.title = "下移";
    const del = btn("删除", () => {
      snippets.splice(i, 1);
      openOriginals.delete(s.id);
      renderSnips(); saveSnips();
    });
    foot.append(toggle, el("span", "spacer"), up, down, del);
    card.append(foot);

    orig.append(el("pre", "", s.original));
    const restore = btn("恢复成原文", () => {
      s.text = s.original;
      renderSnips(); saveSnips();
      toast("已恢复原文");
    });
    restore.className = "restore";
    orig.append(restore);
    card.append(orig);

    list.append(card);
  });

  requestAnimationFrame(() => {
    document.querySelectorAll("textarea.text").forEach(grow);
    if (focusId) {
      const t = document.querySelector(`textarea.text[data-id="${focusId}"]`);
      if (t) { t.focus(); t.setSelectionRange(selA, selB); }
    }
  });
  updateStale();
}

function grow(ta) {
  ta.style.height = "auto";
  ta.style.height = ta.scrollHeight + "px";
}
window.addEventListener("resize", () => document.querySelectorAll("textarea.text").forEach(grow));

function move(i, d) {
  const j = i + d;
  if (j < 0 || j >= snippets.length) return;
  [snippets[i], snippets[j]] = [snippets[j], snippets[i]];
  renderSnips(); saveSnips();
}

// 只要正文：每条摘录（改过的版本）之间空一行，不带来源和时间
function snipsPlainText() {
  return snippets.map((s) => s.text.trim()).filter(Boolean).join("\n\n");
}

let clearTimer = null;
function clearAll() {
  const b = $("#btn-clear");
  if (!b.classList.contains("armed")) {
    b.classList.add("armed");
    b.textContent = "确认清空？";
    clearTimer = setTimeout(() => { b.classList.remove("armed"); b.textContent = "清空"; }, 3000);
    return;
  }
  clearTimeout(clearTimer);
  b.classList.remove("armed");
  b.textContent = "清空";
  snippets = [];
  openOriginals.clear();
  renderSnips(); saveSnips();
  toast("摘录已清空（整理稿还在）");
}

// =====================================================================
// 整理稿
// =====================================================================
function signature() { return JSON.stringify(snippets.map((s) => s.text.trim())); }

function renderDraft() {
  const ta = $("#draft");
  if (!controller) ta.value = draft ? draft.text : "";
  const has = !!(draft && draft.text);
  $("#btn-copy-draft").disabled = !has;
  $("#btn-download-draft").disabled = !has;
  $("#btn-regen").disabled = !!controller;
  $("#btn-undo").hidden = !draftPrev || !!controller;
  if (!controller) setStatus(has ? draftMeta(draft) : "");
  updateStale();
}

function draftMeta(d) {
  const parts = [`基于 ${d.count} 条摘录`, fmtTime(d.createdAt), MODEL_NAMES[d.model] || d.model || "Claude Code", `${countChars(d.text)} 字`];
  if (d.note) parts.push(d.note);
  if (d.edited) parts.push("已手动修改");
  return parts.join(" · ");
}

function updateStale() {
  const stale = !!(draft && draft.text && !controller && snippets.length && draft.basedOn !== signature());
  $("#draft-stale").hidden = !stale;
}

function setStatus(text, kind = "") {
  const s = $("#draft-status");
  s.textContent = text;
  s.className = "status" + (kind ? " " + kind : "");
}

let draftTimer;
$("#draft").addEventListener("input", () => {
  if (controller) return;
  if (!draft) draft = { text: "", createdAt: new Date().toISOString(), model: settings.model, basedOn: "", count: 0 };
  draft.text = $("#draft").value;
  draft.edited = true;
  clearTimeout(draftTimer);
  draftTimer = setTimeout(() => {
    chrome.storage.local.set({ draft });
    setStatus(draftMeta(draft));
    $("#btn-copy-draft").disabled = !draft.text;
    $("#btn-download-draft").disabled = !draft.text;
  }, 400);
});

function buildPrompt() {
  const fragments = snippets.map((s, i) => `【片段 ${i + 1}】\n${s.text.trim()}`).join("\n\n");
  return `整理要求：\n${settings.instructions.trim()}\n\n下面是 ${snippets.length} 个片段，已经按我想要的顺序排好：\n\n${fragments}`;
}

// 连到本地连接；不存在时 Chrome 会马上断开并给出原因
function connectHost() {
  return chrome.runtime.connectNative(HOST);
}

function hostErrorText(raw) {
  const m = raw || "";
  if (/not found/i.test(m)) return { setup: true, text: "还没装本地连接" };
  if (/forbidden/i.test(m)) return { setup: true, text: "本地连接不认这个扩展，请重新运行一次 install.sh" };
  if (/exited/i.test(m)) return { setup: true, text: "本地连接启动失败，请重新运行一次 install.sh" };
  return { setup: false, text: `本地连接出错：${m}` };
}

function claudeErrorText(raw) {
  const m = raw || "";
  if (/auth|log ?in|sign(ed)? in|api key|credential/i.test(m)) return "Claude Code 还没登录：在终端运行 claude，按提示登录后再试";
  if (/limit|quota|usage/i.test(m)) return `Claude 用量到上限了，等额度恢复后再试（${m.slice(0, 120)}）`;
  if (/overloaded|529/i.test(m)) return "Claude 现在比较忙，稍后再试";
  if (/model/i.test(m)) return `模型不可用，请在设置里换一个（${m.slice(0, 120)}）`;
  return `Claude Code 出错：${m.slice(0, 200)}`;
}

function showSetup(show) { $("#setup").hidden = !show; }

async function generate() {
  if (controller) return;
  flushSnips();
  if (!snippets.length) return toast("还没有摘录");

  showView("draft");
  showSetup(false);
  if (draft && draft.text.trim()) {
    draftPrev = draft;
    chrome.storage.local.set({ draftPrev });
  }
  const sig = signature();
  const count = snippets.length;
  const model = settings.model;
  const startedAt = new Date().toISOString();
  const ta = $("#draft");
  let out = "";
  let finished = false;

  const port = connectHost();
  controller = {
    port,
    stop() { finished = true; try { port.postMessage({ type: "cancel" }); } catch (e) {} try { port.disconnect(); } catch (e) {} end("stopped"); }
  };
  ta.readOnly = true;
  ta.value = "";
  $("#btn-stop").hidden = false;
  renderDraft();
  setStatus("正在启动 Claude Code…", "working");

  async function end(kind, message, finalText) {
    controller = null;
    ta.readOnly = false;
    $("#btn-stop").hidden = true;
    const text = (finalText || out).trim();
    if (kind === "done" && text) {
      draft = { text, createdAt: startedAt, model, basedOn: sig, count };
      await chrome.storage.local.set({ draft });
      renderDraft();
      if (currentView !== "draft") $("#draft-dot").hidden = false;
      toast("整理好了");
      return;
    }
    if (text) {
      draft = { text, createdAt: startedAt, model, basedOn: sig, count, note: kind === "stopped" ? "中途停止" : "没写完" };
      await chrome.storage.local.set({ draft });
    } else if (draftPrev) {
      draft = draftPrev; // 什么都没生成：把上一版放回来
    }
    renderDraft();
    if (kind === "stopped") setStatus("已停止，保留了已经写出来的部分");
    else setStatus(message || "出错了，请重试", "error");
  }

  port.onMessage.addListener((msg) => {
    if (finished) return;
    if (msg.type === "started") {
      setStatus(`正在整理 ${count} 条摘录…`, "working");
    } else if (msg.type === "delta") {
      const atBottom = ta.scrollTop + ta.clientHeight >= ta.scrollHeight - 30;
      out += msg.text;
      ta.value = out;
      if (atBottom) ta.scrollTop = ta.scrollHeight;
      setStatus(`正在整理 ${count} 条摘录… ${countChars(out)} 字`, "working");
    } else if (msg.type === "done") {
      finished = true;
      try { port.disconnect(); } catch (e) {}
      if (!(msg.text || out).trim()) end("error", "Claude 没有返回内容，再试一次");
      else end("done", "", msg.text || out);
    } else if (msg.type === "error") {
      finished = true;
      try { port.disconnect(); } catch (e) {}
      end("error", claudeErrorText(msg.message));
    }
  });

  port.onDisconnect.addListener(() => {
    const err = chrome.runtime.lastError && chrome.runtime.lastError.message;
    if (finished) return;
    finished = true;
    const e = hostErrorText(err || "本地连接意外断开");
    if (e.setup) showSetup(true);
    end("error", e.text);
  });

  port.postMessage({ type: "rewrite", prompt: buildPrompt(), system: SYSTEM_PROMPT, model });
}

$("#btn-rewrite").addEventListener("click", generate);
$("#btn-regen").addEventListener("click", generate);
$("#btn-stop").addEventListener("click", () => controller && controller.stop());
$("#btn-retry").addEventListener("click", () => { showSetup(false); generate(); });
$("#btn-copy-draft").addEventListener("click", () => copy($("#draft").value, "整理稿已复制"));
$("#btn-download-draft").addEventListener("click", () => download($("#draft").value, "拾句整理稿"));
$("#btn-copy-snips").addEventListener("click", () => { flushSnips(); copy(snipsPlainText(), `已复制 ${snippets.length} 条摘录`); });
$("#btn-clear").addEventListener("click", clearAll);
$("#btn-undo").addEventListener("click", async () => {
  if (!draftPrev) return;
  [draft, draftPrev] = [draftPrev, draft && draft.text ? draft : null];
  await chrome.storage.local.set({ draft, draftPrev });
  renderDraft();
  toast("已恢复上一版");
});

// =====================================================================
// 设置
// =====================================================================
function openSettings(message) {
  if (currentView !== "settings") returnView = currentView;
  $("#model").value = settings.model;
  $("#instructions").value = settings.instructions;
  showView("settings");
  if (message) toast(message);
  checkConnection();
}

// 检查本地连接和 Claude Code 是否可用
function checkConnection() {
  const el = $("#conn-status");
  el.className = "conn";
  el.textContent = "检查中…";
  let answered = false;
  const port = connectHost();
  port.onMessage.addListener((msg) => {
    if (msg.type !== "pong") return;
    answered = true;
    if (msg.ok) { el.className = "conn ok"; el.textContent = `✓ 已连接 ${msg.version || "Claude Code"}`; }
    else { el.className = "conn bad"; el.textContent = `✗ ${msg.error || "Claude Code 不可用"}`; }
    try { port.disconnect(); } catch (e) {}
  });
  port.onDisconnect.addListener(() => {
    if (answered) return;
    const err = chrome.runtime.lastError && chrome.runtime.lastError.message;
    el.className = "conn bad";
    el.textContent = `✗ ${hostErrorText(err || "").text}（安装方法见 README，或在「整理稿」里点整理会有步骤）`;
  });
  port.postMessage({ type: "ping" });
}

$("#btn-settings").addEventListener("click", () => (currentView === "settings" ? showView(returnView) : openSettings()));
$("#btn-check").addEventListener("click", checkConnection);
$("#btn-reset-prompt").addEventListener("click", () => ($("#instructions").value = DEFAULT_INSTRUCTIONS));
$("#btn-cancel-settings").addEventListener("click", () => showView(returnView));
$("#btn-save-settings").addEventListener("click", async () => {
  settings = {
    model: $("#model").value,
    instructions: $("#instructions").value.trim() || DEFAULT_INSTRUCTIONS
  };
  await chrome.storage.local.set({ settings });
  toast("设置已保存");
  showView(returnView);
});

// =====================================================================
// 小工具
// =====================================================================
async function copy(text, msg) {
  if (!text || !text.trim()) return toast("没有可复制的内容");
  try {
    await navigator.clipboard.writeText(text);
    toast(msg);
  } catch (e) {
    toast("复制失败，请再点一次");
  }
}

function download(text, name) {
  if (!text || !text.trim()) return;
  const blob = new Blob([text], { type: "text/markdown;charset=utf-8" });
  const a = document.createElement("a");
  const d = new Date();
  a.href = URL.createObjectURL(blob);
  a.download = `${name}-${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}.md`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}
function btn(label, onClick) {
  const b = el("button", "", label);
  b.addEventListener("click", onClick);
  return b;
}
function pad(n) { return String(n).padStart(2, "0"); }
function fmtTime(iso) {
  const d = new Date(iso);
  return `${d.getMonth() + 1}/${d.getDate()} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
function countChars(t) { return (t || "").replace(/\s/g, "").length; }
let toastTimer;
function toast(msg) {
  const t = $("#toast");
  t.textContent = msg;
  t.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove("show"), 2000);
}

load();
