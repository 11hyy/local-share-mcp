import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import { loadWebAsset } from './assets.mjs';
import { APP_VERSION, SERVICE_NAME, maskToken } from './config.mjs';
import { getToolCatalog } from './mcp-handler.mjs';
import { tailFileLines } from './sandbox.mjs';

function isLoopbackAddress(addr) {
  if (!addr) return false;
  return addr === '127.0.0.1' || addr === '::1' || addr === '::ffff:127.0.0.1';
}

function parseCookies(header) {
  const out = {};
  if (!header) return out;
  for (const part of String(header).split(';')) {
    const idx = part.indexOf('=');
    if (idx < 0) continue;
    const k = part.slice(0, idx).trim();
    const v = part.slice(idx + 1).trim();
    if (k) out[k] = decodeURIComponent(v);
  }
  return out;
}

function timingSafeMatch(a, b) {
  if (!a || !b) return false;
  const bufA = Buffer.from(String(a));
  const bufB = Buffer.from(String(b));
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function readAntigravityStatus(config) {
  const cfgPath = config.antigravityConfigPath;
  const info = {
    configPath: cfgPath,
    exists: fs.existsSync(cfgPath),
    configured: false,
    url: null,
    tokenMatches: false,
  };
  if (!info.exists) return info;
  try {
    const parsed = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
    const entry = parsed?.mcpServers?.['local-share'];
    if (entry && typeof entry === 'object') {
      info.configured = true;
      info.url = entry.url || null;
      const auth = String(entry.headers?.Authorization || entry.headers?.authorization || '');
      const m = /^Bearer\s+(.+)$/i.exec(auth);
      if (m) {
        info.tokenMatches = timingSafeMatch(m[1].trim(), config.token);
      }
    }
  } catch {}
  return info;
}

function applyAntigravityConfig(config) {
  const cfgPath = config.antigravityConfigPath;
  fs.mkdirSync(path.dirname(cfgPath), { recursive: true });
  let parsed = {};
  let backupPath = null;
  if (fs.existsSync(cfgPath)) {
    const raw = fs.readFileSync(cfgPath, 'utf8');
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    backupPath = `${cfgPath}.${stamp}.bak`;
    fs.writeFileSync(backupPath, raw, 'utf8');
    parsed = JSON.parse(raw || '{}');
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    parsed = {};
  }
  if (!parsed.mcpServers || typeof parsed.mcpServers !== 'object' || Array.isArray(parsed.mcpServers)) {
    parsed.mcpServers = {};
  }
  const url = `http://127.0.0.1:${config.port}/mcp`;
  parsed.mcpServers['local-share'] = {
    url,
    headers: {
      Authorization: `Bearer ${config.token}`,
    },
  };
  const tmp = `${cfgPath}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(parsed, null, 2) + '\n', 'utf8');
  fs.renameSync(tmp, cfgPath);
  return { configPath: cfgPath, backupPath, url };
}

function listLocalDrives() {
  if (process.platform !== 'win32') return ['/'];
  const drives = [];
  for (let code = 65; code <= 90; code++) {
    const root = `${String.fromCharCode(code)}:\\`;
    try {
      if (fs.existsSync(root)) drives.push(root);
    } catch {}
  }
  return drives;
}

function browseLocalDirs(targetPath, config) {
  const drives = listLocalDrives();
  const shortcuts = [
    { label: '当前共享目录', path: config.root },
    { label: '用户主目录', path: config.home },
  ];
  const desktop = path.join(config.home, 'Desktop');
  if (fs.existsSync(desktop)) shortcuts.push({ label: '桌面', path: desktop });
  const docs = path.join(config.home, 'Documents');
  if (fs.existsSync(docs)) shortcuts.push({ label: '文档', path: docs });
  if (drives.includes('D:\\')) shortcuts.push({ label: 'D 盘根目录', path: 'D:\\' });

  let current = targetPath ? path.resolve(String(targetPath)) : config.root;
  if (!fs.existsSync(current)) current = drives[0] || config.home;
  let dirs = [];
  try {
    const entries = fs.readdirSync(current, { withFileTypes: true });
    dirs = entries
      .filter((e) => {
        if (!e.isDirectory()) return false;
        if (e.name.startsWith('$') || e.name === 'System Volume Information') return false;
        return true;
      })
      .map((e) => ({ name: e.name, path: path.join(current, e.name) }))
      .sort((a, b) => a.name.localeCompare(b.name))
      .slice(0, 200);
  } catch (e) {
    throw new Error(`无法读取目录 ${current}: ${e?.message || e}`);
  }
  const parentRaw = path.dirname(current);
  const parent = parentRaw && parentRaw !== current ? parentRaw : null;
  return { current, parent, drives, shortcuts, dirs };
}

function buildSnippets(config, tunnelState) {
  const localUrl = `http://127.0.0.1:${config.port}/mcp`;
  const geminiUrl = tunnelState.mcpUrl || '';
  const hasPublicUrl = Boolean(geminiUrl);

  const antigravityObj = {
    mcpServers: {
      'local-share': {
        url: localUrl,
        headers: {
          Authorization: `Bearer ${config.token}`,
        },
      },
    },
  };

  const genericObj = {
    mcpServers: {
      'local-share': {
        type: 'http',
        url: geminiUrl || localUrl,
        headers: {
          Authorization: `Bearer ${config.token}`,
        },
      },
    },
  };

  const exeName = path.basename(process.execPath);
  const isExe = exeName.toLowerCase().endsWith('.exe') && exeName.toLowerCase() !== 'node.exe';
  const exePath = isExe ? process.execPath : 'local-share-mcp.exe';
  const flags = [`--root "${config.root}"`, `--port ${config.port}`];
  if (config.allowWrite) flags.push('--allow-write');
  if (config.autoTunnel) flags.push('--tunnel');
  const cliCmd = `"${exePath}" ${flags.join(' ')}`;

  const psArgs = [`--root "${config.root}"`, `--port ${config.port}`];
  if (config.allowWrite) psArgs.push('--allow-write');
  if (config.autoTunnel) psArgs.push('--tunnel');
  const psLaunchCmd = `& "${exePath}" ${psArgs.join(' ')}`;

  const curlCmd =
    `curl -sS -X POST "${localUrl}" ` +
    `-H "Content-Type: application/json" ` +
    `-H "Accept: application/json, text/event-stream" ` +
    `-H "Authorization: Bearer ${config.token}" ` +
    `-d '{"jsonrpc":"2.0","id":1,"method":"tools/list","params":{}}'`;

  return {
    geminiUrl,
    localUrl,
    hasPublicUrl,
    antigravityJson: JSON.stringify(antigravityObj, null, 2),
    genericMcpJson: JSON.stringify(genericObj, null, 2),
    curlCmd,
    cliCmd,
    psLaunchCmd,
  };
}

export function createAdminServer({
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
  onShutdown,
  log,
}) {
  const { state: config, regenerateToken, updateSettings } = configManager;
  const tasksFile = path.join(config.dataDir, 'tasks.json');

  function readTasks() {
    try {
      if (fs.existsSync(tasksFile)) {
        const raw = fs.readFileSync(tasksFile, 'utf8').replace(/^\uFEFF/, '');
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch {}
    return [];
  }

  function writeTasks(list) {
    const clean = (Array.isArray(list) ? list : []).slice(0, 100).map((t) => ({
      id: String(t.id || '').slice(0, 64),
      name: String(t.name || '未命名任务').slice(0, 80),
      folder: String(t.folder || config.root),
      allowWrite: Boolean(t.allowWrite),
      createdAt: String(t.createdAt || new Date().toISOString()),
      lastActiveAt: String(t.lastActiveAt || new Date().toISOString()),
    }));
    fs.mkdirSync(path.dirname(tasksFile), { recursive: true });
    const tmp = `${tasksFile}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(clean, null, 2), 'utf8');
    fs.renameSync(tmp, tasksFile);
    return clean;
  }
  const adminToken = crypto.randomBytes(32).toString('hex');
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '4mb' }));

  const allowedHosts = new Set([
    `127.0.0.1:${config.adminPort}`,
    `localhost:${config.adminPort}`,
    `[::1]:${config.adminPort}`,
  ]);
  const allowedOrigins = new Set([
    `http://127.0.0.1:${config.adminPort}`,
    `http://localhost:${config.adminPort}`,
    `http://[::1]:${config.adminPort}`,
  ]);

  function getStatusPayload() {
    const caps = tunnelManager.capabilities();
    return {
      ok: true,
      service: SERVICE_NAME,
      version: APP_VERSION,
      pid: process.pid,
      startedAt,
      uptimeSec: Math.floor((Date.now() - Date.parse(startedAt)) / 1000),
      platform: process.platform,
      arch: process.arch,
      nodeVersion: process.version,
      isSea: config.isSea,
      port: config.port,
      adminPort: config.adminPort,
      mcpUrlLocal: `http://127.0.0.1:${config.port}/mcp`,
      root: config.root,
      dataDir: config.dataDir,
      tokenFile: config.tokenFile,
      tokenPreview: maskToken(config.token),
      tokenLength: config.token.length,
      allowWrite: config.allowWrite,
      maxReadBytes: config.maxReadBytes,
      autoTunnel: config.autoTunnel,
      tunnelProvider: config.tunnelProvider,
      manualTunnelUrl: config.manualTunnelUrl,
      hasCloudflared: caps.hasCloudflared,
      cloudflaredPath: caps.cloudflaredPath,
      hasSsh: caps.hasSsh,
      tunnel: tunnelManager.getState(),
      oauthCounts: oauthManager.getCounts(),
      stats: { ...stats },
      epoch: typeof getEpochInfo === 'function' ? getEpochInfo() : null,
      antigravity: readAntigravityStatus(config),
      tools: getToolCatalog(config.allowWrite),
    };
  }

  // Loopback-only, anti-proxy, anti-DNS-rebinding guard for ALL admin routes
  app.use((req, res, next) => {
    if (!isLoopbackAddress(req.socket.remoteAddress)) {
      return res.status(403).json({ ok: false, error: 'Admin interface is loopback-only' });
    }
    const proxyHeaders = [
      'cf-connecting-ip',
      'x-forwarded-for',
      'x-forwarded-host',
      'x-real-ip',
      'true-client-ip',
    ];
    for (const h of proxyHeaders) {
      if (req.headers[h]) {
        return res.status(403).json({ ok: false, error: 'Admin interface rejects proxied requests' });
      }
    }
    const host = String(req.headers.host || '').toLowerCase();
    if (host && !allowedHosts.has(host)) {
      return res.status(403).json({ ok: false, error: 'Invalid Host header' });
    }
    next();
  });

  // Security headers
  app.use((_req, res, next) => {
    res.set('X-Content-Type-Options', 'nosniff');
    res.set('X-Frame-Options', 'DENY');
    res.set('Referrer-Policy', 'no-referrer');
    next();
  });

  // Serve static frontend assets (React v4 dist-web embedded in SEA, with legacy fallback)
  app.get('/', (_req, res) => {
    res.set(
      'Set-Cookie',
      `lsm_admin=${adminToken}; HttpOnly; SameSite=Strict; Path=/`
    );
    res.set('Cache-Control', 'no-store');
    const html = loadWebAsset('index.html').replace(/__ADMIN_TOKEN__/g, adminToken);
    res.type('html').send(html);
  });

  app.get('/assets/app.js', (_req, res) => {
    res.set('Cache-Control', 'no-store');
    res.type('application/javascript').send(loadWebAsset('assets/app.js'));
  });

  app.get('/assets/index.css', (_req, res) => {
    res.set('Cache-Control', 'no-store');
    res.type('text/css').send(loadWebAsset('assets/index.css'));
  });

  app.get('/styles.css', (_req, res) => {
    res.set('Cache-Control', 'no-store');
    res.type('css').send(loadWebAsset('styles.css'));
  });

  app.get('/app.js', (_req, res) => {
    res.set('Cache-Control', 'no-store');
    res.type('application/javascript').send(loadWebAsset('app.js'));
  });

  // Auth middleware for /api/*
  app.use('/api', (req, res, next) => {
    const headerToken = String(req.headers['x-admin-token'] || '');
    const cookies = parseCookies(req.headers.cookie);
    const cookieToken = cookies.lsm_admin || '';
    const origin = String(req.headers.origin || '').toLowerCase();

    if (origin && !allowedOrigins.has(origin)) {
      return res.status(403).json({ ok: false, error: 'Cross-origin request rejected' });
    }

    if (req.method === 'GET' && req.path === '/events') {
      if (!timingSafeMatch(cookieToken, adminToken) && !timingSafeMatch(headerToken, adminToken)) {
        return res.status(401).json({ ok: false, error: 'Unauthorized' });
      }
      return next();
    }

    if (!timingSafeMatch(headerToken, adminToken)) {
      return res.status(401).json({ ok: false, error: 'Missing or invalid X-Admin-Token' });
    }
    next();
  });

  const wrap = (fn) => async (req, res) => {
    try {
      const out = await fn(req, res);
      if (!res.headersSent) res.json({ ok: true, ...out });
    } catch (e) {
      if (!res.headersSent) {
        res.status(400).json({ ok: false, error: e?.message || String(e) });
      }
    }
  };

  // --- Status & Config ---
  app.get('/api/status', wrap(() => getStatusPayload()));

  app.get('/api/token', wrap(() => ({ token: config.token })));

  app.post(
    '/api/token/regenerate',
    wrap((req) => {
      const next = regenerateToken();
      let revokedTokens = 0;
      if (req.body?.revokeOAuth) {
        revokedTokens = oauthManager.revokeAllTokensOnly();
      }
      log('admin regenerated access token');
      broadcast('status', getStatusPayload());
      return {
        token: next,
        tokenPreview: maskToken(next),
        revokedTokens,
      };
    })
  );

  app.post(
    '/api/config',
    wrap((req) => {
      const prevRoot = config.root;
      const prevWrite = config.allowWrite;
      const res = updateSettings(req.body || {});
      if (prevRoot !== config.root && typeof bumpEpoch === 'function') {
        bumpEpoch(`root-changed:${config.root}`);
      }
      const status = getStatusPayload();
      if (activityLog && (prevRoot !== config.root || prevWrite !== config.allowWrite)) {
        const parts = [];
        if (prevRoot !== config.root) parts.push(`挂载目录 → ${config.root}`);
        if (prevWrite !== config.allowWrite) {
          parts.push(config.allowWrite ? '已自动开启读写权限（9 工具）' : '已切换为只读浏览（5 工具）');
        }
        activityLog.push({
          kind: 'system',
          title: '工作区与权限已更新',
          detail: parts.join(' · '),
        });
      }
      broadcast('status', status);
      log(`admin updated config: root=${config.root} write=${config.allowWrite} maxRead=${config.maxReadBytes}`);
      return { restartRequired: res.restartRequired, status };
    })
  );

  // --- Harness Activity & Persistent Tasks ---
  app.get(
    '/api/activity',
    wrap((req) => {
      if (!activityLog) return { latestId: 0, entries: [] };
      return activityLog.list(req.query.since || 0, req.query.limit || 100);
    })
  );

  app.post(
    '/api/activity/note',
    wrap((req) => {
      if (!activityLog) return {};
      const entry = activityLog.push({
        kind: String(req.body?.kind || 'system'),
        title: String(req.body?.title || '任务事件'),
        detail: String(req.body?.detail || ''),
      });
      return { entry };
    })
  );

  app.get('/api/tasks', wrap(() => ({ tasks: readTasks() })));

  app.post(
    '/api/tasks',
    wrap((req) => {
      const saved = writeTasks(req.body?.tasks || []);
      if (typeof syncTaskStore === 'function') syncTaskStore(saved);
      return { tasks: saved };
    })
  );

  // --- OAuth & Tunnel Self-Check Diagnostics (inspired by claude-ai-mcp / RFC 9728) ---
  app.get(
    '/api/diagnostics',
    wrap(async () => {
      const checks = [];
      const addCheck = (name, ok, detail) => checks.push({ name, ok: Boolean(ok), detail: String(detail || '') });
      const localBase = `http://127.0.0.1:${config.port}`;

      try {
        const r = await fetch(`${localBase}/health`, { signal: AbortSignal.timeout(4000) });
        addCheck('本地 /health', r.ok, `HTTP ${r.status}`);
      } catch (e) {
        addCheck('本地 /health', false, e?.message || String(e));
      }

      try {
        const r = await fetch(`${localBase}/.well-known/oauth-protected-resource/mcp`, { signal: AbortSignal.timeout(4000) });
        const j = await r.json();
        addCheck('本地 RFC 9728 元数据', r.ok && Boolean(j.resource), j.resource || `HTTP ${r.status}`);
      } catch (e) {
        addCheck('本地 RFC 9728 元数据', false, e?.message || String(e));
      }

      try {
        const r = await fetch(`${localBase}/mcp`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: '{}',
          signal: AbortSignal.timeout(4000),
        });
        const www = r.headers.get('www-authenticate') || '';
        addCheck('本地 401 OAuth 质询', r.status === 401 && /resource_metadata=/i.test(www), `HTTP ${r.status}`);
      } catch (e) {
        addCheck('本地 401 OAuth 质询', false, e?.message || String(e));
      }

      const tun = tunnelManager.getState();
      if (tun.status === 'connected' && tun.publicUrl) {
        const pub = tun.publicUrl;
        try {
          const r = await fetch(`${pub}/.well-known/oauth-protected-resource/mcp`, { signal: AbortSignal.timeout(8000) });
          const txt = await r.text();
          let okScheme = false;
          let detail = `HTTP ${r.status}`;
          if (r.ok) {
            try {
              const j = JSON.parse(txt);
              okScheme = typeof j.resource === 'string' && j.resource.startsWith('https://');
              detail = okScheme ? `HTTPS 正常 · ${j.resource}` : `警告：非 HTTPS (${j.resource})`;
            } catch {
              detail = '返回非 JSON（可能被 WAF / 拦截页劫持）';
            }
          } else if (r.status === 403) {
            detail = 'HTTP 403（可能被 Cloudflare WAF / Bot 规则拦截）';
          } else if (r.status === 502) {
            detail = 'HTTP 502（隧道已断开或过期）';
          }
          addCheck('公网 RFC 9728 (Gemini / Claude)', r.ok && okScheme, detail);
        } catch (e) {
          addCheck('公网 RFC 9728 (Gemini / Claude)', false, e?.message || String(e));
        }
      } else {
        addCheck('公网隧道探活', false, '当前未连接公网隧道');
      }

      const ep = typeof getEpochInfo === 'function' ? getEpochInfo() : null;
      addCheck(
        '防窜目录保护',
        true,
        ep ? `Epoch ${ep.id} · ${ep.guardActive ? '防呆锁激活中' : '首次目录待命'} · 已拦截 ${ep.blockedWrites} 次` : '就绪'
      );

      return { checks, allOk: checks.every((c) => c.ok) };
    })
  );

  app.get(
    '/api/fs/local-dirs',
    wrap((req) => browseLocalDirs(req.query.path, config))
  );

  // --- Tunnel ---
  app.post(
    '/api/tunnel/start',
    wrap(async (req) => {
      const provider = req.body?.provider;
      const valid = new Set(['auto', 'cloudflare', 'localhost.run']);
      if (provider !== undefined && !valid.has(provider)) {
        throw new Error('无效的隧道类型');
      }
      const tunnel = await tunnelManager.start(provider);
      broadcast('status', getStatusPayload());
      return { tunnel };
    })
  );

  app.post(
    '/api/tunnel/stop',
    wrap(() => {
      const tunnel = tunnelManager.stop();
      broadcast('status', getStatusPayload());
      return { tunnel };
    })
  );

  app.post(
    '/api/tunnel/manual',
    wrap((req) => {
      const tunnel = tunnelManager.setManual(req.body?.url || '');
      configManager.persist();
      broadcast('status', getStatusPayload());
      return { tunnel };
    })
  );

  // --- Files (reuses exact MCP sandbox) ---
  app.get(
    '/api/files',
    wrap((req) => sandbox.listFiles(req.query.path || '.', req.query.limit || 300))
  );

  app.get(
    '/api/files/read',
    wrap((req) =>
      sandbox.readTextFile(req.query.path || '', req.query.maxBytes || 200_000, req.query.offset || 0)
    )
  );

  app.get(
    '/api/files/search',
    wrap((req) =>
      sandbox.findFiles(
        req.query.query || '',
        req.query.path || '.',
        req.query.maxDepth || 5,
        req.query.limit || 100
      )
    )
  );

  app.post(
    '/api/files/write',
    wrap((req) =>
      sandbox.writeTextFile(req.body?.path || '', req.body?.content ?? '', Boolean(req.body?.append))
    )
  );

  app.post(
    '/api/files/mkdir',
    wrap((req) => sandbox.makeDirectory(req.body?.path || ''))
  );

  app.post(
    '/api/files/move',
    wrap((req) => sandbox.moveFile(req.body?.from || '', req.body?.to || ''))
  );

  app.post(
    '/api/files/delete',
    wrap((req) => sandbox.deleteFile(req.body?.path || '', Boolean(req.body?.recursive)))
  );

  // --- OAuth ---
  app.get('/api/oauth', wrap(() => oauthManager.getAdminView()));

  app.post(
    '/api/oauth/revoke-client',
    wrap((req) => {
      const out = oauthManager.revokeClient(String(req.body?.client_id || ''));
      broadcast('status', getStatusPayload());
      return out;
    })
  );

  app.post(
    '/api/oauth/revoke-token',
    wrap((req) => {
      const type = req.body?.type === 'refresh' ? 'refresh' : 'access';
      const id = String(req.body?.id || '');
      const removed = oauthManager.revokeTokenById(type, id);
      if (!removed) throw new Error('未找到对应的令牌记录');
      broadcast('status', getStatusPayload());
      return { removed: true };
    })
  );

  app.post(
    '/api/oauth/revoke-all',
    wrap(() => {
      const out = oauthManager.revokeAll();
      broadcast('status', getStatusPayload());
      return out;
    })
  );

  // --- Logs ---
  app.get(
    '/api/logs',
    wrap((req) => {
      const source = req.query.source === 'tunnel' ? 'tunnel' : 'server';
      const lines = Math.max(1, Math.min(500, Number(req.query.lines || 200)));
      if (source === 'tunnel') {
        return { source, lines: tunnelManager.getLogs(lines) };
      }
      return { source, lines: tailFileLines(config.logPath, lines) };
    })
  );

  // --- Live SSE ---
  app.get('/api/events', (req, res) => {
    res.set({
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
    });
    res.flushHeaders();
    res.write(`event: status\ndata: ${JSON.stringify(getStatusPayload())}\n\n`);
    sseClients.add(res);
    const keepalive = setInterval(() => {
      try {
        res.write(': ping\n\n');
      } catch {}
    }, 25000);
    req.on('close', () => {
      clearInterval(keepalive);
      sseClients.delete(res);
    });
  });

  // --- MCP live tester (calls real /mcp endpoint) ---
  app.post(
    '/api/mcp/test',
    wrap(async (req) => {
      const toolName = String(req.body?.tool || '').trim();
      if (!toolName) throw new Error('请选择要测试的 MCP 工具');
      const args = req.body?.args && typeof req.body.args === 'object' ? req.body.args : {};
      const payload = {
        jsonrpc: '2.0',
        id: `test-${Date.now()}`,
        method: 'tools/call',
        params: { name: toolName, arguments: args },
      };
      const t0 = Date.now();
      const resp = await fetch(`http://127.0.0.1:${config.port}/mcp`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json, text/event-stream',
          Authorization: `Bearer ${config.token}`,
        },
        body: JSON.stringify(payload),
      });
      const durationMs = Date.now() - t0;
      const rawRpc = await resp.json();
      const isError = Boolean(rawRpc?.error || rawRpc?.result?.isError);
      const textContent = rawRpc?.result?.content?.[0]?.text;
      let parsedResult = rawRpc?.result ?? rawRpc?.error ?? rawRpc;
      if (typeof textContent === 'string') {
        try {
          parsedResult = JSON.parse(textContent);
        } catch {
          parsedResult = textContent;
        }
      }
      return {
        httpStatus: resp.status,
        durationMs,
        isError,
        result: parsedResult,
        rawRpc,
      };
    })
  );

  // --- Client Config Generator ---
  app.get(
    '/api/clients/snippets',
    wrap(() => buildSnippets(config, tunnelManager.getState()))
  );

  app.post(
    '/api/clients/apply-antigravity',
    wrap(() => {
      const res = applyAntigravityConfig(config);
      log(`admin updated Antigravity config: ${res.configPath}`);
      broadcast('status', getStatusPayload());
      return res;
    })
  );

  // --- OS helpers ---
  app.post(
    '/api/server/open-folder',
    wrap((req) => {
      const target = String(req.body?.target || 'root');
      let dir;
      if (target === 'root') dir = config.root;
      else if (target === 'data') dir = config.dataDir;
      else if (target === 'antigravity') dir = path.dirname(config.antigravityConfigPath);
      else throw new Error('无效的目录目标');
      fs.mkdirSync(dir, { recursive: true });
      if (process.platform === 'win32') {
        spawn('explorer.exe', [dir], { detached: true, stdio: 'ignore' }).unref();
      } else if (process.platform === 'darwin') {
        spawn('open', [dir], { detached: true, stdio: 'ignore' }).unref();
      } else {
        spawn('xdg-open', [dir], { detached: true, stdio: 'ignore' }).unref();
      }
      return { opened: dir };
    })
  );

  app.post(
    '/api/server/shutdown',
    wrap(() => {
      setTimeout(() => onShutdown('admin-request'), 200);
      return { shuttingDown: true };
    })
  );

  app.use((err, _req, res, _next) => {
    if (!res.headersSent) {
      res.status(400).json({ ok: false, error: err?.message || 'Bad request' });
    }
  });

  return { app, getStatusPayload, adminToken };
}
