// 拾句 Gleaner — 后台脚本 (service worker)
// 负责：右键菜单和全局快捷键（给 AI 网站以外的网页用）、图标上的数字

const MENU_ID = "gleaner-add";

chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.create({
    id: MENU_ID,
    title: "加入拾句篮子",
    contexts: ["selection"]
  });
  chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => {});
  updateBadge();
});

chrome.runtime.onStartup.addListener(updateBadge);

// 右键菜单（任何网页）
chrome.contextMenus.onClicked.addListener((info, tab) => {
  if (info.menuItemId !== MENU_ID || !tab) return;
  addFromTab(tab, info.selectionText);
});

// 全局快捷键 Alt+Shift+S（任何网页）
chrome.commands.onCommand.addListener((command, tab) => {
  if (command !== "add-selection" || !tab) return;
  addFromTab(tab, "");
});

async function addFromTab(tab, fallbackText) {
  let text = "";
  try {
    const [res] = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: () => window.getSelection().toString()
    });
    text = (res && res.result) || "";
  } catch (e) { /* chrome:// 等页面不允许 */ }
  if (!text.trim()) text = fallbackText || "";
  text = text.trim();
  if (!text) return;

  let source = "";
  try { source = new URL(tab.url).hostname; } catch (e) {}

  const { snippets = [] } = await chrome.storage.local.get("snippets");
  snippets.push({
    id: Date.now().toString(36) + Math.random().toString(36).slice(2, 7),
    text,
    original: text,
    title: (tab.title || "").replace(/\s*[-|–]\s*(Claude|ChatGPT|Gemini)\s*$/i, "").trim(),
    url: tab.url || "",
    source,
    createdAt: new Date().toISOString()
  });
  await chrome.storage.local.set({ snippets });
  flashBadge();
}

// 图标上显示篮子里的条数
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === "local" && changes.snippets) {
    const prev = (changes.snippets.oldValue || []).length;
    const now = (changes.snippets.newValue || []).length;
    if (now > prev) flashBadge(); else updateBadge();
  }
});

async function updateBadge() {
  const { snippets = [] } = await chrome.storage.local.get("snippets");
  chrome.action.setBadgeBackgroundColor({ color: "#C2410C" });
  chrome.action.setBadgeText({ text: snippets.length ? String(snippets.length) : "" });
}

async function flashBadge() {
  const { snippets = [] } = await chrome.storage.local.get("snippets");
  chrome.action.setBadgeBackgroundColor({ color: "#15803D" });
  chrome.action.setBadgeText({ text: String(snippets.length) });
  setTimeout(updateBadge, 900);
}
