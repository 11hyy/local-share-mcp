# Local Share MCP

<p align="center">
  <b>专为 Google Gemini 自定义 MCP 打造的本地连接器</b><br/>
  <b>Dedicated to Google Gemini Custom MCP Connectors</b><br/>
  单文件 Windows <code>.exe</code> · OAuth 2.1 + PKCE S256 · 内置公网隧道 · 沙箱目录保护与离线 Web 控制台
</p>

<p align="center">
  <a href="#中文说明">中文</a> · <a href="#english">English</a>
</p>

<p align="center">
  <img alt="Platform" src="https://img.shields.io/badge/platform-Windows%20x64-0078d4?style=flat-square" />
  <img alt="Version" src="https://img.shields.io/badge/version-2.0.0-22c58b?style=flat-square" />
  <img alt="Protocol" src="https://img.shields.io/badge/MCP-Streamable%20HTTP-3b9eff?style=flat-square" />
  <img alt="Auth" src="https://img.shields.io/badge/OAuth%202.1-PKCE%20S256-f0a429?style=flat-square" />
  <img alt="License" src="https://img.shields.io/badge/license-MIT-8b97a8?style=flat-square" />
</p>

---

<a id="中文说明"></a>

## 这是什么？

**Local Share MCP** 是一个**专门面向 Google Gemini（桌面版自定义 MCP 连接器）**打造的独立 Windows 单文件程序（基于 Node.js SEA）。针对 Gemini 自定义 MCP 强制要求公网 HTTPS 与标准 OAuth 2.1 授权的特性，它将你电脑上指定的一个文件夹封装成开箱即用的 MCP 服务，并提供仅本机可访问的离线 **Web 管理控制台**：

- **Google Gemini 桌面版（核心场景）**：从云端发起自定义 MCP 连接器，通过内置公网隧道 + OAuth 2.1（PKCE S256）授权安全访问本机目录。
- **附带本机调试兼容**：也可使用静态 Bearer Token 在本机直连（如 Antigravity 或 `curl`），方便本地排查与测试。

---

## 架构与原理

```mermaid
flowchart LR
  Gemini["Gemini 桌面版<br/>(云端自定义连接器)"] -->|HTTPS + OAuth 2.1| Tunnel["公网隧道<br/>cloudflared / localhost.run"]
  Tunnel -->|转发到本地| MCP["MCP 服务<br/>127.0.0.1:3000/mcp"]
  AGY["Antigravity / curl<br/>(本机直连)"] -->|HTTP + Bearer Token| MCP
  MCP --> Sandbox["路径沙箱<br/>resolve + realpath"]
  Sandbox --> Folder["共享目录"]
  Browser["浏览器控制台<br/>127.0.0.1:3001/"] -.->|仅本机回环 + X-Admin-Token| Admin["Admin 服务<br/>(绝不经隧道暴露)"]
  Admin -.->|热切换 / 启停 / 调试| MCP
```

- **双端口物理隔离**：
  - `127.0.0.1:3000/mcp`：唯一允许通过隧道对外暴露的端口，只提供 `/health`、OAuth 2.1 端点与 `/mcp`，无任何管理路由。
  - `127.0.0.1:3001/`：管理控制台端口，拒绝非回环来源与代理头（`CF-Connecting-IP`、`X-Forwarded-*`），校验 `Host`/`Origin`，并使用进程级随机 `X-Admin-Token` + `HttpOnly; SameSite=Strict` Cookie 防护 CSRF。
- **双模式鉴权**：
  - **OAuth 2.1**（满足 Gemini 要求）：RFC 9728 受保护资源元数据、RFC 8414 授权服务器元数据、RFC 7591 动态客户端注册、授权码 + PKCE（S256）、`refresh_token` 自动续期（access 1 小时 / refresh 30 天）、`/revoke` 吊销，授权状态落盘 `oauth-state.json`。
  - **静态 Bearer Token**：供 Antigravity 与 `curl` 本机直连调试。
- **路径沙箱**：每次访问均通过 `path.resolve` + `fs.realpathSync` 双重校验，拦截 `..` 穿越与符号链接/目录联接逃逸，禁止删除共享根目录。
- **单文件离线打包**：前后端静态资源全量内嵌进 `local-share-mcp.exe`，无需安装 Node.js 或联网加载任何 CDN。

---

## 运行环境要求

### 直接运行 `.exe`（普通用户）

| 项目 | 要求 |
|---|---|
| 操作系统 | **Windows 10 / 11（x64）** |
| Node.js / 运行库 | **无需安装**（已完整打入 `.exe` 内） |
| 权限 | 普通用户权限即可（数据保存在 `%APPDATA%\local-share-mcp`） |
| 浏览器 | 任意现代浏览器（打开 `http://127.0.0.1:3001/`） |
| 仅 Antigravity 本机使用 | 无需公网，纯本地即可运行 |
| 连接 Gemini 桌面版 | 需连接外网，并提供以下隧道之一：<br>• `cloudflared.exe`（推荐，放在 `.exe` 同级 `bin\`、上级 `bin\` 或 `PATH`）<br>• Windows 自带 OpenSSH `ssh.exe`（用于 `localhost.run` 自动回退） |

### 从源码开发 / 构建（开发者）

- **Node.js 22+**（Windows x64）与 `npm`

---

## 快速开始

### 1. 启动程序

双击 `local-share-mcp.exe` 即可同时启动 MCP 服务（`3000`）与管理控制台（`3001`），并自动在浏览器打开控制台。

也支持命令行启动：

```powershell
# 默认启动：只读 + 自动打开控制台
.\local-share-mcp.exe

# 自定义目录、开启读写并自动拉起公网隧道
.\local-share-mcp.exe --root D:\mcp-share --allow-write --tunnel

# 后台无弹窗启动
.\local-share-mcp.exe --root D:\mcp-share --allow-write --tunnel --no-open
```

### 2. 控制台功能一览

- **总览**：3 节点实时桥接拓扑图、运行时间/PID、请求与工具调用统计、隧道一键启停与手动固定域名、共享目录更换与打开、访问口令显隐/复制/重新生成、读写模式热切换（无需重启服务）、SSE 实时调用动态。
- **接入向导**：一键复制 Gemini 公网 URL、一键写入本机 Antigravity `mcp_config.json`（自动备份 `.bak` 并保留其他服务）、生成 cURL / CLI 命令以及 `.bat` / `.ps1` 启动脚本。
- **共享文件**：沙箱内目录浏览、文件名搜索、文本预览与在线编辑（支持追加保存、新建文件/目录、重命名/移动、删除，内置大文件截断提示与二进制保护）。
- **OAuth 授权**：查看已注册客户端、脱敏访问/刷新令牌及剩余有效期倒计时，支持单客户端/单令牌/全部吊销。
- **工具调试**：选择任意已启用工具并填写 JSON 参数，直接向本机 `/mcp` 发起真实 JSON-RPC 测试。
- **日志与设置**：双源（`server.log` + 隧道日志）有界尾部流、本机目录选择弹窗、读取上限与隧道默认值配置、安全关闭服务。

### 3. 连接 Google Gemini 桌面版

1. 在控制台「总览」页点击 **启动隧道**（优先使用 `cloudflared` `--protocol http2`；若被限流或未安装则自动回退 `localhost.run`）。
2. 复制生成的 `https://xxxx.../mcp` 地址。
3. 打开 Gemini 桌面版 → 添加自定义 MCP 连接器 → 粘贴该 HTTPS URL → 点击下一步。
4. 在弹出的 OAuth 授权确认页输入控制台显示的**访问口令**（位于 `%APPDATA%\local-share-mcp\token.txt`），点击 **允许连接**。

> 提示：免费临时隧道的地址在重启后或被服务商轮换时会变化；需要长期固定地址时，可使用 Cloudflare 命名隧道、`cpolar`、`ngrok` 等工具，并在控制台「手动固定域名」里填入地址。

### 4. 连接 Antigravity（本机直连）

1. 在控制台「接入向导」页点击 **一键写入 Antigravity 配置**（自动更新 `%USERPROFILE%\.gemini\config\mcp_config.json` 并备份旧文件）。
2. 在 Antigravity 界面打开 **Additional Options (...) → MCP Servers** 点击刷新（或新开对话/重启）。

手动配置示例：

```json
{
  "mcpServers": {
    "local-share": {
      "url": "http://127.0.0.1:3000/mcp",
      "headers": {
        "Authorization": "Bearer <你的 token.txt 口令>"
      }
    }
  }
}
```

---

## 内置 MCP 工具（共 9 个）

| 工具 | 权限 | 说明 |
|---|---|---|
| `shared_info` | 只读 | 返回共享目录根路径、是否只读、单次读取上限与当前启用工具 |
| `list_files` | 只读 | 列出目录内容（文件夹置顶，支持 `limit` 分页上限） |
| `read_text_file` | 只读 | 按 UTF-8 读取文本，支持 `max_bytes` 与 `offset` 分段读取 |
| `file_info` | 只读 | 获取大小、创建/修改时间、二进制检测与行数估算 |
| `find_files` | 只读 | 按文件名子串（不区分大小写）递归搜索 |
| `write_text_file` | 读写 | 创建、覆盖或追加 UTF-8 文本（自动建父目录） |
| `make_directory` | 读写 | 在共享目录内递归新建文件夹 |
| `move_file` | 读写 | 在共享目录内移动或重命名（目标不得已存在） |
| `delete_file` | 读写 | 删除文件或目录（支持 `recursive`，禁止删除根目录） |

> 默认只读；只有在控制台打开「读写模式」或启动时传入 `--allow-write` 才会暴露后 4 个写工具。

---

## 命令行参数与环境变量

| 参数 | 环境变量 | 说明 | 默认值 |
|---|---|---|---|
| `--port <n>` | `MCP_PORT` | MCP 监听端口（仅 `127.0.0.1`） | `3000` |
| `--admin-port <n>` | `MCP_ADMIN_PORT` | Web 控制台端口（仅 `127.0.0.1`） | `port + 1` |
| `--root <dir>` | `MCP_ROOT` | 共享目录路径 | `%USERPROFILE%\mcp-share` |
| `--data-dir <dir>` | `DATA_DIR` | 配置、口令、OAuth 状态与日志目录 | `%APPDATA%\local-share-mcp` |
| `--allow-write` / `--read-only` | `MCP_ALLOW_WRITE` | 开启（`1`）或强制关闭（`0`）写工具 | 只读 |
| `--tunnel` / `--no-tunnel` | `MCP_TUNNEL` | 启动时自动拉起公网隧道 | 关 |
| `--tunnel-provider <p>` | `MCP_TUNNEL_PROVIDER` | `auto` / `cloudflare` / `localhost.run` | `auto` |
| `--token <secret>` | `MCP_TOKEN` | 指定固定访问口令 | 读取/生成 `token.txt` |
| `--max-read <bytes>` | `MCP_MAX_READ` | 单次读文件字节上限（`1024 ~ 5000000`） | `400000` |
| `--no-open` / `--headless` | `MCP_NO_OPEN` | 启动时不自动打开浏览器 | 关 |

运行数据目录默认位于 `%APPDATA%\local-share-mcp`：

- `config.json`：控制台保存的持久化设置（支持自动忽略 UTF-8 BOM）
- `token.txt`：随机生成的访问口令
- `oauth-state.json`：已注册 OAuth 客户端与令牌（重启不丢）
- `server.log`：运行日志（控制台仅做有界尾部读取，避免大文件占内存）

---

## 从源码构建

```powershell
git clone https://github.com/11hyy/local-share-mcp.git
cd local-share-mcp
npm install
npm run build
# 或一键脚本：.\build.ps1
# 产物：dist\local-share-mcp.exe
```

打包流程：内嵌 `public/` 资源 → `esbuild` 输出 `dist/server.cjs` → `node --experimental-sea-config` 生成 SEA blob → `postject` 注入 `node.exe` 副本。

> `postject` 提示 `warning: The signature seems corrupted!` 属正常现象（修改了 `node.exe` 副本），不影响 Windows 运行。

推送 `v*` 标签会触发 `.github/workflows/release.yml`，在 `windows-latest` 上自动构建并将 `local-share-mcp.exe` 附件发布到 GitHub Releases。

---

## 常见问题排查（Troubleshooting）

### Gemini 自定义连接器连不上 / 授权超时 / 报 502
1. **检查隧道是否已断开或被限速**：
   - 免费版 `localhost.run` 高峰期可能出现 **每分钟延迟 60 秒**、约 10 分钟后自动轮换域名、以及闲置约 30 分钟后断开（`tunnel activity timeout`），打开老地址会显示 `No tunnel here`（502）。
   - 打开控制台「日志与设置 → 隧道日志」查看状态；如已断开，重新点击「启动隧道」，并把新 URL 更新到 Gemini 连接器里。
2. **优先使用 `cloudflared`（推荐）**：
   - 将 `cloudflared.exe` 放到 `local-share-mcp.exe` 同级 `bin\cloudflared.exe`。程序默认使用 `--protocol http2`，可兼容多数本地 HTTP 代理环境（比默认的 QUIC/UDP 更稳定）。
   - 若临时隧道仍遇 `429`，建议改用 Cloudflare 命名隧道、`cpolar` 或 `ngrok` 固定域名，填入控制台「手动固定域名」。
3. **口令不对**：授权页输入的口令是控制台显示的访问口令（即 `token.txt`），不是你的 Google 账号密码。
4. **重新生成口令后**：若勾选了「同时吊销所有 OAuth 令牌」，需要在 Gemini 中重新走一次 OAuth 授权，并在控制台点击「一键写入 Antigravity 配置」。

### Antigravity 没看到新增的 MCP 工具
- 切换读写模式或升级版本后，Antigravity 不会自动热更新工具列表。请在 **Additional Options (...) → MCP Servers** 手动刷新或重启。

### 启动时提示端口被占用
- 使用 `--port 3100 --admin-port 3101` 更换端口，或先关闭旧进程。

---

## 安全说明

- 访问口令等同共享目录钥匙，请勿泄露或提交到 Git 仓库。
- 开启公网隧道时，请仅共享必要的文件夹；不使用时点击控制台「安全关闭服务」或停止隧道。
- 本仓库 `.gitignore` 已默认排除 `token.txt`、`oauth-state.json`、`config.json`、`*.log`、`bin/`、`dist/`、`*.exe` 等敏感/大文件。

---

<a id="english"></a>

## English

**Local Share MCP** is a standalone Windows single-file `.exe` (built with Node.js SEA) **dedicated to connecting Google Gemini Desktop custom MCP connectors** to a sandboxed folder on your PC.

Because Gemini custom MCP connectors connect from the cloud and strictly require **public HTTPS + standard OAuth 2.1**, this app bundles everything into one executable with an offline local web console:

- **Dedicated OAuth 2.1 server** — RFC 9728 protected-resource metadata, RFC 8414 authorization-server metadata, RFC 7591 dynamic client registration, authorization code + PKCE (`S256`), `refresh_token` rotation (access 1h / refresh 30d), and revocation persisted in `oauth-state.json`.
- **Dual-port isolation** —
  - `127.0.0.1:3000/mcp`: the only port intended to be exposed via tunnel (OAuth 2.1 + stateless Streamable HTTP MCP; no admin routes).
  - `127.0.0.1:3001/`: loopback-only offline web console rejecting proxy headers (`CF-Connecting-IP`, `X-Forwarded-*`), validating `Host`/`Origin`, and enforcing a per-process `X-Admin-Token` + `HttpOnly; SameSite=Strict` cookie.
- **Built-in tunnel manager** — prefers `cloudflared` with `--protocol http2` (works reliably behind HTTP proxies), automatically falls back to OpenSSH `localhost.run` (tracks rotated domains in real time), or accepts a manual fixed HTTPS tunnel URL.
- **Sandboxed folder access** — every path is validated via `path.resolve` + `fs.realpathSync` to block `..` traversal and symlink/junction escapes; deleting the shared root is disallowed.
- **9 MCP tools** — 5 read-only (`shared_info`, `list_files`, `read_text_file`, `file_info`, `find_files`) and 4 write tools (`write_text_file`, `make_directory`, `move_file`, `delete_file`), hot-toggleable from the console without restarting.
- **Offline web console (6 tabs)** — Overview (live topology, tunnel control, hot read/write switch, token management, SSE stream), Connect Wizard (Gemini URL + optional local Bearer snippet/Antigravity config writer), Files, OAuth Management, Tool Playground, and Logs & Settings.
- **Local debugging compatibility** — also accepts a static Bearer token (`token.txt`) on `http://127.0.0.1:3000/mcp` for tools like Antigravity or `curl`.

### Requirements

- **Running the `.exe`**: Windows 10/11 (x64), no Node.js required. For cloud Gemini access, place `cloudflared.exe` in `bin\` next to (or above) the `.exe` or on `PATH`; otherwise Windows built-in OpenSSH (`ssh.exe`) is used as fallback.
- **Building from source**: Node.js 22+ (Windows x64) and `npm`.

### Quick Start

1. Download `local-share-mcp.exe` from [Releases](https://github.com/11hyy/local-share-mcp/releases) and double-click it (or run `.\local-share-mcp.exe --root D:\mcp-share --allow-write --tunnel`).
2. In the local console (`http://127.0.0.1:3001/`), start the tunnel on **Overview** and copy the generated `https://.../mcp` URL.
3. Add a custom MCP connector in Google Gemini Desktop with that HTTPS URL, then enter the access token shown in the console (`%APPDATA%\local-share-mcp\token.txt`) on the OAuth consent page.

### Build from Source

```powershell
git clone https://github.com/11hyy/local-share-mcp.git
cd local-share-mcp
npm install
npm run build
# Output: dist\local-share-mcp.exe
```

Pushing a `v*` tag triggers `.github/workflows/release.yml` on `windows-latest` to build and attach `local-share-mcp.exe` to GitHub Releases automatically.

### Troubleshooting

- **Gemini shows 502 / timeout / `No tunnel here`**: free `localhost.run` tunnels may throttle heavily or rotate/timeout when idle. Place `cloudflared.exe` in `bin\` so `--protocol http2` is used, or use a fixed domain tunnel (named Cloudflare Tunnel / `cpolar` / `ngrok`).
- **OAuth passcode rejected**: enter the access token from the console / `token.txt`, not your Google account password.
- **Windows SmartScreen warning**: expected for unsigned Node SEA executables; verify the SHA-256 checksum before running.

### Security

Treat the access token as the key to your shared folder. Do not commit `token.txt`, `oauth-state.json`, `config.json`, or logs (already excluded by `.gitignore`), and stop the tunnel or server when not in use.

---

## License

[MIT](./LICENSE)
