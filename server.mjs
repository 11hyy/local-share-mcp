// Local Share MCP — Standalone Windows Executable & Local Web Console
//   MCP endpoint   : http://127.0.0.1:<port>/mcp     (safe to expose via tunnel; OAuth 2.1 + Bearer)
//   Admin console  : http://127.0.0.1:<adminPort>/   (strictly loopback-only; NEVER exposed via tunnel)

import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import express from 'express';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { createActivityLog } from './src/activity.mjs';
import { createAdminServer } from './src/admin.mjs';
import { APP_VERSION, SERVICE_NAME, initConfig } from './src/config.mjs';
import { createMcpServerInstance } from './src/mcp-handler.mjs';
import { createOAuthManager, publicBase } from './src/oauth.mjs';
import { createSandbox } from './src/sandbox.mjs';
import { createTunnelManager } from './src/tunnel.mjs';

const startedAt = new Date().toISOString();
const configManager = initConfig();
const { state: config } = configManager;

const logStream = config.logPath ? fs.createWriteStream(config.logPath, { flags: 'a' }) : null;
const sseClients = new Set();

function broadcast(event, data) {
  if (!sseClients.size) return;
  const payload = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
  for (const res of sseClients) {
    try {
      res.write(payload);
    } catch {
      sseClients.delete(res);
    }
  }
}

const rawError = console.error.bind(console);
console.error = (...args) => {
  const line = `${new Date().toISOString()} [error] ${args
    .map((x) => (x instanceof Error ? x.stack || x.message : String(x)))
    .join(' ')}`;
  if (logStream) logStream.write(line + '\n');
  broadcast('log', { source: 'server', line });
  rawError(...args);
};

function log(...args) {
  const line = `${new Date().toISOString()} ${args.join(' ')}`;
  console.log(line);
  if (logStream) logStream.write(line + '\n');
  broadcast('log', { source: 'server', line });
}

const stats = {
  totalRequests: 0,
  toolCalls: 0,
  authFailures: 0,
  blockedWrites: 0,
  lastCallAt: null,
  lastTool: null,
};

// ---------- Task store + epoch write guard (prevents cross-conversation folder mix-ups) ----------
const tasksFilePath = `${config.dataDir}${process.platform === 'win32' ? '\\' : '/'}tasks.json`;
const taskStore = new Map();
function reloadTaskStoreFromDisk() {
  taskStore.clear();
  try {
    if (fs.existsSync(tasksFilePath)) {
      const raw = fs.readFileSync(tasksFilePath, 'utf8').replace(/^\uFEFF/, '');
      const list = JSON.parse(raw);
      if (Array.isArray(list)) {
        for (const t of list) {
          if (t && t.id && t.folder) {
            taskStore.set(String(t.id), {
              id: String(t.id),
              name: String(t.name || t.id),
              folder: String(t.folder),
              allowWrite: Boolean(t.allowWrite),
            });
          }
        }
      }
    }
  } catch {}
}
reloadTaskStoreFromDisk();

function syncTaskStore(list) {
  taskStore.clear();
  for (const t of list) {
    if (t && t.id && t.folder) {
      taskStore.set(String(t.id), {
        id: String(t.id),
        name: String(t.name || t.id),
        folder: String(t.folder),
        allowWrite: Boolean(t.allowWrite),
      });
    }
  }
}

let taskEpochNumber = 1;
let taskEpochId = `ep_1_${crypto.randomBytes(2).toString('hex')}`;
const epochAcks = new Map(); // clientKey -> acknowledged taskEpochNumber

function getEpochInfo() {
  return {
    number: taskEpochNumber,
    id: taskEpochId,
    guardActive: taskEpochNumber >= 2,
    blockedWrites: stats.blockedWrites,
  };
}

function bumpEpoch(reason = 'root-changed') {
  taskEpochNumber++;
  taskEpochId = `ep_${taskEpochNumber}_${crypto.randomBytes(2).toString('hex')}`;
  epochAcks.clear();
  log(`task epoch bumped -> ${taskEpochId} (${reason})`);
  return getEpochInfo();
}

const activityLog = createActivityLog(200);
activityLog.push({
  kind: 'system',
  title: '本地服务已启动',
  detail: `MCP 端口 ${config.port} · 目录 ${config.root}`,
});

const sandbox = createSandbox(
  () => config.root,
  () => config.maxReadBytes
);
const oauthManager = createOAuthManager({
  config,
  log,
  onEvent: (ev) => activityLog.push(ev),
});

let adminStatusGetter = () => ({});
const tunnelManager = createTunnelManager({
  config,
  log,
  onUpdate: (tunnel) => {
    if (tunnel?.status === 'connected' && tunnel?.mcpUrl) {
      activityLog.push({
        kind: 'system',
        title: `公网隧道已就绪（${tunnel.provider || 'tunnel'}）`,
        detail: tunnel.mcpUrl,
      });
    }
    broadcast('tunnel', tunnel);
    broadcast('status', adminStatusGetter());
  },
  onLog: (line) => {
    broadcast('log', { source: 'tunnel', line });
  },
});

// ---------- Public MCP HTTP Server (127.0.0.1:<port>) ----------
const mcpApp = express();
mcpApp.disable('x-powered-by');
mcpApp.use(express.json({ limit: '4mb' }));

oauthManager.mountRoutes(mcpApp);

function bearerFrom(req) {
  const h = req.headers.authorization || '';
  const m = /^Bearer\s+(.+)$/i.exec(h);
  if (m) return m[1].trim();
  const k = req.headers['x-api-key'];
  return typeof k === 'string' ? k : '';
}

function authorized(req) {
  const t = bearerFrom(req);
  if (!t) return false;
  const a = Buffer.from(t);
  const e = Buffer.from(config.token);
  if (a.length === e.length && crypto.timingSafeEqual(a, e)) return true;
  return oauthManager.isValidAccessToken(t);
}

mcpApp.get('/health', (_req, res) =>
  res.json({
    ok: true,
    service: 'local-share',
    version: APP_VERSION,
    readOnly: !config.allowWrite,
  })
);

function clientIdentityKey(req) {
  const sid = req.headers['mcp-session-id'];
  if (typeof sid === 'string' && sid.trim()) {
    return `sid:${sid.trim().slice(0, 128)}`;
  }
  const tok = bearerFrom(req);
  if (tok) {
    return `tok:${crypto.createHash('sha256').update(tok).digest('hex').slice(0, 12)}`;
  }
  return `ip:${req.ip || 'unknown'}`;
}

function requireMcpAuth(resourcePath) {
  return (req, res, next) => {
    if (!authorized(req)) {
      stats.authFailures++;
      const base = publicBase(req);
      log('401', req.method, resourcePath, req.ip);
      res
        .status(401)
        .set(
          'WWW-Authenticate',
          `Bearer resource_metadata="${base}/.well-known/oauth-protected-resource${resourcePath}"`
        )
        .json({
          jsonrpc: '2.0',
          error: { code: -32001, message: 'Unauthorized: OAuth bearer token required' },
          id: null,
        });
      return;
    }
    next();
  };
}

async function handleMcpRequest(req, res, { root, allowWrite, taskInfo = null }) {
  const rpc = req.body;
  const method = rpc?.method || (Array.isArray(rpc) ? 'batch' : '?');
  const toolName = method === 'tools/call' ? rpc?.params?.name || '?' : null;
  const rpcId = rpc?.id;
  const t0 = Date.now();
  const cKey = clientIdentityKey(req);
  const sidHeader = req.headers['mcp-session-id'];
  if (typeof sidHeader === 'string' && sidHeader.trim()) {
    res.set('Mcp-Session-Id', sidHeader.trim());
  }

  stats.totalRequests++;
  if (toolName) {
    stats.toolCalls++;
    stats.lastTool = toolName;
  }
  stats.lastCallAt = new Date().toISOString();

  let targetRoot;
  try {
    targetRoot = fs.realpathSync(root);
  } catch (e) {
    return res.status(400).json({
      jsonrpc: '2.0',
      error: { code: -32000, message: `Task folder unavailable: ${e?.message || e}` },
      id: rpcId ?? null,
    });
  }

  const reqSandbox = taskInfo
    ? createSandbox(() => targetRoot, () => config.maxReadBytes)
    : sandbox;
  const currentEpoch = getEpochInfo();
  const scopeLabel = taskInfo ? `[${taskInfo.name}] ` : '';

  const onAck = () => {
    if (!taskInfo) epochAcks.set(cKey, taskEpochNumber);
  };

  const checkWriteAllowed = (expectedEpoch, writeTool, targetDesc) => {
    if (expectedEpoch && expectedEpoch !== currentEpoch.id) {
      stats.blockedWrites++;
      activityLog.push({
        kind: 'system',
        title: `${scopeLabel}防呆锁已拦截过期写入`,
        detail: `${writeTool} (${targetDesc}) · 期望 ${expectedEpoch} ≠ 当前 ${currentEpoch.id}`,
        isError: true,
      });
      return `Safety lock: expected_epoch "${expectedEpoch}" does not match current epoch "${currentEpoch.id}". Call shared_info or list_files first to verify the target directory.`;
    }
    if (!taskInfo && taskEpochNumber >= 2 && epochAcks.get(cKey) !== taskEpochNumber) {
      stats.blockedWrites++;
      activityLog.push({
        kind: 'system',
        title: `防呆锁已拦截跨任务盲写`,
        detail: `${writeTool} (${targetDesc}) · 目录已切换至 ${targetRoot}，等待该会话调用 shared_info / list_files 确认`,
        isError: true,
      });
      return `Safety lock: the active shared folder changed (current root: "${targetRoot}", epoch: "${currentEpoch.id}"). Call shared_info or list_files first to verify you are editing the right folder before retrying ${writeTool}.`;
    }
    return null;
  };

  try {
    const server = createMcpServerInstance({
      root: targetRoot,
      allowWrite,
      maxReadBytes: config.maxReadBytes,
      sandbox: reqSandbox,
      taskInfo,
      epochInfo: currentEpoch,
      onAck,
      checkWriteAllowed,
    });
    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
      enableJsonResponse: true,
    });
    res.on('close', () => {
      transport.close().catch(() => {});
      server.close().catch(() => {});
    });
    await server.connect(transport);
    await transport.handleRequest(req, res, req.body);
    const durationMs = Date.now() - t0;
    log('200', scopeLabel + method, toolName || '', rpcId ?? '', `${durationMs}ms`);
    const summary = toolName ? activityLog.summarizeArgs(toolName, rpc?.params?.arguments) : '';
    activityLog.push({
      kind: activityLog.classifyTool(toolName, method),
      title: toolName ? `${scopeLabel}调用工具 ${toolName}` : `${scopeLabel}MCP ${method}`,
      detail: summary || (toolName ? '根目录' : ''),
      tool: toolName,
      method,
      status: 200,
      durationMs,
    });
    broadcast('mcp', {
      method,
      tool: toolName,
      taskId: taskInfo ? taskInfo.id : null,
      status: 200,
      durationMs,
      ts: new Date().toISOString(),
      id: rpcId ?? null,
      totalRequests: stats.totalRequests,
      toolCalls: stats.toolCalls,
      authFailures: stats.authFailures,
    });
  } catch (err) {
    const durationMs = Date.now() - t0;
    log('500', scopeLabel + method, toolName || '', rpcId ?? '', err?.message || err);
    broadcast('mcp', {
      method,
      tool: toolName,
      taskId: taskInfo ? taskInfo.id : null,
      status: 500,
      durationMs,
      ts: new Date().toISOString(),
      id: rpcId ?? null,
      totalRequests: stats.totalRequests,
      toolCalls: stats.toolCalls,
      authFailures: stats.authFailures,
    });
    if (!res.headersSent) {
      res.status(500).json({
        jsonrpc: '2.0',
        error: { code: -32603, message: String(err?.message || err) },
        id: rpc?.id ?? null,
      });
    }
  }
}

// Global MCP endpoint (single-connector mode, protected by task-epoch write guard after switching tasks)
mcpApp.use('/mcp', requireMcpAuth('/mcp'));
mcpApp.post('/mcp', (req, res) =>
  handleMcpRequest(req, res, { root: config.root, allowWrite: config.allowWrite, taskInfo: null })
);
mcpApp.all('/mcp', (req, res) => {
  log('405', req.method);
  res.status(405).set('Allow', 'POST').json({
    jsonrpc: '2.0',
    error: {
      code: -32000,
      message: 'Method not allowed: this endpoint is stateless Streamable HTTP, use POST',
    },
    id: null,
  });
});

// Per-task hard-isolated MCP endpoints: /t/:taskId/mcp (NEVER affected by switching tasks in GUI!)
mcpApp.use('/t/:taskId/mcp', (req, res, next) =>
  requireMcpAuth(`/t/${encodeURIComponent(req.params.taskId)}/mcp`)(req, res, next)
);
mcpApp.post('/t/:taskId/mcp', (req, res) => {
  const task = taskStore.get(String(req.params.taskId));
  if (!task) {
    return res.status(404).json({
      jsonrpc: '2.0',
      error: { code: -32004, message: `Unknown taskId: ${req.params.taskId}` },
      id: req.body?.id ?? null,
    });
  }
  return handleMcpRequest(req, res, { root: task.folder, allowWrite: task.allowWrite, taskInfo: task });
});
mcpApp.all('/t/:taskId/mcp', (req, res) => {
  log('405', req.method, `/t/${req.params.taskId}/mcp`);
  res.status(405).set('Allow', 'POST').json({
    jsonrpc: '2.0',
    error: {
      code: -32000,
      message: 'Method not allowed: this endpoint is stateless Streamable HTTP, use POST',
    },
    id: null,
  });
});

mcpApp.use((err, _req, res, _next) => {
  log('400', err?.message || err);
  if (!res.headersSent) {
    res.status(400).json({ jsonrpc: '2.0', error: { code: -32700, message: 'Bad request' }, id: null });
  }
});

// ---------- Loopback-Only Admin Dashboard Server (127.0.0.1:<adminPort>) ----------
let shuttingDown = false;
let mcpServer = null;
let adminServer = null;

function shutdown(reason = 'signal') {
  if (shuttingDown) return;
  shuttingDown = true;
  log(`shutting down (${reason})...`);
  try {
    tunnelManager.stop();
  } catch {}
  for (const res of sseClients) {
    try {
      res.end();
    } catch {}
  }
  sseClients.clear();
  const done = () => {
    if (logStream) logStream.end();
    process.exit(0);
  };
  setTimeout(done, 1500).unref();
  let pending = 2;
  const check = () => {
    pending--;
    if (pending <= 0) done();
  };
  if (mcpServer) mcpServer.close(check);
  else check();
  if (adminServer) adminServer.close(check);
  else check();
}

const { app: adminApp, getStatusPayload, adminToken } = createAdminServer({
  configManager,
  sandbox,
  oauthManager,
  tunnelManager,
  activityLog,
  syncTaskStore,
  getEpochInfo,
  bumpEpoch,
  stats,
  startedAt,
  sseClients,
  broadcast,
  onShutdown: shutdown,
  log,
});
adminStatusGetter = getStatusPayload;

function openBrowser(url) {
  try {
    if (process.platform === 'win32') {
      spawn('cmd.exe', ['/c', 'start', '', url], {
        detached: true,
        windowsHide: true,
        stdio: 'ignore',
      }).unref();
    } else if (process.platform === 'darwin') {
      spawn('open', [url], { detached: true, stdio: 'ignore' }).unref();
    } else {
      spawn('xdg-open', [url], { detached: true, stdio: 'ignore' }).unref();
    }
  } catch {}
}

mcpServer = mcpApp.listen(config.port, '127.0.0.1', () => {
  log(
    `MCP listening on http://127.0.0.1:${config.port}/mcp  root=${config.root}  write=${config.allowWrite}  version=${APP_VERSION}`
  );
  adminServer = adminApp.listen(config.adminPort, '127.0.0.1', () => {
    const adminUrl = `http://127.0.0.1:${config.adminPort}/`;
    log(`Admin console listening on ${adminUrl} (loopback only)`);
    const line = '='.repeat(68);
    console.log(line);
    console.log(` ${SERVICE_NAME} v${APP_VERSION} — 本地 MCP 服务 + Web 控制台`);
    console.log(` 控制台   : ${adminUrl}  （仅本机可访问）`);
    console.log(` MCP 接口 : http://127.0.0.1:${config.port}/mcp`);
    console.log(` 共享目录 : ${config.root}`);
    console.log(` 写权限   : ${config.allowWrite ? '开（读写）' : '关（只读）'}`);
    console.log(` 数据目录 : ${config.dataDir}`);
    console.log(` 口令文件 : ${config.tokenFile}`);
    console.log(' 提示     : 访问口令请在控制台查看/复制（默认不在日志中明文打印）。');
    console.log(line);

    if (process.argv.includes('--ipc-ready')) {
      process.stdout.write(
        `@@LSM_READY@@ ${JSON.stringify({
          port: config.port,
          adminPort: config.adminPort,
          adminToken,
          version: APP_VERSION,
        })}\n`
      );
    }

    if (!config.noOpen) {
      openBrowser(adminUrl);
    }
    if (config.autoTunnel && !config.manualTunnelUrl) {
      tunnelManager.start(config.tunnelProvider).catch((e) => {
        log(`[tunnel] auto-start failed: ${e?.message || e}`);
      });
    }
  });
  adminServer.on('error', (e) => {
    console.error('[fatal] admin listen error:', e?.message || e);
    shutdown('admin-listen-error');
  });
});

mcpServer.on('error', (e) => {
  console.error('[fatal] MCP listen error:', e?.message || e);
  process.exit(1);
});

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
