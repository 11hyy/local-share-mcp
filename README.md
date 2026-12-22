# Local Share MCP

<p align="center">
  <b>专为 Google Gemini 自定义 MCP 打造的原生桌面连接器</b><br/>
  <b>Native Windows Desktop App Dedicated to Google Gemini Custom MCP</b><br/>
  双击即用单文件 <code>LocalShareMCP.exe</code> · 启动自动配置 Cloudflare · 无需浏览器 · OAuth 2.1 + 沙箱保护
</p>

<p align="center">
  <a href="#中文说明">中文</a> · <a href="#english">English</a>
</p>

<p align="center">
  <img alt="Platform" src="https://img.shields.io/badge/platform-Windows%2010%2F11%20x64-0078d4?style=flat-square" />
  <img alt="Version" src="https://img.shields.io/badge/version-4.0.0-22c58b?style=flat-square" />
  <img alt="GUI" src="https://img.shields.io/badge/UI-React%20%2B%20Motion%20%2B%20WebView2-7c3aed?style=flat-square" />
  <img alt="Auth" src="https://img.shields.io/badge/OAuth%202.1-PKCE%20S256-f0a429?style=flat-square" />
  <img alt="License" src="https://img.shields.io/badge/license-MIT-8b97a8?style=flat-square" />
</p>

---

<a id="中文说明"></a>

## 这是什么？

**Local Share MCP v4.0.0** 是一个**专门面向 Google Gemini 桌面版自定义 MCP 连接器**打造的**独立 Windows 桌面应用**（单一 `LocalShareMCP.exe`：内嵌 **React 19 + Tailwind CSS v4 + Motion + Libraries.dev + Motion Primitives** 全量离线动效前端，通过 **WebView2** 原生桌面窗口承载，缺失 WebView2 时自动回退内置 WPF 界面，零浏览器标签、零 CDN）。

### 视觉与动效来源（全部 MIT 开源 / 本地打包）
- **[Libraries.dev](https://github.com/Jakubantalik/Libraries.dev)**：`border-beam`（流光边框卡片）、`thinking-orbs`（AI 状态点阵呼吸球）
- **[Motion Primitives](https://github.com/ibelick/motion-primitives)**：`TextScramble`、`Magnetic`、`AnimatedBackground`、`GlowEffect` 等微交互原语
- **`motion`**（弹性 `layoutId` 滑块、页面过渡与卡片入场）+ **`React Bits`** 风格极光网格与光标聚光卡片
- **`web-ui/components.json`** 已预配置 `@react-bits` / `@cult-ui` / `@animate-ui` shadcn registries，方便二次开发扩展

双击启动后，程序采用 **双阶段 Harness 体验**：

1. **连接入口页（直白亮眼）**：
   - 自动检测并下载官方 `cloudflared.exe`（缓存至 `%APPDATA%\local-share-mcp\bin\cloudflared.exe`，显示实时进度与网速，自动兼容系统代理；失败时自动回退 OpenSSH `localhost.run`）。
   - 自动启动隐藏的本地 MCP + OAuth 2.1 核心并建立公网 HTTPS 隧道（默认 `--protocol http2`）。
   - 突出展示 Gemini 必需的 2 个流光大卡片：**第 1 步 · 连接地址（`复制地址`）**、**第 2 步 · 授权口令（`复制口令`）**。
2. **类 Harness / Codex 完整 6 视图工作台（连入 Gemini 后自动进入，也可手动点击进入）**：
   - **工作台**：左栏任务切换自动挂载目录并自动赋予读写权限；中栏实时活动流、防呆锁与悬浮指令框；右栏实时文件预览与 9 工具权限矩阵。
   - **共享文件**：完整沙箱文件浏览器、搜索、新建/重命名/删除与等宽在线编辑器（CRLF 归一化防误报）。
   - **OAuth 授权**：已注册客户端列表、脱敏 Access/Refresh 令牌与 TTL 倒计时、单条或全部吊销。
   - **工具调试**：9 个 MCP 工具交互式 JSON-RPC 测试台。
   - **接入与自检**：每任务 `/t/<taskId>/mcp` 硬隔离链接表、Antigravity 一键写入、`.bat/.ps1` 脚本生成、一键连接自检（`/api/diagnostics`）。
   - **日志与设置**：双源实时日志、Cloudflare 环境更新/重新下载、固定域名、口令重置与安全关闭。

---

## 环境要求

- **直接运行 `LocalShareMCP.exe`**：Windows 10 / 11（x64，系统自带 .NET Framework 4.8）。**无需安装 Node.js、无需预装 `cloudflared`、无需浏览器。**
- **从源码构建**：Windows 10 / 11（x64）+ Node.js 22+ 与 `npm`（调用系统自带 `csc.exe` 编译 WPF 原生界面并内嵌 Node SEA 核心）。

---

## 快速开始

1. 从 [Releases](https://github.com/11hyy/local-share-mcp/releases) 下载 **`LocalShareMCP.exe`**。
2. **直接双击运行**，等待 3~10 秒（首次使用会自动下载一次官方 `cloudflared.exe`）：
   - 顶部状态变成绿色 **`● 已就绪 · 可以连接到 Gemini`** 后：
3. 点击 **第 1 步「复制地址」** → 打开 Gemini 桌面版 → 添加自定义 MCP 连接器 → 粘贴 URL → 下一步。
4. 在弹出的 OAuth 授权页，点击 **第 2 步「复制口令」** 粘贴进去（注意不是 Google 账号密码）→ 点击 **允许连接** 即可。

> **提示**：
> - 免费 Cloudflare 临时隧道重启后 URL 会变更，重新复制粘贴到 Gemini 即可；需要长期固定地址时，可在「更多设置 / 日志」里填入固定 HTTPS 域名。
> - 因 Node SEA 核心未做代码签名，Windows SmartScreen 首次运行可能弹窗提示；核对 `.sha256` 一致后选择「仍要运行」即可。

---

## 核心能力与安全设计

- **OAuth 2.1（Gemini 专用）**：RFC 9728 受保护资源元数据、RFC 8414 授权服务器元数据、RFC 7591 动态客户端注册、授权码 + PKCE（S256）、`refresh_token` 轮换（access 1h / refresh 30d）、吊销并持久化到 `oauth-state.json`。
- **双层防窜目录隔离（v3.2.0 新增）**：
  - **每任务专属硬隔离 URL（`/t/<taskId>/mcp`）**：在工作台点「复制专属 URL」，将不同对话分别绑定到不同任务的专属连接器，即使并发操作或切换任务也**绝不窜目录**；支持 RFC 9728 子路径元数据发现。
  - **全局 `/mcp` 任务代次防呆锁（`taskEpoch` + `Mcp-Session-Id`）**：切换目录后会自动推进 `epoch`；旧会话若未先调用 `shared_info` / `list_files` 重新确认目录就直接写入，会被安全拦截并返回引导提示。也支持可选 `expected_epoch` 校验。
- **连接自检（参考 `anthropics/claude-ai-mcp`）**：设置弹窗内置「连接自检」按钮，一键检测本地与公网 HTTPS 协议头、RFC 9728 元数据、`401 WWW-Authenticate` 质询及 WAF/502 异常，兼容 Google Gemini 桌面版与 `claude.ai` 自定义连接器。
- **路径沙箱**：每次读写均通过 `path.resolve` + `fs.realpathSync` 双重校验，阻止 `..` 穿越与符号链接/联接逃逸，禁止删除根目录。
- **9 个 MCP 工具**（默认只读，界面一键热切换读写）：
  - 只读：`shared_info`、`list_files`、`read_text_file`、`file_info`、`find_files`
  - 读写：`write_text_file`、`make_directory`、`move_file`、`delete_file`
- **双端口隔离**：公网隧道仅转发 `127.0.0.1:3000/mcp`；内部控制 IPC 仅绑本机回环并校验随机 `X-Admin-Token` 与代理头拦截。
- **附带兼容**：展开「更多设置 / 日志」仍可一键写入 Antigravity 的 `mcp_config.json` 做本机 Bearer 调试；旧版 CLI/Web 参数（如 `local-share-mcp-core.exe --port 3000`）仍保留。

---

## 从源码构建

```powershell
git clone https://github.com/11hyy/local-share-mcp.git
cd local-share-mcp
npm install
npm run build
# 或一键脚本：.\build.ps1
# 产物：dist\LocalShareMCP.exe（单文件原生桌面程序）
```

推送 `v*` 标签会自动触发 GitHub Actions（`windows-latest`）构建并发布 `LocalShareMCP.exe` 与 `.sha256` 校验文件。

---

## 常见问题

- **首次启动下载 Cloudflare 较慢或失败**：程序会自动遵循 Windows 系统代理和 `HTTPS_PROXY` 环境变量；若仍失败会自动回退到 Windows 内置 OpenSSH `localhost.run` 通道，也可在「更多设置 / 日志」点「重新下载 CF」重试或手动放入 `%APPDATA%\local-share-mcp\bin\cloudflared.exe`。
- **Gemini 授权页提示口令不正确**：请输入窗口「第 2 步」里的访问口令（保存在 `%APPDATA%\local-share-mcp\token.txt`），不是 Google 密码。
- **提示端口或隧道连接异常**：点击右上角「重启隧道」或在「更多设置 / 日志」查看实时日志。

---

<a id="english"></a>

## English

**Local Share MCP v4.0.0** is a **standalone Windows Harness-style desktop app** (`LocalShareMCP.exe`) powered by an offline **React 19 + Tailwind CSS v4 + Motion + Libraries.dev (`border-beam`, `thinking-orbs`) + Motion Primitives** UI hosted inside **WebView2** (with automatic fallback to pure WPF if WebView2 Runtime is missing).

- **All 6 complete Harness views**: Connect Launchpad (auto Cloudflare setup + glowing BorderBeam URL/Passcode cards + auto-transition on Gemini connect), Workspace (task auto-mount & auto-permissions, live timeline, right file tree & tool matrix), Files (full CRUD editor), OAuth 2.1 Management, Tool Playground, Connect & Diagnostics (`/api/diagnostics` + per-task `/t/<taskId>/mcp` URLs), and Logs & Settings.
- **No browser tabs, no external CDNs**: everything is bundled into one portable Windows executable.

Key additions in **v3.2.0** (aligned with the `modelcontextprotocol` Streamable HTTP spec, `anthropics/claude-ai-mcp`, and `cloudflare/workers-oauth-provider`):

- **Hard-isolated per-task endpoints (`/t/<taskId>/mcp`)** with sub-path RFC 9728 metadata so concurrent conversations never mix folders or permissions.
- **Task-epoch write guard (`taskEpoch` + `Mcp-Session-Id`)** on the global `/mcp` endpoint: after switching tasks, stale sessions are blocked from blind writes until they call `shared_info` or `list_files` (also supports optional `expected_epoch`).
- **One-click connection diagnostics (`/api/diagnostics`)** validating local/public HTTPS scheme, RFC 9728 discovery, `401 WWW-Authenticate` challenges, and WAF/502 errors.

It features a **2-stage desktop workflow**:

1. **Bright Connect Entry** — auto-downloads official `cloudflared.exe` when missing (with live progress & proxy support; falls back to OpenSSH `localhost.run`), starts the hidden MCP + OAuth 2.1 backend and HTTP/2 tunnel, and highlights only the **2 required Gemini inputs** (**Step 1 · Copy URL** and **Step 2 · Copy Passcode**).
2. **3-Pane Harness / Codex-style Task Workspace** — automatically opens once Gemini connects (or click to enter anytime):
   - **Left rail (Tasks)** — create folder-scoped tasks persisted in `tasks.json`. **Switching to a task automatically mounts its directory and grants file read/write permissions (9/9 tools)**; switching to **Standby Read-Only** tightens back to 5 read-only tools.
   - **Center (Live Activity Timeline)** — filterable cards for every read, write, OAuth, and task-switch event, plus a one-click **Copy Task Prompt for Gemini** dock.
   - **Right (Task Files & Tool Matrix)** — live folder browser with inline text preview and a 9-tool permission snapshot.
3. **System tray & clean shutdown** — closing hides to tray; exiting terminates all child processes via a Win32 Job Object.

### Requirements

- **Running `LocalShareMCP.exe`**: Windows 10/11 (x64). No Node.js, no pre-installed `cloudflared`, no browser needed.
- **Building from source**: Windows 10/11 (x64), Node.js 22+, and `npm` (uses built-in .NET Framework `csc.exe` to compile the WPF desktop shell and embed the Node SEA core).

### Build & Release

```powershell
git clone https://github.com/11hyy/local-share-mcp.git
cd local-share-mcp
npm install
npm run build
# Output: dist\LocalShareMCP.exe
```

Pushing a `v*` tag triggers `.github/workflows/release.yml` on `windows-latest` to build and attach `LocalShareMCP.exe` and `LocalShareMCP.exe.sha256` to GitHub Releases.

---

## License

[MIT](./LICENSE)
