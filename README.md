# 拾句 Gleaner

> 在 AI 对话里只挑你想要的句子，改成你自己的话，再一键整理成一篇能直接用的长文。

和 AI 聊完一大段，真正想留下的往往只有几句。拾句是一个 Chrome 扩展：选中就收，收的地方自动高亮，侧边栏里直接改写、排序，最后交给你电脑上的 **Claude Code** 整理成一篇连贯的文章，复制进笔记就能用。

- **不需要 API Key，不额外花钱**：整理用的是你本机已登录的 Claude Code，走你自己的 Claude 订阅额度
- **不会弄乱聊天列表**：不新开对话，不保存会话
- **数据留在本地**：摘录和整理稿只存在你的 Chrome 里

<p align="center">
  <img src="docs/capture.png" width="62%" alt="在对话里选中文字，点「＋ 拾句」收录；收过的句子会高亮">
</p>
<p align="center">
  <img src="docs/panel-snippets.png" width="36%" alt="摘录：直接改写、显示原文、排序">
  &nbsp;
  <img src="docs/panel-draft.png" width="36%" alt="整理稿：在侧边栏里直接生成">
</p>

## 功能

| | |
|---|---|
| **顺手收录** | 选中文字后点浮出的「＋ 拾句」，或按 `⌥S`（Windows / Linux 为 `Alt+S`）。其他网页可以用右键菜单或 `⌥⇧S` |
| **页面高亮** | 收过的句子在原页面上高亮，刷新或切换对话回来也能恢复 |
| **直接改写** | 摘录卡片的正文就是编辑框，自动保存；「显示原文」可以对照查看、一键恢复 |
| **排序即结构** | 用 ↑ ↓ 调整顺序，整理时按这个顺序组织文章 |
| **侧边栏整理** | 「整理成长文」后边写边显示，可以中途停止；整理稿可以直接改，也能恢复上一版 |
| **纯正文导出** | 「复制」和「下载 .md」只输出正文，不带来源和时间戳 |
| **自定义风格** | 在 ⚙ 设置里修改「整理要求」，比如“写成第一人称手记口吻” |

浮动按钮和快捷键默认在这些网站上生效：claude.ai、ChatGPT、Gemini、DeepSeek、豆包、Kimi。要加其他网站，改 `manifest.json` 里的 `matches`。

## 安装

### 前提
- Chrome（或 Edge、Brave 等 Chromium 内核的浏览器）
- 已安装并登录的 [Claude Code](https://docs.claude.com/en/docs/claude-code)：在终端里运行 `claude` 能正常使用即可
- macOS 或 Linux（Windows 暂不支持本地连接，见下文）

### 1. 加载扩展
1. 下载或 `git clone` 本仓库，放在一个固定位置
2. 打开 `chrome://extensions`，开启右上角的 **开发者模式 (Developer mode)**
3. 点「加载已解压的扩展程序 (Load unpacked)」，选择仓库文件夹
4. 刷新已经打开的 AI 对话页面

### 2. 安装本地连接（只需一次）
```bash
bash install.sh
```
脚本会依次：找到 `claude` 和 `python3`，把一个很小的转接程序放进 `~/.gleaner`，在浏览器里登记它（只允许拾句扩展调用），最后让 Claude Code 回复一句话，确认可以使用。

如果提示登录过期，运行 `claude auth login` 重新登录，再执行一次 `bash install.sh`。

卸载：`bash install.sh --uninstall`

## 工作原理

```
网页（选中文字）
   │  content.js：浮动按钮 / 快捷键 / 高亮
   ▼
chrome.storage.local（摘录、整理稿，只在本机）
   │
侧边栏 sidepanel ──「整理成长文」──► Native Messaging
                                        │
                                ~/.gleaner/gleaner_host.py
                                        │
                     claude -p（关闭所有工具，不保存会话）
                                        │
侧边栏「整理稿」◄────── 逐段返回 ────────┘
```

Chrome 扩展运行在沙盒里，不能直接启动本机程序。拾句用 Chrome 官方的 [Native Messaging](https://developer.chrome.com/docs/extensions/develop/concepts/native-messaging) 连接一个本地转接程序，再由它调用 Claude Code 的非交互模式。

## 隐私与安全

- 摘录、整理稿和设置只存在本机 Chrome（`chrome.storage.local`），不会上传到任何第三方服务器
- 整理时，片段只交给你本机的 Claude Code，由它按你自己的账号发给 Claude
- 调用参数是 `--tools ""`：Claude Code 不能读写文件、不能执行命令，只负责生成文字；同时使用 `--no-session-persistence`，不保存会话
- 本地连接只接受拾句扩展的调用（`allowed_origins` 限定了扩展 ID），网页本身无法直接调用它

## 常见问题

**Claude 桌面 App 里能用吗？**
不能。Chrome 扩展只在浏览器里生效，请在 Chrome 里打开 claude.ai 使用，对话和 App 是同步的。

**会消耗我的 Claude 额度吗？**
会。整理和平时聊天共用同一个订阅额度，每整理一次大致相当于一次普通对话。

**Windows 呢？**
扩展本身可以在 Windows 上用（收录、高亮、改写、复制都正常），只是整理功能需要的本地连接安装脚本目前只支持 macOS 和 Linux。欢迎 PR。

**升级以后数据还在吗？**
在。把新文件覆盖进同一个文件夹，再到 `chrome://extensions` 点刷新 ↻ 就行。不要「移除」扩展，移除会一起删除数据。

## 路线图

- [ ] 拖拽排序
- [ ] 只勾选部分摘录去整理
- [ ] 多个主题箱
- [ ] Windows 本地连接
- [ ] 可选接入其他本地 agent（如 Codex CLI）

## 项目结构

```
manifest.json            扩展配置（固定了扩展 ID，供本地连接识别）
content.js / .css        网页内：浮动按钮、快捷键、高亮
background.js            右键菜单、图标上的条数
sidepanel.html/.css/.js  侧边栏：摘录、整理稿、设置
host/gleaner_host.py     本地连接（只用 Python 标准库）
install.sh               安装 / 卸载本地连接
icons/                   扩展图标
tools/draw_icons.py      图标源文件（矢量绘制，可改颜色和造型后重新生成）
```

## English

**Gleaner** is a Chrome extension for collecting the sentences you actually care about from AI chats. Select text and press `⌥S` (or click the floating button); the passage is highlighted on the page and added to a side-panel basket. Edit each snippet in place, reorder them, then hit **整理成长文** to have your local **Claude Code** turn them into one coherent article, streamed into the side panel. No API key needed: it runs `claude -p` through Chrome Native Messaging with all tools disabled and no session saved. Data stays in local Chrome storage. Setup: load the folder as an unpacked extension, then run `bash install.sh` (macOS / Linux).

## 许可证

[MIT](LICENSE)

本项目与 Anthropic 无关，不是官方产品。Claude 和 Claude Code 是 Anthropic 的产品。
