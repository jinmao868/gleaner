// 拾句 Gleaner — 页面脚本 (content script)
// 负责：选中文字后的浮动按钮、⌥S / Alt+S 快捷键、页面高亮

(() => {
  if (window.__gleanerLoaded) return;
  window.__gleanerLoaded = true;

  const IS_MAC = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
  const KEY_LABEL = IS_MAC ? "⌥S" : "Alt+S";

  // ---------- 高亮：用 CSS Custom Highlight API，不改动网页结构，不会把 Claude 页面弄坏 ----------
  const HL_OK = typeof CSS !== "undefined" && CSS.highlights && typeof Highlight !== "undefined";
  const highlight = HL_OK ? new Highlight() : null;
  if (HL_OK) CSS.highlights.set("gleaner", highlight);

  const liveRanges = new Map(); // 本次打开页面时收的摘录：id -> 精确的 Range
  let snippets = [];

  // ---------- 浮动按钮 + 提示（放在 Shadow DOM 里，不受网页样式影响） ----------
  const host = document.createElement("gleaner-ui");
  host.style.cssText = "all: initial; position: fixed; top: 0; left: 0; width: 0; height: 0; z-index: 2147483647;";
  const ui = host.attachShadow({ mode: "open" });
  ui.innerHTML = `
    <style>
      #add {
        position: fixed; display: none; align-items: center; gap: 6px;
        padding: 5px 10px; border: 0; border-radius: 999px;
        background: #c2410c; color: #fff; cursor: pointer;
        font: 600 12px/1.2 -apple-system, BlinkMacSystemFont, "PingFang SC", "Microsoft YaHei", sans-serif;
        box-shadow: 0 4px 14px rgba(0,0,0,.25);
        animation: pop .12s ease-out;
      }
      #add:hover { background: #9a3412; }
      #add kbd { font: inherit; font-weight: 400; opacity: .75; }
      #toast {
        position: fixed; left: 50%; bottom: 28px; transform: translateX(-50%);
        padding: 8px 16px; border-radius: 999px;
        background: #1f1d1a; color: #fff;
        font: 13px/1.4 -apple-system, BlinkMacSystemFont, "PingFang SC", "Microsoft YaHei", sans-serif;
        box-shadow: 0 4px 14px rgba(0,0,0,.25);
        opacity: 0; transition: opacity .2s; pointer-events: none; white-space: nowrap;
      }
      #toast.show { opacity: .95; }
      @keyframes pop { from { transform: scale(.85); opacity: 0; } to { transform: scale(1); opacity: 1; } }
    </style>
    <button id="add" title="加入拾句篮子">＋ 拾句 <kbd>${KEY_LABEL}</kbd></button>
    <div id="toast"></div>`;
  document.documentElement.appendChild(host);
  const addBtn = ui.getElementById("add");
  const toastEl = ui.getElementById("toast");

  // ---------- 选区 ----------
  function currentSelection() {
    const sel = window.getSelection();
    if (!sel || sel.rangeCount === 0 || sel.isCollapsed) return null;
    const text = sel.toString().trim();
    if (text.length < 2) return null;
    const range = sel.getRangeAt(0);
    if (inEditable(range.commonAncestorContainer)) return null; // 输入框里的选中不管
    return { text, range };
  }

  function inEditable(node) {
    const el = node && (node.nodeType === 1 ? node : node.parentElement);
    return !!(el && el.closest('input, textarea, [contenteditable=""], [contenteditable="true"]'));
  }

  function showButton() {
    const s = currentSelection();
    if (!s) return hideButton();
    const rects = s.range.getClientRects();
    const r = rects.length ? rects[rects.length - 1] : s.range.getBoundingClientRect();
    addBtn.style.display = "flex";
    const w = addBtn.offsetWidth || 90;
    let left = Math.min(r.right + 6, window.innerWidth - w - 8);
    let top = r.bottom + 8;
    if (top > window.innerHeight - 40) top = r.top - 36;
    addBtn.style.left = Math.max(8, left) + "px";
    addBtn.style.top = Math.max(8, top) + "px";
  }

  function hideButton() { addBtn.style.display = "none"; }

  document.addEventListener("mouseup", (e) => {
    if (e.composedPath().includes(host)) return;
    setTimeout(showButton, 10);
  }, true);
  document.addEventListener("keyup", (e) => { if (e.shiftKey) setTimeout(showButton, 10); }, true);
  document.addEventListener("selectionchange", () => {
    const sel = window.getSelection();
    if (!sel || sel.isCollapsed) hideButton();
  });
  window.addEventListener("scroll", hideButton, true);

  addBtn.addEventListener("mousedown", (e) => e.preventDefault()); // 点按钮时不让选区消失
  addBtn.addEventListener("click", () => capture());

  // 快捷键：有选中文字时按 ⌥S / Alt+S（在输入框里打字不受影响）
  window.addEventListener("keydown", (e) => {
    if (!e.altKey || e.ctrlKey || e.metaKey || e.code !== "KeyS") return;
    const s = currentSelection();
    if (!s) return;
    e.preventDefault();
    e.stopPropagation();
    capture(s);
  }, true);

  // ---------- 收录 ----------
  async function capture(s = currentSelection()) {
    hideButton();
    if (!s) return;
    try {
      const { snippets: list = [] } = await chrome.storage.local.get("snippets");
      const key = urlKey(location.href);
      if (list.some((x) => urlKey(x.url) === key && norm(x.original || x.text) === norm(s.text))) {
        toast("这段已经收过了");
        return;
      }
      const snip = {
        id: Date.now().toString(36) + Math.random().toString(36).slice(2, 7),
        text: s.text,
        original: s.text,
        title: cleanTitle(document.title),
        url: location.href,
        source: location.hostname,
        createdAt: new Date().toISOString()
      };
      list.push(snip);
      const range = s.range.cloneRange();
      liveRanges.set(snip.id, range);
      if (highlight) highlight.add(range); // 立刻高亮，不等存储
      await chrome.storage.local.set({ snippets: list });
      window.getSelection().removeAllRanges();
      toast(`已收进篮子 · 共 ${list.length} 条`);
    } catch (e) {
      toast("扩展刚更新过，请刷新这个页面");
    }
  }

  // ---------- 重新找到已收摘录的位置并高亮（刷新页面、换对话后也能恢复） ----------
  let scanTimer = null;
  function scheduleScan(ms = 500) {
    clearTimeout(scanTimer);
    scanTimer = setTimeout(scan, ms);
  }

  function mine() {
    const key = urlKey(location.href);
    return snippets.filter((s) => urlKey(s.url) === key);
  }

  function scan() {
    if (!highlight) return;
    const list = mine();
    highlight.clear();
    if (!list.length) return;
    let index = null;
    for (const s of list) {
      let r = liveRanges.get(s.id);
      if (!(r && !r.collapsed && r.startContainer.isConnected && r.endContainer.isConnected)) {
        index = index || buildIndex();
        r = findRange(index, s.original || s.text);
      }
      if (r) highlight.add(r);
    }
  }

  // 把页面上所有可见文字（去掉空白）拼成一个长字符串，并记住每个字符来自哪个节点
  function buildIndex() {
    const chars = [], nodes = [], offs = [];
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, {
      acceptNode(n) {
        const p = n.parentElement;
        if (!p || p.closest('script, style, noscript, textarea, input, [contenteditable="true"]')) {
          return NodeFilter.FILTER_REJECT;
        }
        return NodeFilter.FILTER_ACCEPT;
      }
    });
    let n;
    while ((n = walker.nextNode())) {
      const t = n.nodeValue;
      for (let i = 0; i < t.length; i++) {
        const c = t[i];
        if (c === " " || c === "\n" || c === "\t" || c === "\r" || c === "\u00a0" || /\s/.test(c)) continue;
        chars.push(c); nodes.push(n); offs.push(i);
      }
    }
    return { str: chars.join(""), nodes, offs };
  }

  function findRange(index, text) {
    const q = norm(text);
    if (!q) return null;
    const i = index.str.indexOf(q);
    if (i < 0) return null;
    const j = i + q.length - 1;
    try {
      const r = document.createRange();
      r.setStart(index.nodes[i], index.offs[i]);
      r.setEnd(index.nodes[j], index.offs[j] + 1);
      return r;
    } catch (e) {
      return null;
    }
  }

  async function loadSnippets() {
    try {
      const r = await chrome.storage.local.get("snippets");
      snippets = r.snippets || [];
    } catch (e) { snippets = []; }
  }

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== "local" || !changes.snippets) return;
    snippets = changes.snippets.newValue || [];
    const ids = new Set(snippets.map((s) => s.id));
    for (const id of liveRanges.keys()) if (!ids.has(id)) liveRanges.delete(id);
    scheduleScan(30);
  });

  // Claude 的回答是逐字出现、页面不刷新就换对话的，所以要盯着页面变化
  new MutationObserver(() => { if (mine().length) scheduleScan(700); })
    .observe(document.body, { childList: true, subtree: true, characterData: true });

  let lastUrl = location.href;
  setInterval(() => {
    if (location.href !== lastUrl) {
      lastUrl = location.href;
      hideButton();
      scheduleScan(300);
    }
  }, 800);

  // ---------- 小工具 ----------
  function norm(t) { return (t || "").replace(/\s+/g, ""); }
  function urlKey(u) {
    try { const x = new URL(u); return x.origin + x.pathname.replace(/\/$/, ""); } catch (e) { return u || ""; }
  }
  function cleanTitle(t) { return (t || "").replace(/\s*[-|–]\s*(Claude|ChatGPT|Gemini)\s*$/i, "").trim(); }
  let toastTimer = null;
  function toast(msg, ms = 1800) {
    toastEl.textContent = msg;
    toastEl.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.classList.remove("show"), ms);
  }

  // ---------- 启动 ----------
  loadSnippets().then(() => scheduleScan(300));
})();
