import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

function stripAnsi(line) {
  return String(line || '')
    .slice(0, 4096)
    .replace(/\x1b\[[0-9;]*[A-Za-z]/g, '')
    .trimEnd();
}

function findInPath(binName) {
  const dirs = (process.env.PATH || '').split(path.delimiter).filter(Boolean);
  for (const d of dirs) {
    const candidate = path.join(d, binName);
    try {
      if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
        return candidate;
      }
    } catch {}
  }
  return null;
}

function isUsableBinary(filePath, minBytes = 0) {
  try {
    if (!filePath || !fs.existsSync(filePath)) return false;
    const st = fs.statSync(filePath);
    return st.isFile() && st.size >= minBytes;
  } catch {
    return false;
  }
}

export function locateCloudflared(dataDir) {
  const exeDir = path.dirname(process.execPath);
  const appData = process.env.APPDATA || '';
  const candidates = [];
  if (process.env.CLOUDFLARED_PATH) candidates.push(process.env.CLOUDFLARED_PATH);
  if (dataDir) candidates.push(path.join(dataDir, 'bin', 'cloudflared.exe'));
  if (appData) candidates.push(path.join(appData, 'local-share-mcp', 'bin', 'cloudflared.exe'));
  candidates.push(
    path.join(exeDir, 'bin', 'cloudflared.exe'),
    path.join(exeDir, 'cloudflared.exe'),
    path.join(exeDir, '..', 'bin', 'cloudflared.exe'),
    path.join(process.cwd(), 'bin', 'cloudflared.exe'),
    path.join(process.cwd(), 'cloudflared.exe')
  );
  for (const c of candidates) {
    try {
      const full = path.resolve(c);
      if (isUsableBinary(full, process.platform === 'win32' ? 10 * 1024 * 1024 : 1)) {
        return full;
      }
    } catch {}
  }
  const fromPath = findInPath(process.platform === 'win32' ? 'cloudflared.exe' : 'cloudflared');
  if (fromPath && isUsableBinary(fromPath, process.platform === 'win32' ? 10 * 1024 * 1024 : 1)) {
    return fromPath;
  }
  return null;
}

const CF_WIN_DOWNLOAD_URL =
  'https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-windows-amd64.exe';

export function downloadCloudflaredCli(dataDir, log, pushLog) {
  return new Promise((resolve) => {
    if (process.platform !== 'win32') return resolve(null);
    const binDir = path.join(dataDir, 'bin');
    fs.mkdirSync(binDir, { recursive: true });
    const target = path.join(binDir, 'cloudflared.exe');
    const part = `${target}.part`;
    const curlExe = path.join(process.env.WINDIR || 'C:\\Windows', 'System32', 'curl.exe');
    if (!fs.existsSync(curlExe)) return resolve(null);

    if (pushLog) pushLog('[tunnel] cloudflared not found, auto-downloading via curl.exe...');
    if (log) log('cloudflared missing; downloading official binary for CLI mode');
    const proc = spawn(
      curlExe,
      ['-L', '--fail', '--silent', '--show-error', '--retry', '2', '-o', part, CF_WIN_DOWNLOAD_URL],
      { windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] }
    );
    let errText = '';
    proc.stderr.on('data', (d) => {
      errText = (errText + d.toString('utf8')).slice(-1024);
    });
    proc.on('error', () => resolve(null));
    proc.on('exit', (code) => {
      if (code === 0 && isUsableBinary(part, 15 * 1024 * 1024)) {
        try {
          fs.renameSync(part, target);
          if (pushLog) pushLog(`[tunnel] downloaded cloudflared: ${target}`);
          return resolve(target);
        } catch {}
      }
      try { fs.unlinkSync(part); } catch {}
      if (pushLog) pushLog(`[tunnel] cloudflared auto-download failed (code=${code}): ${errText.trim()}`);
      resolve(null);
    });
  });
}

export function locateSsh() {
  if (process.platform === 'win32') {
    const sys = path.join(process.env.WINDIR || 'C:\\Windows', 'System32', 'OpenSSH', 'ssh.exe');
    if (fs.existsSync(sys)) return sys;
    return findInPath('ssh.exe');
  }
  return findInPath('ssh');
}

export function normalizeManualUrl(input) {
  const raw = String(input || '').trim();
  if (!raw) return '';
  let u;
  try {
    u = new URL(raw);
  } catch {
    throw new Error('URL 格式无效，请输入完整的 https://... 地址');
  }
  if (!['https:', 'http:'].includes(u.protocol)) {
    throw new Error('仅支持 https:// 或 http:// 地址');
  }
  let clean = u.toString().replace(/\/+$/, '');
  if (clean.endsWith('/mcp')) {
    clean = clean.slice(0, -4);
  }
  return clean;
}

export function createTunnelManager({ config, onUpdate, onLog, log }) {
  const maxLogs = 240;
  const tunnelLogs = [];
  let child = null;
  let activeRunId = 0;

  let state = {
    status: 'stopped', // stopped | starting | connected | error
    provider: null, // cloudflare | localhost.run | manual | null
    publicUrl: null,
    mcpUrl: null,
    startedAt: null,
    error: null,
    fallbackUsed: false,
  };

  if (config.manualTunnelUrl) {
    try {
      const base = normalizeManualUrl(config.manualTunnelUrl);
      if (base) {
        state = {
          status: 'connected',
          provider: 'manual',
          publicUrl: base,
          mcpUrl: `${base}/mcp`,
          startedAt: new Date().toISOString(),
          error: null,
          fallbackUsed: false,
        };
      }
    } catch {}
  }

  function pushLog(line) {
    const clean = stripAnsi(line);
    if (!clean) return;
    const stamped = `${new Date().toISOString()} ${clean}`;
    tunnelLogs.push(stamped);
    if (tunnelLogs.length > maxLogs) tunnelLogs.shift();
    if (onLog) onLog(stamped);
  }

  function setState(patch) {
    state = { ...state, ...patch };
    if (onUpdate) onUpdate(getState());
  }

  function getState() {
    return { ...state };
  }

  function getLogs(lines = 200) {
    return tunnelLogs.slice(-Math.max(1, Math.min(maxLogs, lines)));
  }

  function killChild() {
    if (!child) return;
    const proc = child;
    child = null;
    try {
      proc.removeAllListeners();
      proc.stdout?.removeAllListeners();
      proc.stderr?.removeAllListeners();
      if (!proc.killed) proc.kill();
    } catch {}
  }

  function stop() {
    activeRunId++;
    killChild();
    setState({
      status: 'stopped',
      provider: null,
      publicUrl: null,
      mcpUrl: null,
      startedAt: null,
      error: null,
      fallbackUsed: false,
    });
    pushLog('[tunnel] stopped');
    log('tunnel stopped');
    return getState();
  }

  function setManual(url) {
    activeRunId++;
    killChild();
    const base = normalizeManualUrl(url);
    config.manualTunnelUrl = base;
    if (!base) {
      setState({
        status: 'stopped',
        provider: null,
        publicUrl: null,
        mcpUrl: null,
        startedAt: null,
        error: null,
        fallbackUsed: false,
      });
      return getState();
    }
    setState({
      status: 'connected',
      provider: 'manual',
      publicUrl: base,
      mcpUrl: `${base}/mcp`,
      startedAt: new Date().toISOString(),
      error: null,
      fallbackUsed: false,
    });
    pushLog(`[tunnel] manual URL set: ${base}/mcp`);
    return getState();
  }

  function runProcessAttempt({ runId, provider, exe, args, urlRegex, rateLimitRegex, timeoutMs }) {
    return new Promise((resolve) => {
      let settled = false;
      let buf = '';
      const finish = (res) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve(res);
      };

      pushLog(`[tunnel] launching ${provider}: ${exe}`);
      let proc;
      try {
        proc = spawn(exe, args, {
          windowsHide: true,
          stdio: ['ignore', 'pipe', 'pipe'],
        });
      } catch (e) {
        pushLog(`[tunnel] spawn failed (${provider}): ${e?.message || e}`);
        return finish({ ok: false, error: e?.message || String(e) });
      }
      child = proc;

      const timer = setTimeout(() => {
        if (runId === activeRunId && !settled) {
          pushLog(`[tunnel] ${provider} timed out waiting for public URL`);
          killChild();
          finish({ ok: false, error: `${provider} 启动超时` });
        }
      }, timeoutMs);

      const handleChunk = (chunk) => {
        if (runId !== activeRunId) return;
        buf += chunk.toString('utf8');
        if (buf.length > 16384) buf = buf.slice(-8192);
        const lines = buf.split(/\r?\n/);
        buf = lines.pop() || '';
        for (const rawLine of lines) {
          const line = stripAnsi(rawLine);
          if (!line) continue;
          pushLog(`[${provider}] ${line}`);
          const match = urlRegex.exec(line);
          if (match) {
            const url = match[0].replace(/\/+$/, '');
            if (!settled) {
              setState({
                status: 'connected',
                provider,
                publicUrl: url,
                mcpUrl: `${url}/mcp`,
                startedAt: new Date().toISOString(),
                error: null,
              });
              log(`tunnel connected (${provider}): ${url}/mcp`);
              finish({ ok: true, url });
              return;
            }
            if (url !== state.publicUrl) {
              setState({
                status: 'connected',
                provider,
                publicUrl: url,
                mcpUrl: `${url}/mcp`,
                startedAt: new Date().toISOString(),
                error: null,
              });
              log(`tunnel rotated (${provider}): ${url}/mcp`);
            }
          }
          if (rateLimitRegex && rateLimitRegex.test(line) && !settled) {
            pushLog(`[tunnel] ${provider} rate-limited (429), switching`);
            killChild();
            finish({ ok: false, error: `${provider} 被限流 (429)` });
            return;
          }
        }
      };

      proc.stdout.on('data', handleChunk);
      proc.stderr.on('data', handleChunk);

      proc.on('error', (err) => {
        if (runId !== activeRunId) return;
        pushLog(`[tunnel] ${provider} error: ${err?.message || err}`);
        if (child === proc) child = null;
        if (settled) {
          setState({ status: 'error', error: err?.message || String(err) });
        } else {
          finish({ ok: false, error: err?.message || String(err) });
        }
      });

      proc.on('exit', (code, signal) => {
        if (runId !== activeRunId) return;
        if (child === proc) child = null;
        pushLog(`[tunnel] ${provider} exited (code=${code}, signal=${signal})`);
        if (!settled) {
          finish({ ok: false, error: `${provider} 已退出 (code=${code})` });
        } else if (state.status === 'connected' && state.provider === provider) {
          setState({
            status: 'stopped',
            publicUrl: null,
            mcpUrl: null,
            error: `${provider} 连接已断开 (code=${code})`,
          });
        }
      });
    });
  }

  async function start(providerOverride) {
    const requested = providerOverride || config.tunnelProvider || 'auto';
    const runId = ++activeRunId;
    killChild();

    setState({
      status: 'starting',
      provider: requested === 'auto' ? 'cloudflare' : requested,
      publicUrl: null,
      mcpUrl: null,
      startedAt: null,
      error: null,
      fallbackUsed: false,
    });

    let cfExe = locateCloudflared(config.dataDir);
    if (!cfExe && (requested === 'auto' || requested === 'cloudflare') && !process.argv.includes('--no-cf-download')) {
      setState({ provider: 'cloudflare', error: null });
      cfExe = await downloadCloudflaredCli(config.dataDir, log, pushLog);
      if (runId !== activeRunId) return getState();
    }
    const sshExe = locateSsh();
    let lastError = '未找到可用的隧道工具 (cloudflared 或 ssh)';

    if ((requested === 'auto' || requested === 'cloudflare') && cfExe) {
      const res = await runProcessAttempt({
        runId,
        provider: 'cloudflare',
        exe: cfExe,
        args: [
          'tunnel',
          '--url',
          `http://127.0.0.1:${config.port}`,
          '--protocol',
          'http2',
          '--no-autoupdate',
          '--loglevel',
          'info',
        ],
        urlRegex: /https:\/\/[a-z0-9-]+\.trycloudflare\.com/i,
        rateLimitRegex: /\b429\b|error code:\s*1015|too many requests|failed to request quick tunnel/i,
        timeoutMs: requested === 'auto' ? 20000 : 30000,
      });
      if (runId !== activeRunId) return getState();
      if (res.ok) return getState();
      lastError = res.error;
    } else if (requested === 'cloudflare' && !cfExe) {
      lastError = '未找到 cloudflared.exe，请放入 bin\\cloudflared.exe 或安装到 PATH';
    }

    if ((requested === 'auto' || requested === 'localhost.run') && sshExe) {
      if (requested === 'auto') {
        setState({ provider: 'localhost.run', fallbackUsed: true, error: null });
        pushLog('[tunnel] falling back to localhost.run via SSH');
      }
      const res = await runProcessAttempt({
        runId,
        provider: 'localhost.run',
        exe: sshExe,
        args: [
          '-T',
          '-o',
          'StrictHostKeyChecking=no',
          '-o',
          'UserKnownHostsFile=NUL',
          '-o',
          'BatchMode=yes',
          '-o',
          'ServerAliveInterval=15',
          '-o',
          'ServerAliveCountMax=3',
          '-R',
          `80:127.0.0.1:${config.port}`,
          'nokey@localhost.run',
        ],
        urlRegex: /https:\/\/[a-z0-9-]+\.(?:app\.)?lhr\.life/i,
        rateLimitRegex: null,
        timeoutMs: 25000,
      });
      if (runId !== activeRunId) return getState();
      if (res.ok) return getState();
      lastError = res.error;
    } else if (requested === 'localhost.run' && !sshExe) {
      lastError = '未找到 OpenSSH ssh.exe';
    }

    if (runId === activeRunId) {
      setState({
        status: 'error',
        publicUrl: null,
        mcpUrl: null,
        error: lastError,
      });
    }
    return getState();
  }

  return {
    getState,
    getLogs,
    start,
    stop,
    setManual,
    capabilities: () => ({
      hasCloudflared: Boolean(locateCloudflared(config.dataDir)),
      cloudflaredPath: locateCloudflared(config.dataDir),
      hasSsh: Boolean(locateSsh()),
    }),
  };
}
