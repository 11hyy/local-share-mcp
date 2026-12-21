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
  <img alt="Version" src="https://img.shields.io/badge/version-3.0.0-22c58b?style=flat-square" />
  <img alt="GUI" src="https://img.shields.io/badge/UI-Native%20WPF-7c3aed?style=flat-square" />
  <img alt="Auth" src="https://img.shields.io/badge/OAuth%202.1-PKCE%20S256-f0a429?style=flat-square" />
  <img alt="License" src="https://img.shields.io/badge/license-MIT-8b97a8?style=flat-square" />
</p>

---

<a id="中文说明"></a>

## 这是什么？

**Local Share MCP v3.0.0** 是一个**专门面向 Google Gemini 桌面版自定义 MCP 连接器**打造的**原生 Windows 桌面应用程序**（单一 `LocalShareMCP.exe`，不使用网页端）。

双击启动后，程序会自动完成所有配置：

1. **自动配置 Cloudflare 环境**：若本机未安装 `cloudflared.exe`，自动从官方 GitHub Releases 下载并缓存到 `%APPDATA%\local-share-mcp\bin\cloudflared.exe`（显示实时进度与网速，自动兼容系统代理；下载失败时自动回退 OpenSSH `localhost.run`）。
2. **自动启动本地 MCP + OAuth 2.1 服务**（完全隐藏在后台，不弹黑框、不弹浏览器）。
3. **自动建立公网 HTTPS 隧道**（默认 `--protocol http2`，兼容本地代理环境）。
4. **直白亮眼的两步卡片**：主界面只突出 Gemini 必需的 **2 个输入**：
   - **第 1 步 · 连接地址（URL）** — 亮蓝大卡片 + 一键 **`复制地址`**
   - **第 2 步 · 授权口令（Passcode）** — 亮琥珀大卡片 + 显示/隐藏 + 一键 **`复制口令`**
   - 底部仅保留 **共享文件夹选择** 与 **允许写入文件开关**；其余高级设置（重新下载 CF、固定域名、重置口令、吊销授权、写入 Antigravity 配置、运行日志）收在默认折叠的「更多设置 / 日志」中。
5. **系统托盘常驻**：点关闭按钮自动最小化到右下角托盘继续服务；右键托盘可快速复制地址/口令、重启隧道或彻底退出（退出时通过 Windows Job Object 自动清理全部子进程）。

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

**Local Share MCP v3.0.0** is a **native Windows desktop app** (`LocalShareMCP.exe`, no browser UI required) **dedicated to connecting Google Gemini Desktop custom MCP connectors** to a sandboxed folder on your PC.

Just double-click and go:

1. **Auto-configures Cloudflare** — if `cloudflared.exe` is missing, automatically downloads the official binary from Cloudflare GitHub Releases to `%APPDATA%\local-share-mcp\bin\cloudflared.exe` with live progress & speed (respects Windows system proxy; falls back to OpenSSH `localhost.run` if unavailable).
2. **Starts hidden local MCP + OAuth 2.1 backend** (no console window, no browser tab).
3. **Opens a public HTTPS tunnel automatically** using `--protocol http2` for reliable connectivity behind HTTP proxies.
4. **Simple, bright, Gemini-first UI** — puts only the **2 required Gemini inputs** front and center:
   - **Step 1 · MCP URL** — bright cerulean card + one-click **Copy URL**
   - **Step 2 · Passcode** — bright amber card + show/hide + one-click **Copy Passcode**
   - One compact bottom strip for the shared folder picker and live read/write toggle. Everything else (CF status/redownload, fixed domain, regenerate token, revoke OAuth, Antigravity config helper, logs) lives neatly inside the collapsed **More Settings / Logs** drawer.
5. **System tray & clean shutdown** — closing hides to tray; exiting terminates all child processes via a Win32 Job Object.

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
