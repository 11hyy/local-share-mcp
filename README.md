# Local Share MCP

一个独立打包的 **Windows 单文件 `.exe` 程序**（内置本地 Web 控制台 + MCP 服务器 + OAuth 2.1 授权服务器 + 公网隧道管理器），让 **Google Gemini 桌面版**（云端自定义 MCP 连接器）和 **Antigravity**（本机直连）安全读写你电脑上指定的共享目录。

## 核心特性

- **开箱即用单文件 EXE**：基于 Node.js Single Executable Application (SEA)，前端 UI 与后端服务全部打进 `local-share-mcp.exe`，无需安装 Node.js。双击启动后自动打开本机管理控制台。
- **双端口安全隔离**：
  - **MCP 接口**（默认 `127.0.0.1:3000/mcp`）：唯一允许经隧道对外暴露的端口，内置 **OAuth 2.1**（RFC 9728 / RFC 8414 / RFC 7591 / 授权码 + PKCE S256 / Refresh Token / Revoke），同时兼容静态 Bearer Token。
  - **Web 管理控制台**（默认 `127.0.0.1:3001/`）：严格仅限本机回环访问，拒绝代理头（`CF-Connecting-IP` / `X-Forwarded-*`）与异常 `Host`/`Origin`，并使用进程级随机 `X-Admin-Token` + `HttpOnly; SameSite=Strict` 会话保护，绝不暴露到公网隧道。
- **内置公网隧道管理器**：控制台一键启停隧道。`auto` 模式优先尝试 Cloudflare Quick Tunnel（`bin/cloudflared.exe` 或 `PATH` 中的 `cloudflared`），被限流（429）或未安装时自动回退 OpenSSH `localhost.run`；也支持手动填入固定域名隧道 URL。
- **沙箱目录保护**：所有读写、搜索、移动、删除操作均经过 `path.resolve` + `fs.realpathSync` 双重校验，防止 `..` 穿越与符号链接/联接逃逸，禁止删除根目录。
- **热切换读写权限**：默认只读；可在控制台实时切换「读写模式」，无需重启服务或断开隧道。
- **一键客户端接入与自动配置**：
  - 一键复制 Gemini 桌面版自定义 MCP URL，附 4 步 OAuth 授权说明。
  - 一键将 `local-share` 写入本机 Antigravity 的 `%USERPROFILE%\.gemini\config\mcp_config.json`（自动备份原文件为 `.bak`，保留其他 MCP 服务）。
  - 导出通用 MCP JSON、`curl` 调试命令以及一键 `.bat` / `.ps1` 启动脚本。
- **完整管理面板**：实时拓扑图、共享目录文件浏览/搜索/预览/编辑/新建/重命名/删除、OAuth 客户端与令牌管理/吊销、实时 MCP 工具调试台、有界尾部日志流（`server.log` 与隧道日志，绝不整文件读入大日志）。

## MCP 工具列表

| 工具 | 权限 | 说明 |
|---|---|---|
| `shared_info` | 只读 | 查看共享目录根路径、读写模式、单次读上限与已启用工具 |
| `list_files` | 只读 | 列出指定子目录内容（目录优先，支持分页上限） |
| `read_text_file` | 只读 | 按 UTF-8 读取文本文件，支持 `max_bytes` 与 `offset` 分段读取 |
| `file_info` | 只读 | 查看文件/目录元数据、二进制检测与行数估算 |
| `find_files` | 只读 | 按文件名子串（不区分大小写）递归搜索 |
| `write_text_file` | 读写 | 创建、覆盖或追加 UTF-8 文本文件（自动创建父目录） |
| `make_directory` | 读写 | 在共享目录内递归新建目录 |
| `move_file` | 读写 | 在共享目录内移动或重命名文件/目录 |
| `delete_file` | 读写 | 删除文件或目录（禁止删除共享根目录） |

## 快速开始

### 1. 直接运行 EXE

双击 `local-share-mcp.exe`，或通过命令行启动：

```powershell
# 默认启动：只读 + 自动打开 Web 控制台 (127.0.0.1:3001) + MCP (127.0.0.1:3000)
.\local-share-mcp.exe

# 自定义目录、允许写入并自动拉起公网隧道
.\local-share-mcp.exe --root D:\mcp-share --allow-write --tunnel

# 无界面后台模式（不自动弹浏览器）
.\local-share-mcp.exe --root D:\mcp-share --allow-write --tunnel --no-open
```

> 如需使用 Cloudflare Quick Tunnel，请将 `cloudflared.exe` 放在 `local-share-mcp.exe` 同级的 `bin\cloudflared.exe`（或加入系统 `PATH`）。未提供时程序会自动回退到 Windows 内置 OpenSSH 的 `localhost.run`。

### 2. 连接 Gemini 桌面版

1. 在控制台「总览」页点击 **启动隧道**，得到 `https://xxxx.../mcp` 地址。
2. 打开 Gemini 桌面版 → 添加自定义 MCP 连接器，填入该 HTTPS URL。
3. 在弹出的 OAuth 授权页输入控制台「访问口令」（保存在数据目录 `token.txt`），点击 **允许连接**。

### 3. 连接 Antigravity（本机直连）

打开控制台「接入向导」页，点击 **一键写入 Antigravity 配置**，然后在 Antigravity 的 **Additional Options (...) → MCP Servers** 中刷新即可。

## 命令行参数与环境变量

| 参数 | 环境变量 | 说明 | 默认值 |
|---|---|---|---|
| `--port <n>` | `MCP_PORT` | MCP 服务监听端口（仅 `127.0.0.1`） | `3000` |
| `--admin-port <n>` | `MCP_ADMIN_PORT` | Web 控制台端口（仅 `127.0.0.1`） | `port + 1` |
| `--root <dir>` | `MCP_ROOT` | 共享目录路径 | `%USERPROFILE%\mcp-share` |
| `--data-dir <dir>` | `DATA_DIR` | 配置、口令、OAuth 状态与日志目录 | `%APPDATA%\local-share-mcp` |
| `--allow-write` / `--read-only` | `MCP_ALLOW_WRITE` | 开启（`1`）或强制关闭（`0`）写工具 | 只读 |
| `--tunnel` / `--no-tunnel` | `MCP_TUNNEL` | 启动时自动拉起公网隧道 | 关 |
| `--tunnel-provider <p>` | `MCP_TUNNEL_PROVIDER` | `auto` / `cloudflare` / `localhost.run` | `auto` |
| `--token <secret>` | `MCP_TOKEN` | 覆盖默认随机访问口令 | 读取/生成 `token.txt` |
| `--max-read <bytes>` | `MCP_MAX_READ` | 单次读取字节上限 | `400000` |
| `--no-open` / `--headless` | `MCP_NO_OPEN` | 启动时不自动打开浏览器 | 关 |

数据目录默认位于 `%APPDATA%\local-share-mcp`：

- `config.json`：控制台保存的持久化配置
- `token.txt`：随机访问口令
- `oauth-state.json`：已注册 OAuth 客户端与令牌（重启不丢失）
- `server.log`：运行日志

## 从源码构建

需要 Node.js 22+（Windows x64）：

```powershell
git clone https://github.com/<your-account>/local-share-mcp.git
cd local-share-mcp
npm install
npm run build
# 或一键脚本：.\build.ps1
# 产物：dist\local-share-mcp.exe
```

## 项目结构

```text
server.mjs              主入口（MCP 服务 + 管理控制台 + 信号清理）
src/
  config.mjs            CLI / 环境变量 / config.json 配置与口令管理
  sandbox.mjs           沙箱文件系统与有界日志尾部读取
  mcp-handler.mjs       MCP 工具注册（5 个只读 + 4 个读写）
  oauth.mjs             OAuth 2.1 授权服务器与持久化状态
  consent-page.mjs      OAuth 授权确认页 HTML 模板
  tunnel.mjs            Cloudflare / localhost.run 隧道管理
  admin.mjs             仅本机回环的控制台 API、SSE 与配置生成器
  assets.mjs            开发/SEA 内嵌静态资源加载器
public/
  index.html            Web 控制台结构
  styles.css            深浅双主题样式
  app.js                控制台交互逻辑（原生 ES2022，零外部依赖）
build.mjs               前端资源内嵌 + esbuild + Node SEA 打包脚本
build.ps1               Windows 一键构建脚本
.github/workflows/      Tag 推送自动构建 EXE 并发布 Release
```

## 安全说明

- 访问口令等同共享目录钥匙，切勿泄露或提交到 Git 仓库。
- 经公网隧道暴露期间，请仅共享必要的文件夹；不使用时点击控制台「安全关闭服务」或停止隧道。
- OAuth access token 有效期 1 小时，refresh token 有效期 30 天，可随时在控制台吊销。

## License

MIT
