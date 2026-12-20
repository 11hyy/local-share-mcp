import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export const APP_VERSION = '2.0.0';
export const SERVICE_NAME = 'local-share-mcp';

function argValue(name) {
  const i = process.argv.indexOf(`--${name}`);
  if (i >= 0 && i + 1 < process.argv.length) return process.argv[i + 1];
  const eq = process.argv.find((a) => a.startsWith(`--${name}=`));
  return eq ? eq.slice(name.length + 3) : undefined;
}

function hasFlag(name) {
  return process.argv.includes(`--${name}`);
}

export function isSeaRuntime() {
  try {
    // Node SEA sets require('node:sea').isSea() — guard for non-SEA / older Node.
    const sea = process.getBuiltinModule ? process.getBuiltinModule('node:sea') : null;
    if (sea && typeof sea.isSea === 'function') return Boolean(sea.isSea());
  } catch {}
  return false;
}

function readJsonSafe(filePath, fallback) {
  try {
    if (fs.existsSync(filePath)) {
      const raw = fs.readFileSync(filePath, 'utf8').replace(/^\uFEFF/, '');
      return JSON.parse(raw);
    }
  } catch {}
  return fallback;
}

function writeJsonAtomic(filePath, data) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tmp = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2), 'utf8');
  fs.renameSync(tmp, filePath);
}

export function maskToken(token) {
  const s = String(token || '');
  if (s.length <= 10) return s ? '*'.repeat(s.length) : '';
  return `${s.slice(0, 4)}…${s.slice(-4)}`;
}

export function initConfig() {
  const home = process.env.USERPROFILE || process.env.HOME || process.cwd();
  const dataDir = path.resolve(
    process.env.DATA_DIR ||
      argValue('data-dir') ||
      path.join(process.env.APPDATA || home, 'local-share-mcp')
  );
  fs.mkdirSync(dataDir, { recursive: true });

  const configPath = path.join(dataDir, 'config.json');
  const tokenFile = path.join(dataDir, 'token.txt');
  const oauthFile = path.resolve(
    process.env.OAUTH_STATE || path.join(dataDir, 'oauth-state.json')
  );
  const logPath = path.resolve(
    process.env.MCP_LOG || path.join(dataDir, 'server.log')
  );
  const persisted = readJsonSafe(configPath, {});

  function loadOrCreateToken() {
    try {
      const existing = fs.readFileSync(tokenFile, 'utf8').trim();
      if (existing) return existing;
    } catch {}
    const generated = crypto.randomBytes(24).toString('base64url');
    fs.writeFileSync(tokenFile, generated, { encoding: 'ascii', mode: 0o600 });
    return generated;
  }

  const envOrArgPort = process.env.MCP_PORT || argValue('port');
  const envOrArgAdminPort = process.env.MCP_ADMIN_PORT || argValue('admin-port');
  const envOrArgRoot = process.env.MCP_ROOT || argValue('root');
  const envOrArgMaxRead = process.env.MCP_MAX_READ || argValue('max-read');
  const envOrArgProvider = process.env.MCP_TUNNEL_PROVIDER || argValue('tunnel-provider');

  const port = Number(envOrArgPort || persisted.port || 3000);
  const adminPort = Number(envOrArgAdminPort || persisted.adminPort || port + 1);
  const rootRaw = path.resolve(
    envOrArgRoot || persisted.root || path.join(home, 'mcp-share')
  );
  fs.mkdirSync(rootRaw, { recursive: true });
  const root = fs.realpathSync(rootRaw);

  const allowWrite =
    process.env.MCP_ALLOW_WRITE === '1' ||
    hasFlag('allow-write') ||
    (process.env.MCP_ALLOW_WRITE !== '0' &&
      !hasFlag('read-only') &&
      Boolean(persisted.allowWrite));

  const maxReadBytes = Math.max(
    1024,
    Math.min(5_000_000, Number(envOrArgMaxRead || persisted.maxReadBytes || 400_000))
  );

  const autoTunnel =
    hasFlag('tunnel') ||
    process.env.MCP_TUNNEL === '1' ||
    (process.env.MCP_TUNNEL !== '0' && !hasFlag('no-tunnel') && Boolean(persisted.autoTunnel));

  const validProviders = new Set(['auto', 'cloudflare', 'localhost.run']);
  const rawProvider = String(envOrArgProvider || persisted.tunnelProvider || 'auto');
  const tunnelProvider = validProviders.has(rawProvider) ? rawProvider : 'auto';
  const manualTunnelUrl = String(persisted.manualTunnelUrl || '').trim();

  const token = String(
    process.env.MCP_TOKEN || argValue('token') || loadOrCreateToken()
  ).trim();
  if (!token) {
    throw new Error('MCP token could not be loaded or generated');
  }

  const noOpen = hasFlag('no-open') || hasFlag('headless') || process.env.MCP_NO_OPEN === '1';

  const state = {
    home,
    dataDir,
    configPath,
    tokenFile,
    oauthFile,
    logPath,
    port: Number.isFinite(port) && port > 0 && port < 65536 ? port : 3000,
    adminPort:
      Number.isFinite(adminPort) && adminPort > 0 && adminPort < 65536
        ? adminPort
        : 3001,
    root,
    token,
    allowWrite,
    maxReadBytes,
    autoTunnel,
    tunnelProvider,
    manualTunnelUrl,
    noOpen,
    version: APP_VERSION,
    isSea: isSeaRuntime(),
    antigravityConfigPath: path.join(home, '.gemini', 'config', 'mcp_config.json'),
  };

  function persist() {
    writeJsonAtomic(configPath, {
      port: state.port,
      adminPort: state.adminPort,
      root: state.root,
      allowWrite: state.allowWrite,
      maxReadBytes: state.maxReadBytes,
      autoTunnel: state.autoTunnel,
      tunnelProvider: state.tunnelProvider,
      manualTunnelUrl: state.manualTunnelUrl,
    });
  }

  function regenerateToken() {
    const next = crypto.randomBytes(24).toString('base64url');
    fs.writeFileSync(tokenFile, next, { encoding: 'ascii', mode: 0o600 });
    state.token = next;
    return next;
  }

  function setRoot(newRootPath) {
    const resolved = path.resolve(String(newRootPath || '').trim());
    if (!resolved) throw new Error('共享目录路径不能为空');
    fs.mkdirSync(resolved, { recursive: true });
    const st = fs.statSync(resolved);
    if (!st.isDirectory()) throw new Error('目标路径不是目录');
    const real = fs.realpathSync(resolved);
    state.root = real;
    persist();
    return real;
  }

  function updateSettings(patch = {}) {
    let restartRequired = false;
    if (patch.root !== undefined && String(patch.root).trim()) {
      setRoot(patch.root);
    }
    if (typeof patch.allowWrite === 'boolean') {
      state.allowWrite = patch.allowWrite;
    }
    if (patch.maxReadBytes !== undefined) {
      const n = Number(patch.maxReadBytes);
      if (!Number.isFinite(n) || n < 1024 || n > 5_000_000) {
        throw new Error('读取上限需在 1024 ~ 5000000 字节之间');
      }
      state.maxReadBytes = Math.floor(n);
    }
    if (typeof patch.autoTunnel === 'boolean') {
      state.autoTunnel = patch.autoTunnel;
    }
    if (patch.tunnelProvider !== undefined) {
      if (!validProviders.has(patch.tunnelProvider)) {
        throw new Error('无效的隧道模式');
      }
      state.tunnelProvider = patch.tunnelProvider;
    }
    if (patch.manualTunnelUrl !== undefined) {
      const u = String(patch.manualTunnelUrl).trim();
      if (u && !/^https?:\/\//i.test(u)) {
        throw new Error('手动隧道地址必须以 https:// 或 http:// 开头');
      }
      state.manualTunnelUrl = u;
    }
    if (patch.port !== undefined) {
      const p = Number(patch.port);
      if (!Number.isInteger(p) || p < 1 || p > 65535) {
        throw new Error('端口无效');
      }
      if (p !== state.port) {
        state.port = p;
        restartRequired = true;
      }
    }
    persist();
    return { restartRequired };
  }

  return { state, persist, regenerateToken, setRoot, updateSettings };
}
