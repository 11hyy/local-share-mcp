// Local Share MCP · Console Frontend (ES2022, Zero External Dependencies)
// Strictly escapes all dynamic strings before DOM insertion and avoids inline handlers.

const ADMIN_TOKEN =
  document.querySelector('meta[name="lsm-admin-token"]')?.getAttribute('content')?.trim() || '';

const VIEW_META = {
  overview: { title: '总览', subtitle: '桥接状态与实时遥测' },
  connect: { title: '接入向导', subtitle: 'Gemini 桌面版、Antigravity 与通用客户端配置' },
  files: { title: '共享文件', subtitle: '浏览、搜索、预览与编辑沙箱目录内容' },
  oauth: { title: 'OAuth 授权', subtitle: '已注册客户端、活跃访问令牌与一键吊销' },
  playground: { title: '工具调试', subtitle: '直接测试已注册的 MCP 工具与 JSON-RPC 回包' },
  settings: { title: '日志与设置', subtitle: '实时诊断日志、运行参数与进程管理' },
};

const MAX_FEED_ITEMS = 120;
const MAX_LOG_LINES = 600;

const state = {
  activeTab: 'overview',
  status: null,
  statusFetchedAt: 0,
  snippets: null,
  tokenRevealed: false,
  revealedToken: '',
  mcpFeed: [],
  sse: null,
  sseState: 'connecting',

  // Files state
  filesPath: '.',
  filesParent: null,
  filesEntries: [],
  filesSearchQuery: '',
  filesSortKey: 'name',
  filesSortDir: 'asc',
  editorPath: '',
  editorOriginal: '',
  editorTruncated: false,
  editorBinary: false,
  editorDirty: false,

  // OAuth state
  oauth: { clients: [], accessTokens: [], refreshTokens: [] },

  // Playground state
  selectedTool: null,

  // Logs state
  logSource: 'server',
  logs: { server: [], tunnel: [] },
  logFilter: '',
  logPaused: false,
  logLoaded: { server: false, tunnel: false },

  // Settings form dirty flag
  settingsDirty: false,
  shutdown: false,
};

// ==================== UTILITIES ====================

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function $(id) {
  return document.getElementById(id);
}

function formatBytes(bytes) {
  if (bytes === null || bytes === undefined || Number.isNaN(Number(bytes))) return '—';
  const n = Number(bytes);
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(n < 10240 ? 1 : 0)} KB`;
  if (n < 1024 * 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(2)} MB`;
  return `${(n / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

function formatDuration(sec) {
  const s = Math.max(0, Math.floor(Number(sec) || 0));
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  const rem = s % 60;
  const hh = String(h).padStart(2, '0');
  const mm = String(m).padStart(2, '0');
  const ss = String(rem).padStart(2, '0');
  return d > 0 ? `${d}d ${hh}:${mm}:${ss}` : `${hh}:${mm}:${ss}`;
}

function formatTtl(expMs) {
  if (!expMs) return '—';
  const diff = Math.floor((Number(expMs) - Date.now()) / 1000);
  if (diff <= 0) return '已过期';
  if (diff < 60) return `${diff} 秒`;
  if (diff < 3600) return `${Math.floor(diff / 60)}分 ${String(diff % 60).padStart(2, '0')}秒`;
  if (diff < 86400) {
    const h = Math.floor(diff / 3600);
    const m = Math.floor((diff % 3600) / 60);
    return `${h}小时 ${m}分`;
  }
  const d = Math.floor(diff / 86400);
  const h = Math.floor((diff % 86400) / 3600);
  return `${d}天 ${h}小时`;
}

function formatDateTime(ts) {
  if (!ts) return '—';
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return '—';
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function formatClock(ts) {
  const d = ts ? new Date(ts) : new Date();
  if (Number.isNaN(d.getTime())) return '--:--:--';
  const pad = (n) => String(n).padStart(2, '0');
  return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

function joinRelPath(base, name) {
  const cleanName = String(name || '').replace(/^[\\/]+/, '');
  if (!base || base === '.') return cleanName;
  return `${base.replace(/\/+$/, '')}/${cleanName}`;
}

function parentRelPath(p) {
  const norm = String(p || '.').replace(/\\/g, '/').replace(/\/+$/, '');
  if (!norm || norm === '.') return '.';
  const idx = norm.lastIndexOf('/');
  return idx <= 0 ? '.' : norm.slice(0, idx);
}

function baseNameOf(p) {
  const norm = String(p || '').replace(/\\/g, '/').replace(/\/+$/, '');
  const idx = norm.lastIndexOf('/');
  return idx >= 0 ? norm.slice(idx + 1) : norm;
}

function toast(message, type = 'info', durationMs = 3400) {
  const container = $('toast-container');
  const el = document.createElement('div');
  el.className = `toast is-${type}`;
  el.setAttribute('role', type === 'error' ? 'alert' : 'status');
  el.textContent = String(message || '');
  container.appendChild(el);
  window.setTimeout(() => {
    el.style.opacity = '0';
    el.style.transform = 'translateY(8px)';
    el.style.transition = 'opacity 0.18s, transform 0.18s';
    window.setTimeout(() => el.remove(), 200);
  }, durationMs);
}

async function copyText(text, label = '已复制到剪贴板') {
  const s = String(text ?? '');
  if (!s) {
    toast('没有可复制的内容', 'warn');
    return false;
  }
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(s);
    } else {
      const ta = document.createElement('textarea');
      ta.value = s;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
    }
    toast(label, 'success');
    return true;
  } catch {
    toast('复制失败，请手动选中文本复制', 'error');
    return false;
  }
}

async function apiFetch(url, options = {}) {
  const headers = { ...(options.headers || {}) };
  if (ADMIN_TOKEN) headers['X-Admin-Token'] = ADMIN_TOKEN;

  let body = options.body;
  if (body !== undefined && typeof body === 'object' && !(body instanceof FormData)) {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(body);
  }

  const res = await fetch(url, {
    ...options,
    headers,
    body,
    credentials: 'same-origin',
  });

  const text = await res.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    data = { ok: false, error: text || `HTTP ${res.status}` };
  }

  if (!res.ok || data?.ok === false) {
    const errMsg = data?.error || data?.message || `请求失败 (HTTP ${res.status})`;
    const err = new Error(errMsg);
    err.status = res.status;
    err.data = data;
    throw err;
  }
  return data;
}

function downloadBlobFile(filename, content) {
  const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// ==================== MODALS (ZERO NATIVE ALERT/CONFIRM/PROMPT) ====================

let activeModalClose = null;

function closeActiveModal() {
  if (activeModalClose) {
    const fn = activeModalClose;
    activeModalClose = null;
    fn();
  }
}

function confirmModal({
  title = '确认操作',
  message = '',
  warn = '',
  confirmText = '确认',
  cancelText = '取消',
  danger = false,
  checkboxLabel = '',
  checkboxDefault = false,
}) {
  return new Promise((resolve) => {
    closeActiveModal();
    const root = $('modal-root');
    const titleEl = $('modal-title');
    const bodyEl = $('modal-body');
    const footerEl = $('modal-footer');

    titleEl.textContent = title;
    bodyEl.innerHTML = '';
    footerEl.innerHTML = '';

    if (message) {
      const p = document.createElement('p');
      p.style.margin = '0';
      p.style.fontSize = '13px';
      p.style.color = 'var(--ink-2)';
      p.textContent = message;
      bodyEl.appendChild(p);
    }

    if (warn) {
      const alert = document.createElement('div');
      alert.className = 'inline-alert is-amber';
      alert.textContent = warn;
      bodyEl.appendChild(alert);
    }

    let checkbox = null;
    if (checkboxLabel) {
      const lbl = document.createElement('label');
      lbl.className = 'modal-checkbox-row';
      checkbox = document.createElement('input');
      checkbox.type = 'checkbox';
      checkbox.checked = checkboxDefault;
      const span = document.createElement('span');
      span.textContent = checkboxLabel;
      lbl.appendChild(checkbox);
      lbl.appendChild(span);
      bodyEl.appendChild(lbl);
    }

    const cancelBtn = document.createElement('button');
    cancelBtn.type = 'button';
    cancelBtn.className = 'btn';
    cancelBtn.textContent = cancelText;

    const okBtn = document.createElement('button');
    okBtn.type = 'button';
    okBtn.className = danger ? 'btn btn-danger' : 'btn btn-primary';
    okBtn.textContent = confirmText;

    footerEl.appendChild(cancelBtn);
    footerEl.appendChild(okBtn);

    root.hidden = false;
    okBtn.focus();

    let settled = false;
    const finish = (confirmed) => {
      if (settled) return;
      settled = true;
      root.hidden = true;
      activeModalClose = null;
      resolve(confirmed ? { confirmed: true, checked: Boolean(checkbox?.checked) } : { confirmed: false, checked: false });
    };

    activeModalClose = () => finish(false);
    cancelBtn.addEventListener('click', () => finish(false));
    okBtn.addEventListener('click', () => finish(true));
  });
}

function promptModal({
  title = '输入',
  label = '名称',
  value = '',
  placeholder = '',
  hint = '',
  confirmText = '确定',
}) {
  return new Promise((resolve) => {
    closeActiveModal();
    const root = $('modal-root');
    const titleEl = $('modal-title');
    const bodyEl = $('modal-body');
    const footerEl = $('modal-footer');

    titleEl.textContent = title;
    bodyEl.innerHTML = '';
    footerEl.innerHTML = '';

    const form = document.createElement('form');
    form.className = 'form-row';

    const lbl = document.createElement('label');
    lbl.className = 'field-label';
    lbl.setAttribute('for', 'modal-prompt-input');
    lbl.textContent = label;

    const input = document.createElement('input');
    input.id = 'modal-prompt-input';
    input.type = 'text';
    input.className = 'input mono';
    input.value = value;
    input.placeholder = placeholder;

    form.appendChild(lbl);
    form.appendChild(input);

    if (hint) {
      const h = document.createElement('p');
      h.className = 'field-hint';
      h.textContent = hint;
      form.appendChild(h);
    }

    bodyEl.appendChild(form);

    const cancelBtn = document.createElement('button');
    cancelBtn.type = 'button';
    cancelBtn.className = 'btn';
    cancelBtn.textContent = '取消';

    const okBtn = document.createElement('button');
    okBtn.type = 'submit';
    okBtn.className = 'btn btn-primary';
    okBtn.textContent = confirmText;

    footerEl.appendChild(cancelBtn);
    footerEl.appendChild(okBtn);

    root.hidden = false;
    input.focus();
    input.select();

    let settled = false;
    const finish = (val) => {
      if (settled) return;
      settled = true;
      root.hidden = true;
      activeModalClose = null;
      resolve(val);
    };

    activeModalClose = () => finish(null);
    cancelBtn.addEventListener('click', () => finish(null));
    okBtn.addEventListener('click', () => finish(input.value.trim()));
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      finish(input.value.trim());
    });
  });
}

// Local Folder Picker Modal backed by GET /api/fs/local-dirs
let fpState = { current: '', parent: null, resolve: null };

async function loadFolderPickerDir(targetPath) {
  const listEl = $('fp-dir-list');
  listEl.innerHTML = '<div class="empty-state compact">加载目录中…</div>';
  try {
    const qs = targetPath ? `?path=${encodeURIComponent(targetPath)}` : '';
    const data = await apiFetch(`/api/fs/local-dirs${qs}`);
    fpState.current = data.current || '';
    fpState.parent = data.parent || null;

    $('fp-path-input').value = fpState.current;
    $('fp-current-label').textContent = fpState.current || '—';
    $('fp-up-btn').disabled = !fpState.parent;

    const shortcutsEl = $('fp-shortcuts');
    shortcutsEl.innerHTML = '';
    for (const sc of data.shortcuts || []) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'fp-chip';
      btn.textContent = sc.label;
      btn.title = sc.path;
      btn.addEventListener('click', () => loadFolderPickerDir(sc.path));
      shortcutsEl.appendChild(btn);
    }

    const drivesEl = $('fp-drives');
    drivesEl.innerHTML = '';
    for (const drv of data.drives || []) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'fp-chip mono';
      btn.textContent = drv;
      btn.addEventListener('click', () => loadFolderPickerDir(drv));
      drivesEl.appendChild(btn);
    }

    listEl.innerHTML = '';
    const dirs = data.dirs || [];
    if (!dirs.length) {
      listEl.innerHTML = '<div class="empty-state compact">此目录下没有子文件夹</div>';
      return;
    }
    for (const dir of dirs) {
      const row = document.createElement('button');
      row.type = 'button';
      row.className = 'fp-dir-row';
      row.innerHTML =
        '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round" aria-hidden="true">' +
        '<path d="M2.5 5.5a1.5 1.5 0 0 1 1.5-1.5h3.8l1.6 2h6.6a1.5 1.5 0 0 1 1.5 1.5v7.5a1.5 1.5 0 0 1-1.5 1.5H4a1.5 1.5 0 0 1-1.5-1.5V5.5z"/>' +
        '</svg>' +
        `<span class="truncate">${escapeHtml(dir.name)}</span>`;
      row.addEventListener('click', () => loadFolderPickerDir(dir.path));
      listEl.appendChild(row);
    }
  } catch (err) {
    listEl.innerHTML = `<div class="empty-state compact text-coral">读取目录失败：${escapeHtml(err.message)}</div>`;
  }
}

function openFolderPicker(initialPath) {
  return new Promise((resolve) => {
    closeActiveModal();
    const root = $('folder-picker-root');
    fpState = { current: initialPath || '', parent: null, resolve };
    root.hidden = false;
    activeModalClose = () => {
      root.hidden = true;
      const fn = fpState.resolve;
      fpState.resolve = null;
      if (fn) fn(null);
    };
    loadFolderPickerDir(initialPath || state.status?.root || '');
    $('fp-path-input').focus();
  });
}

// ==================== THEME ====================

function applyTheme(theme) {
  const t = theme === 'light' ? 'light' : 'dark';
  document.documentElement.setAttribute('data-theme', t);
  $('theme-toggle-label').textContent = t === 'dark' ? '纸感亮色' : '深色仪盘';
  try {
    localStorage.setItem('lsm-theme', t);
  } catch {}
}

function initTheme() {
  let saved = 'dark';
  try {
    saved = localStorage.getItem('lsm-theme') || 'dark';
  } catch {}
  applyTheme(saved);
}

// ==================== NAVIGATION ====================

function switchTab(tab, updateHash = true) {
  if (!VIEW_META[tab]) tab = 'overview';
  state.activeTab = tab;

  document.querySelectorAll('.nav-item[data-tab]').forEach((btn) => {
    const active = btn.dataset.tab === tab;
    btn.classList.toggle('is-active', active);
    btn.setAttribute('aria-selected', String(active));
  });

  document.querySelectorAll('.view-panel[data-view]').forEach((panel) => {
    panel.classList.toggle('is-active', panel.dataset.view === tab);
  });

  $('topbar-title').textContent = VIEW_META[tab].title;
  $('topbar-subtitle').textContent = VIEW_META[tab].subtitle;

  if (updateHash && window.location.hash !== `#${tab}`) {
    history.replaceState(null, '', `#${tab}`);
  }

  if (tab === 'connect') loadSnippets();
  if (tab === 'files' && !state.filesEntries.length && !state.filesSearchQuery) loadFilesDir(state.filesPath);
  if (tab === 'oauth') loadOAuth();
  if (tab === 'playground') renderPlaygroundTools();
  if (tab === 'settings') {
    if (!state.logLoaded[state.logSource]) loadLogs(state.logSource);
    if (!state.settingsDirty) populateSettingsForm();
  }
}

// ==================== RENDER: STATUS / OVERVIEW ====================

function tunnelStatusMeta(t) {
  const st = t?.status || 'stopped';
  switch (st) {
    case 'running':
      return { text: '运行中', pill: 'is-emerald', dot: 'is-emerald', node: 'state-running', conduit: 'is-active', nav: 'is-running' };
    case 'starting':
      return { text: '启动中…', pill: 'is-amber', dot: 'is-amber', node: 'state-starting', conduit: 'is-starting', nav: 'is-starting' };
    case 'stopping':
      return { text: '停止中…', pill: 'is-amber', dot: 'is-amber', node: 'state-starting', conduit: 'is-starting', nav: 'is-starting' };
    case 'error':
      return { text: '异常', pill: 'is-coral', dot: 'is-coral', node: 'state-error', conduit: '', nav: 'is-error' };
    default:
      return { text: '已停止', pill: 'is-muted', dot: 'is-muted', node: '', conduit: '', nav: '' };
  }
}

function renderStatus() {
  const s = state.status;
  if (!s) return;

  const tunnel = s.tunnel || {};
  const tMeta = tunnelStatusMeta(tunnel);
  const publicMcpUrl = tunnel.mcpUrl || (tunnel.publicUrl ? `${tunnel.publicUrl.replace(/\/+$/, '')}/mcp` : '');
  const isRunning = tunnel.status === 'running' && Boolean(publicMcpUrl);
  const isBusy = tunnel.status === 'starting' || tunnel.status === 'stopping';

  // Rail
  $('rail-version').textContent = s.version ? `v${s.version}` : 'v—';
  $('rail-local-addr').textContent = `127.0.0.1:${s.port || '—'}`;
  const navDot = $('nav-tunnel-dot');
  navDot.className = `nav-indicator ${tMeta.nav}`;
  $('nav-oauth-count').textContent = String(
    (s.oauthCounts?.clients ?? 0)
  );
  $('nav-tools-count').textContent = String((s.tools || []).length);

  // Topbar quick URL & write mode
  $('top-url-dot').className = `status-dot ${tMeta.dot}`;
  $('top-url-text').textContent = isRunning ? publicMcpUrl : (tunnel.status === 'starting' ? '隧道启动中…' : '隧道未启动');
  $('btn-top-copy-url').dataset.url = publicMcpUrl;

  const writeBtn = $('btn-top-write-toggle');
  writeBtn.className = `mode-badge ${s.allowWrite ? 'is-readwrite' : 'is-readonly'}`;
  $('top-write-label').textContent = s.allowWrite ? '读写模式' : '只读模式';

  // Topology Hero
  const fallbackBadge = $('hero-fallback-badge');
  fallbackBadge.hidden = !tunnel.fallbackUsed;
  const heroBadge = $('hero-bridge-badge');
  heroBadge.className = `badge ${isRunning ? 'is-emerald' : tMeta.pill}`;
  heroBadge.textContent = isRunning ? '公网桥接已就绪' : tMeta.text;

  $('topo-oauth-clients').textContent = String(s.oauthCounts?.clients ?? 0);
  const ag = s.antigravity || {};
  $('topo-ag-state').textContent = ag.configured
    ? (ag.tokenMatches ? '已直连' : '口令待同步')
    : '未配置';
  $('topo-ag-state').className = ag.configured
    ? (ag.tokenMatches ? 'text-emerald' : 'text-amber')
    : '';

  const tunnelNode = $('topo-tunnel-node');
  tunnelNode.className = `topo-node is-tunnel ${tMeta.node}`;
  const topoPill = $('topo-tunnel-pill');
  topoPill.className = `status-pill ${tMeta.pill}`;
  topoPill.textContent = tMeta.text;

  const providerLabel =
    tunnel.provider === 'manual'
      ? '手动固定域名'
      : tunnel.provider === 'cloudflare'
        ? 'Cloudflare Quick Tunnel'
        : tunnel.provider === 'localhost.run'
          ? 'localhost.run (SSH)'
          : 'Cloudflare / localhost.run';
  $('topo-tunnel-provider').textContent = providerLabel;

  $('topo-tunnel-url').textContent = publicMcpUrl || (tunnel.status === 'starting' ? '正在分配公网域名…' : '尚未生成公网地址');
  $('topo-tunnel-url').title = publicMcpUrl || '';
  $('btn-topo-copy-url').disabled = !publicMcpUrl;
  $('conduit-left').className = `topo-conduit ${tMeta.conduit}`;

  const topoWritePill = $('topo-write-pill');
  topoWritePill.className = `status-pill ${s.allowWrite ? 'is-emerald' : 'is-amber'}`;
  topoWritePill.textContent = s.allowWrite ? '读写' : '只读';
  $('topo-local-endpoint').textContent = `127.0.0.1:${s.port || '—'}/mcp`;
  $('topo-root-path').textContent = s.root || '—';
  $('topo-root-path').title = s.root || '';

  // KPIs
  renderUptime();
  $('kpi-pid').textContent = String(s.pid ?? '—');
  $('kpi-runtime').textContent = s.isSea ? '独立 EXE' : 'Node';

  $('kpi-requests').textContent = String(s.stats?.totalRequests ?? 0);
  $('kpi-tool-calls').textContent = String(s.stats?.toolCalls ?? 0);
  $('kpi-auth-fails').textContent = String(s.stats?.authFailures ?? 0);
  $('kpi-last-tool').textContent = s.stats?.lastTool || '—';

  const oc = s.oauthCounts || {};
  $('kpi-oauth-clients').textContent = String(oc.clients ?? 0);
  $('kpi-oauth-tokens').textContent = String((oc.accessTokens ?? 0) + (oc.refreshTokens ?? 0));
  $('kpi-oauth-access').textContent = String(oc.accessTokens ?? 0);
  $('kpi-oauth-refresh').textContent = String(oc.refreshTokens ?? 0);

  const kpiWrite = $('btn-kpi-write-toggle');
  kpiWrite.classList.toggle('is-write', Boolean(s.allowWrite));
  $('kpi-write-mode').textContent = s.allowWrite ? '读写模式' : '只读保护';
  $('kpi-write-mode').className = `kpi-value ${s.allowWrite ? 'text-emerald' : 'text-amber'}`;
  $('kpi-write-desc').textContent = s.allowWrite
    ? '允许新建、修改和追加共享文件'
    : '仅允许浏览、搜索和读取文本';

  // Tunnel Control Card
  const tPill = $('tunnel-status-pill');
  tPill.className = `status-pill ${tMeta.pill}`;
  tPill.textContent = tMeta.text;

  const provSelect = $('tunnel-provider-select');
  if (document.activeElement !== provSelect && s.tunnelProvider) {
    provSelect.value = s.tunnelProvider;
  }

  $('btn-tunnel-start').disabled = isBusy || (tunnel.status === 'running' && tunnel.provider !== 'manual');
  $('btn-tunnel-start').textContent = tunnel.status === 'starting' ? '启动中…' : '启动隧道';
  $('btn-tunnel-stop').disabled = tunnel.status === 'stopped' || tunnel.status === 'stopping';

  const cfChip = $('cap-cloudflared');
  cfChip.textContent = s.hasCloudflared ? 'cloudflared: 已就绪' : 'cloudflared: 未安装';
  cfChip.className = `cap-chip ${s.hasCloudflared ? 'is-ok' : 'is-missing'}`;

  const sshChip = $('cap-ssh');
  sshChip.textContent = s.hasSsh ? 'ssh: 已就绪' : 'ssh: 未安装';
  sshChip.className = `cap-chip ${s.hasSsh ? 'is-ok' : 'is-missing'}`;

  $('tunnel-mcp-url').textContent = publicMcpUrl || (tunnel.status === 'starting' ? '等待隧道分配地址…' : '尚未启动');
  $('tunnel-mcp-url').title = publicMcpUrl || '';
  $('btn-copy-tunnel-url').disabled = !publicMcpUrl;

  const errBox = $('tunnel-error-box');
  if (tunnel.error) {
    errBox.textContent = tunnel.error;
    errBox.hidden = false;
  } else {
    errBox.hidden = true;
  }

  const manualInput = $('manual-tunnel-url');
  if (document.activeElement !== manualInput) {
    manualInput.value = s.manualTunnelUrl || '';
  }

  // Folder & Token Card
  $('ov-write-switch').checked = Boolean(s.allowWrite);
  $('ov-root-path').textContent = s.root || '—';
  $('ov-root-path').title = s.root || '';
  $('ov-token-file').textContent = s.tokenFile || 'token.txt';

  if (!state.tokenRevealed) {
    $('ov-token-display').textContent = s.tokenPreview || '••••••••••••';
    $('btn-token-reveal').textContent = '显示';
  }

  // Antigravity status on Connect view if visible/loaded
  const agPill = $('conn-ag-pill');
  agPill.className = `status-pill ${ag.configured ? (ag.tokenMatches ? 'is-emerald' : 'is-amber') : 'is-muted'}`;
  agPill.textContent = ag.configured
    ? (ag.tokenMatches ? '已配置 · 口令匹配' : '已配置 · 口令需同步')
    : '尚未配置';
  $('conn-ag-path').textContent = ag.configPath || '—';
  $('conn-ag-path').title = ag.configPath || '';
  $('conn-ag-match').textContent = ag.configured
    ? (ag.tokenMatches ? '一致' : '不一致（请重新写入）')
    : '未写入';
  $('conn-ag-match').className = ag.configured
    ? (ag.tokenMatches ? 'text-emerald' : 'text-amber')
    : '';

  // Runtime info in Settings
  $('info-data-dir').textContent = s.dataDir || '—';
  $('info-version').textContent = s.version ? `v${s.version}` : '—';
  $('info-sea').textContent = s.isSea ? 'Windows 独立可执行文件 (SEA)' : 'Node.js 脚本进程';
  $('info-node').textContent = s.nodeVersion || '—';
  $('info-platform').textContent = `${s.platform || '—'} / ${s.arch || '—'}`;
  $('info-ports').textContent = `MCP ${s.port || '—'} · 控制台 ${s.adminPort || '—'}`;
  $('info-cloudflared').textContent = s.cloudflaredPath || (s.hasCloudflared ? 'PATH 内可用' : '未检测到');

  if (!state.settingsDirty && state.activeTab !== 'settings') {
    populateSettingsForm();
  }
  if (state.activeTab === 'playground') {
    renderPlaygroundTools();
  }
}

function renderUptime() {
  const s = state.status;
  if (!s) return;
  let sec = Number(s.uptimeSec) || 0;
  if (state.statusFetchedAt) {
    sec += Math.floor((Date.now() - state.statusFetchedAt) / 1000);
  }
  $('kpi-uptime').textContent = formatDuration(sec);
}

function populateSettingsForm() {
  const s = state.status;
  if (!s) return;
  $('cfg-root').value = s.root || '';
  $('cfg-max-read').value = String(s.maxReadBytes || 400000);
  $('cfg-tunnel-provider').value = s.tunnelProvider || 'auto';
  $('cfg-manual-url').value = s.manualTunnelUrl || '';
  $('cfg-auto-tunnel').checked = Boolean(s.autoTunnel);
  $('cfg-allow-write').checked = Boolean(s.allowWrite);
  state.settingsDirty = false;
}

async function fetchStatus(silent = false) {
  try {
    const data = await apiFetch('/api/status');
    state.status = data;
    state.statusFetchedAt = Date.now();
    renderStatus();
    if (!state.selectedTool && Array.isArray(data.tools) && data.tools.length) {
      selectPlaygroundTool(data.tools[0].name);
    }
    return data;
  } catch (err) {
    if (!silent) toast(`刷新状态失败：${err.message}`, 'error');
    return null;
  }
}

async function toggleWriteMode(nextValue) {
  const prev = Boolean(state.status?.allowWrite);
  try {
    const res = await apiFetch('/api/config', {
      method: 'POST',
      body: { allowWrite: Boolean(nextValue) },
    });
    if (res.status) {
      state.status = res.status;
      state.statusFetchedAt = Date.now();
    } else if (state.status) {
      state.status.allowWrite = Boolean(nextValue);
    }
    renderStatus();
    if (!state.settingsDirty) populateSettingsForm();
    toast(nextValue ? '已开启读写模式' : '已切换为只读保护模式', 'success');
    if (state.activeTab === 'connect') loadSnippets();
  } catch (err) {
    $('ov-write-switch').checked = prev;
    toast(`切换读写模式失败：${err.message}`, 'error');
  }
}

// ==================== MCP FEED ====================

function pushMcpEvent(evt) {
  if (!evt) return;
  const item = typeof evt === 'object' ? evt : { tool: String(evt), status: 200, ts: Date.now() };
  state.mcpFeed.unshift(item);
  if (state.mcpFeed.length > MAX_FEED_ITEMS) state.mcpFeed.length = MAX_FEED_ITEMS;
  renderMcpFeed();
}

function renderMcpFeed() {
  const list = $('mcp-feed-list');
  $('feed-count-badge').textContent = `${state.mcpFeed.length} 条`;

  if (!state.mcpFeed.length) {
    list.innerHTML =
      '<div class="empty-state compact">等待 MCP 请求到达… 调用任意工具或前往「工具调试」运行一次测试即可实时显示。</div>';
    return;
  }

  list.innerHTML = state.mcpFeed
    .map((item) => {
      const time = escapeHtml(formatClock(item.timestamp || item.ts || item.time || Date.now()));
      const method = escapeHtml(item.method || 'MCP');
      const tool = escapeHtml(item.tool || item.name || item.path || '—');
      const code = Number(item.status ?? item.statusCode ?? 200);
      const isErr = item.isError || code >= 400;
      const dur =
        item.durationMs !== undefined && item.durationMs !== null
          ? `${Number(item.durationMs)} ms`
          : '—';
      return (
        `<div class="feed-row">` +
        `<span class="feed-time mono">${time}</span>` +
        `<span class="feed-method mono">${method}</span>` +
        `<span class="feed-tool mono" title="${tool}">${tool}</span>` +
        `<span class="feed-status mono ${isErr ? 'is-err' : 'is-ok'}">${escapeHtml(isErr ? (code >= 400 ? code : 'ERR') : code)}</span>` +
        `<span class="feed-dur mono">${escapeHtml(dur)}</span>` +
        `</div>`
      );
    })
    .join('');
}

// ==================== CONNECT VIEW ====================

async function loadSnippets() {
  try {
    const data = await apiFetch('/api/clients/snippets');
    state.snippets = data;

    const hasPub = Boolean(data.hasPublicUrl && data.geminiUrl);
    $('conn-gemini-warning').hidden = hasPub;
    const gPill = $('conn-gemini-pill');
    gPill.className = `status-pill ${hasPub ? 'is-emerald' : 'is-amber'}`;
    gPill.textContent = hasPub ? '公网地址已就绪' : '等待公网隧道';

    $('conn-gemini-url').textContent = hasPub ? data.geminiUrl : '尚未生成公网地址';
    $('btn-conn-copy-gemini').disabled = !hasPub;

    $('conn-ag-json').textContent = data.antigravityJson || '';
    $('conn-generic-json').textContent = data.genericMcpJson || '';
    $('conn-curl-cmd').textContent = data.curlCmd || '';
    $('conn-cli-cmd').textContent = data.cliCmd || '';
    $('conn-ps-cmd').textContent = data.psLaunchCmd || '';
  } catch (err) {
    toast(`获取接入片段失败：${err.message}`, 'error');
  }
}

async function applyAntigravityConfig() {
  const btn = $('btn-apply-ag');
  const box = $('conn-ag-result');
  btn.disabled = true;
  box.hidden = true;
  try {
    const res = await apiFetch('/api/clients/apply-antigravity', { method: 'POST' });
    const msg = res.backupPath
      ? `已写入 Antigravity 配置（${res.url}），原配置已备份至：${res.backupPath}`
      : `已写入 Antigravity 配置（${res.url}）。`;
    box.className = 'inline-alert is-emerald';
    box.textContent = msg;
    box.hidden = false;
    toast('已成功写入 Antigravity 配置', 'success');
    await fetchStatus(true);
    await loadSnippets();
  } catch (err) {
    box.className = 'inline-alert is-error';
    box.textContent = `写入失败：${err.message}`;
    box.hidden = false;
    toast(`写入失败：${err.message}`, 'error');
  } finally {
    btn.disabled = false;
  }
}

function downloadLaunchBat() {
  const cmd = state.snippets?.cliCmd || 'local-share-mcp.exe';
  const script = [
    '@echo off',
    'chcp 65001 >nul',
    'title Local Share MCP',
    'echo Starting Local Share MCP...',
    cmd,
    'pause',
    '',
  ].join('\r\n');
  downloadBlobFile('start-local-share-mcp.bat', script);
  toast('已生成 start-local-share-mcp.bat', 'success');
}

function downloadLaunchPs1() {
  const cmd = state.snippets?.psLaunchCmd || state.snippets?.cliCmd || '.\\local-share-mcp.exe';
  const script = [
    '# Local Share MCP Launcher (Generated by Console)',
    '$ErrorActionPreference = "Stop"',
    'Write-Host "Starting Local Share MCP..." -ForegroundColor Cyan',
    cmd,
    '',
  ].join('\r\n');
  downloadBlobFile('start-local-share-mcp.ps1', script);
  toast('已生成 start-local-share-mcp.ps1', 'success');
}

// ==================== FILES VIEW ====================

async function confirmDiscardEditorIfDirty() {
  if (!state.editorDirty) return true;
  const res = await confirmModal({
    title: '放弃未保存的更改？',
    message: `文件「${state.editorPath}」有未保存的编辑内容。继续操作将丢失这些更改。`,
    confirmText: '放弃更改',
    danger: true,
  });
  return res.confirmed;
}

function updateEditorDirtyState() {
  const textarea = $('editor-textarea');
  const dirty = !state.editorBinary && Boolean(state.editorPath) && textarea.value !== state.editorOriginal;
  state.editorDirty = dirty;
  $('editor-dirty-badge').hidden = !dirty;
  $('btn-editor-discard').disabled = !dirty;
}

function renderBreadcrumbs() {
  const el = $('files-breadcrumbs');
  if (state.filesSearchQuery) {
    el.innerHTML =
      `<button type="button" class="crumb-btn" data-crumb=".">根目录</button>` +
      `<span class="crumb-sep">/</span>` +
      `<span class="crumb-btn is-current">搜索: ${escapeHtml(state.filesSearchQuery)}</span>`;
    return;
  }

  const norm = String(state.filesPath || '.').replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
  const parts = !norm || norm === '.' ? [] : norm.split('/');
  let html = `<button type="button" class="crumb-btn ${parts.length === 0 ? 'is-current' : ''}" data-crumb=".">根目录</button>`;
  let acc = '';
  parts.forEach((part, idx) => {
    acc = acc ? `${acc}/${part}` : part;
    const isLast = idx === parts.length - 1;
    html += `<span class="crumb-sep">/</span>`;
    html += `<button type="button" class="crumb-btn ${isLast ? 'is-current' : ''}" data-crumb="${escapeHtml(acc)}">${escapeHtml(part)}</button>`;
  });
  el.innerHTML = html;
}

function getSortedFileEntries() {
  const copy = [...state.filesEntries];
  const dir = state.filesSortDir === 'desc' ? -1 : 1;
  const key = state.filesSortKey;
  copy.sort((a, b) => {
    const aDir = a.type === 'dir' ? 1 : 0;
    const bDir = b.type === 'dir' ? 1 : 0;
    if (aDir !== bDir) return bDir - aDir;
    if (key === 'size') {
      return ((Number(a.size) || 0) - (Number(b.size) || 0)) * dir;
    }
    if (key === 'mtime') {
      const ta = a.mtime ? new Date(a.mtime).getTime() : 0;
      const tb = b.mtime ? new Date(b.mtime).getTime() : 0;
      return (ta - tb) * dir;
    }
    return String(a.name || a.relPath || '').localeCompare(String(b.name || b.relPath || ''), 'zh-CN') * dir;
  });
  return copy;
}

function renderFilesList() {
  const body = $('files-list-body');
  const entries = getSortedFileEntries();

  document.querySelectorAll('.sort-btn[data-sort]').forEach((btn) => {
    const active = btn.dataset.sort === state.filesSortKey;
    btn.classList.toggle('is-active', active);
    const arrow = btn.querySelector('.sort-arrow');
    if (arrow) arrow.textContent = active ? (state.filesSortDir === 'asc' ? '↑' : '↓') : '';
  });

  if (!entries.length) {
    body.innerHTML = state.filesSearchQuery
      ? '<div class="empty-state">未找到匹配的文件或文件夹</div>'
      : '<div class="empty-state">此目录为空</div>';
    $('files-list-meta').textContent = '0 项';
    return;
  }

  body.innerHTML = entries
    .map((entry) => {
      const isDir = entry.type === 'dir';
      const rel = entry.relPath || entry.path || entry.name;
      const label = state.filesSearchQuery ? rel : (entry.name || baseNameOf(rel));
      const selected = !isDir && state.editorPath === rel;
      const icon = isDir
        ? '<svg class="file-icon is-dir" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"><path d="M2.5 5.5a1.5 1.5 0 0 1 1.5-1.5h3.8l1.6 2h6.6a1.5 1.5 0 0 1 1.5 1.5v7.5a1.5 1.5 0 0 1-1.5 1.5H4a1.5 1.5 0 0 1-1.5-1.5V5.5z"/></svg>'
        : '<svg class="file-icon" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"><path d="M5 2.5h6.5L15.5 6.5v11H5z"/><path d="M11 2.5v4h4.5"/></svg>';
      return (
        `<div class="file-row ${selected ? 'is-selected' : ''}" data-rel="${escapeHtml(rel)}" data-type="${escapeHtml(entry.type)}">` +
        `<div class="file-name-cell">${icon}<span class="file-name-text" title="${escapeHtml(rel)}">${escapeHtml(label)}</span></div>` +
        `<span class="file-size mono">${isDir ? '—' : escapeHtml(formatBytes(entry.size))}</span>` +
        `<span class="file-mtime mono">${escapeHtml(formatDateTime(entry.mtime))}</span>` +
        `<div class="file-row-actions">` +
        `<button type="button" class="row-act-btn" data-file-action="rename" data-rel="${escapeHtml(rel)}" title="重命名 / 移动" aria-label="重命名或移动">` +
        `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M11.5 2.5l2 2-8 8H3.5v-2l8-8z"/></svg>` +
        `</button>` +
        `<button type="button" class="row-act-btn is-danger" data-file-action="delete" data-rel="${escapeHtml(rel)}" data-type="${escapeHtml(entry.type)}" title="删除" aria-label="删除">` +
        `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M2.5 4.2h11M6 4.2V2.8h4v1.4M4.3 4.2l.6 9h6.2l.6-9"/></svg>` +
        `</button>` +
        `</div>` +
        `</div>`
      );
    })
    .join('');

  $('files-list-meta').textContent = state.filesSearchQuery
    ? `搜索匹配 ${entries.length} 项`
    : `共 ${entries.length} 项`;
}

async function loadFilesDir(relPath = '.') {
  state.filesSearchQuery = '';
  $('btn-files-clear-search').hidden = true;
  $('files-search-input').value = '';
  $('files-list-body').innerHTML = '<div class="empty-state">加载目录中…</div>';

  try {
    const data = await apiFetch(`/api/files?path=${encodeURIComponent(relPath)}&limit=300`);
    state.filesPath = data.path || '.';
    state.filesParent = data.parent ?? (state.filesPath === '.' ? null : parentRelPath(state.filesPath));
    state.filesEntries = (data.entries || []).map((e) => ({
      name: e.name,
      relPath: e.relPath || joinRelPath(data.path || '.', e.name),
      type: e.type,
      size: e.size,
      mtime: e.mtime,
    }));
    $('btn-files-up').disabled = !state.filesParent || state.filesPath === '.';
    renderBreadcrumbs();
    renderFilesList();
  } catch (err) {
    $('files-list-body').innerHTML = `<div class="empty-state text-coral">加载失败：${escapeHtml(err.message)}</div>`;
    toast(`读取目录失败：${err.message}`, 'error');
  }
}

async function searchFiles(query) {
  const q = String(query || '').trim();
  if (!q) {
    loadFilesDir(state.filesPath);
    return;
  }
  state.filesSearchQuery = q;
  $('btn-files-clear-search').hidden = false;
  $('files-list-body').innerHTML = '<div class="empty-state">搜索中…</div>';
  try {
    const data = await apiFetch(
      `/api/files/search?query=${encodeURIComponent(q)}&path=${encodeURIComponent(state.filesPath || '.')}&maxDepth=5&limit=100`
    );
    state.filesEntries = (data.matches || []).map((m) => ({
      name: baseNameOf(m.path),
      relPath: m.path,
      type: m.type,
      size: m.size,
      mtime: m.mtime,
    }));
    renderBreadcrumbs();
    renderFilesList();
  } catch (err) {
    toast(`搜索失败：${err.message}`, 'error');
  }
}

async function openFileInEditor(relPath) {
  if (!(await confirmDiscardEditorIfDirty())) return;
  const alertEl = $('editor-alert');
  const ta = $('editor-textarea');
  alertEl.hidden = true;
  $('editor-file-path').textContent = relPath;
  $('editor-file-meta').textContent = '读取中…';

  try {
    const data = await apiFetch(`/api/files/read?path=${encodeURIComponent(relPath)}&maxBytes=200000`);
    state.editorPath = data.path || relPath;
    state.editorTruncated = Boolean(data.truncated);
    state.editorBinary = Boolean(data.isBinary);
    state.editorOriginal = data.isBinary ? '' : (data.content ?? '');
    state.editorDirty = false;

    $('editor-file-path').textContent = state.editorPath;
    $('editor-file-meta').textContent = `${formatBytes(data.size)}${data.truncated ? ' · 已截断预览' : ''}${data.isBinary ? ' · 二进制文件' : ''}`;

    if (data.isBinary) {
      ta.value = '';
      ta.disabled = true;
      $('btn-editor-save').disabled = true;
      $('btn-editor-append').disabled = true;
      alertEl.textContent = '检测到二进制文件，暂不支持在线文本编辑。';
      alertEl.hidden = false;
    } else {
      ta.value = state.editorOriginal;
      // Read back normalized value because <textarea> normalizes CRLF -> LF on Windows files.
      state.editorOriginal = ta.value;
      ta.disabled = false;
      $('btn-editor-save').disabled = false;
      $('btn-editor-append').disabled = false;
      if (data.truncated) {
        alertEl.textContent =
          '文件超过预览上限（200 KB），当前仅显示开头部分。直接「保存」会覆盖完整文件，请谨慎操作或改用「追加保存」。';
        alertEl.hidden = false;
      }
    }
    updateEditorDirtyState();
    renderFilesList();
  } catch (err) {
    $('editor-file-meta').textContent = '读取失败';
    ta.disabled = true;
    $('btn-editor-save').disabled = true;
    $('btn-editor-append').disabled = true;
    toast(`读取文件失败：${err.message}`, 'error');
  }
}

async function saveEditorFile(append = false) {
  if (!state.editorPath || state.editorBinary) return;
  if (!append && state.editorTruncated) {
    const ok = await confirmModal({
      title: '确认覆盖已截断的大文件？',
      message: `「${state.editorPath}」仅加载了前 200 KB，直接保存会丢失未加载的尾部内容。`,
      confirmText: '仍要覆盖保存',
      danger: true,
    });
    if (!ok.confirmed) return;
  }

  try {
    const content = $('editor-textarea').value;
    const res = await apiFetch('/api/files/write', {
      method: 'POST',
      body: { path: state.editorPath, content, append },
    });
    toast(append ? `已追加保存：${res.path}` : `已保存：${res.path}（${formatBytes(res.size)}）`, 'success');
    if (append) {
      state.editorDirty = false;
      await openFileInEditor(state.editorPath);
    } else {
      state.editorOriginal = content;
      state.editorTruncated = false;
      $('editor-alert').hidden = true;
      $('editor-file-meta').textContent = formatBytes(res.size);
      updateEditorDirtyState();
    }
    if (!state.filesSearchQuery) loadFilesDir(state.filesPath);
  } catch (err) {
    toast(`保存失败：${err.message}`, 'error');
  }
}

// ==================== OAUTH VIEW ====================

async function loadOAuth() {
  try {
    const data = await apiFetch('/api/oauth');
    state.oauth = {
      clients: data.clients || [],
      accessTokens: data.accessTokens || [],
      refreshTokens: data.refreshTokens || [],
    };
    renderOAuth();
  } catch (err) {
    toast(`加载 OAuth 信息失败：${err.message}`, 'error');
  }
}

function renderOAuth() {
  const { clients, accessTokens, refreshTokens } = state.oauth;
  $('oauth-summary-badge').textContent = `${clients.length} 客户端 · ${accessTokens.length} 访问令牌 · ${refreshTokens.length} 刷新令牌`;
  $('oauth-access-badge').textContent = String(accessTokens.length);
  $('oauth-refresh-badge').textContent = String(refreshTokens.length);

  const tbody = $('oauth-clients-tbody');
  if (!clients.length) {
    tbody.innerHTML = '<tr><td colspan="6" class="empty-cell">暂无已注册的 OAuth 客户端</td></tr>';
  } else {
    tbody.innerHTML = clients
      .map((c) => {
        const uris = (c.redirect_uris || [])
          .map((u) => `<span class="uri-chip mono">${escapeHtml(u)}</span>`)
          .join('');
        const activeA = c.activeAccess ?? 0;
        const activeR = c.activeRefresh ?? 0;
        return (
          `<tr>` +
          `<td><strong>${escapeHtml(c.client_name || '(未命名客户端)')}</strong><div class="client-sub mono">${escapeHtml(c.client_id)}</div></td>` +
          `<td><div class="uri-chip-list">${uris || '—'}</div></td>` +
          `<td><span class="badge mono">${escapeHtml(c.token_endpoint_auth_method || 'none')}</span></td>` +
          `<td class="mono">${escapeHtml(formatDateTime(c.created_at))}</td>` +
          `<td class="align-right mono">A: ${activeA} · R: ${activeR}</td>` +
          `<td class="align-right"><button type="button" class="btn btn-sm btn-danger-outline" data-revoke-client="${escapeHtml(c.client_id)}" data-client-name="${escapeHtml(c.client_name || c.client_id)}">吊销客户端</button></td>` +
          `</tr>`
        );
      })
      .join('');
  }

  renderTokenList('oauth-access-list', accessTokens, 'access');
  renderTokenList('oauth-refresh-list', refreshTokens, 'refresh');
}

function renderTokenList(containerId, list, type) {
  const el = $(containerId);
  if (!list.length) {
    el.innerHTML = `<div class="empty-state compact">${type === 'access' ? '暂无活跃访问令牌' : '暂无活跃刷新令牌'}</div>`;
    return;
  }
  el.innerHTML = list
    .map((t) => {
      const exp = t.exp ?? t.expiresAt;
      const ttl = formatTtl(exp);
      return (
        `<div class="token-item">` +
        `<div class="token-item-main">` +
        `<div class="token-item-top">` +
        `<code class="mono">${escapeHtml(t.preview || '****')}</code>` +
        `<span class="badge mono">ID ${escapeHtml(t.id)}</span>` +
        `<span class="badge is-cerulean mono">${escapeHtml(t.scope || 'mcp')}</span>` +
        `</div>` +
        `<div class="token-item-meta">${escapeHtml(t.client_name || t.client_id || '未知客户端')} · 剩余 <span class="mono ttl-countdown" data-exp="${escapeHtml(exp || '')}">${escapeHtml(ttl)}</span> · 最近使用 ${escapeHtml(formatDateTime(t.last_used_at))}</div>` +
        `</div>` +
        `<button type="button" class="btn btn-sm btn-danger-outline" data-revoke-token="${escapeHtml(t.id)}" data-token-type="${type}">吊销</button>` +
        `</div>`
      );
    })
    .join('');
}

function tickOAuthCountdowns() {
  if (state.activeTab !== 'oauth') return;
  document.querySelectorAll('.ttl-countdown[data-exp]').forEach((el) => {
    const exp = Number(el.dataset.exp);
    if (exp) el.textContent = formatTtl(exp);
  });
}

// ==================== PLAYGROUND VIEW ====================

function defaultArgsForTool(tool) {
  if (!tool) return {};
  if (tool.sampleArgs && typeof tool.sampleArgs === 'object') return tool.sampleArgs;
  switch (tool.name) {
    case 'list_files':
      return { path: '.', limit: 50 };
    case 'read_text_file':
      return { path: 'README.md', max_bytes: 50000 };
    case 'find_files':
      return { query: 'txt', path: '.', max_depth: 4, limit: 30 };
    case 'write_text_file':
      return { path: 'notes.txt', content: 'Hello from Local Share MCP\n', append: false };
    default:
      return {};
  }
}

function renderPlaygroundTools() {
  const tools = state.status?.tools || [];
  const list = $('playground-tool-list');
  if (!tools.length) {
    list.innerHTML = '<div class="empty-state compact">暂无已注册工具</div>';
    return;
  }
  if (!state.selectedTool || !tools.some((t) => t.name === state.selectedTool)) {
    state.selectedTool = tools[0].name;
  }

  list.innerHTML = tools
    .map((t) => {
      const active = t.name === state.selectedTool;
      const isWrite = String(t.mode || '').toLowerCase() === 'write';
      const enabled = t.enabled !== false;
      return (
        `<button type="button" class="tool-card-btn ${active ? 'is-active' : ''}" data-pg-tool="${escapeHtml(t.name)}">` +
        `<div class="tool-card-top">` +
        `<span class="tool-card-name mono truncate">${escapeHtml(t.name)}</span>` +
        `<span class="status-dot ${enabled ? 'is-emerald' : 'is-muted'}" title="${enabled ? '已启用' : '已禁用'}"></span>` +
        `</div>` +
        `<div class="tool-card-top">` +
        `<span class="tool-card-title">${escapeHtml(t.title || '')}</span>` +
        `<span class="badge ${isWrite ? 'is-emerald' : 'is-amber'}">${isWrite ? '写' : '读'}</span>` +
        `</div>` +
        `</button>`
      );
    })
    .join('');

  renderSelectedPlaygroundTool();
}

function renderSelectedPlaygroundTool() {
  const tools = state.status?.tools || [];
  const tool = tools.find((t) => t.name === state.selectedTool);
  if (!tool) return;

  const isWrite = String(tool.mode || '').toLowerCase() === 'write';
  const enabled = tool.enabled !== false;

  $('pg-tool-mode-eye').textContent = isWrite ? 'WRITE TOOL · 写入工具' : 'READ TOOL · 只读工具';
  $('pg-tool-name').textContent = tool.name;
  $('pg-tool-desc').textContent = tool.description || tool.title || '';

  const statePill = $('pg-tool-state');
  statePill.className = `status-pill ${enabled ? 'is-emerald' : 'is-muted'}`;
  statePill.textContent = enabled ? '已启用' : '未启用';

  $('pg-write-hint').hidden = !(isWrite && !enabled);
  $('btn-pg-run').disabled = false;
}

function selectPlaygroundTool(name) {
  state.selectedTool = name;
  const tool = (state.status?.tools || []).find((t) => t.name === name);
  if (tool) {
    $('pg-args-input').value = JSON.stringify(defaultArgsForTool(tool), null, 2);
    $('pg-args-error').hidden = true;
  }
  renderPlaygroundTools();
}

async function runPlaygroundTest() {
  const toolName = state.selectedTool;
  if (!toolName) return;

  const errEl = $('pg-args-error');
  errEl.hidden = true;

  let args = {};
  const rawArgs = $('pg-args-input').value.trim();
  if (rawArgs) {
    try {
      args = JSON.parse(rawArgs);
      if (args === null || typeof args !== 'object' || Array.isArray(args)) {
        throw new Error('参数必须是 JSON 对象，例如 {}');
      }
    } catch (err) {
      errEl.textContent = `JSON 解析错误：${err.message}`;
      errEl.hidden = false;
      return;
    }
  }

  const runBtn = $('btn-pg-run');
  runBtn.disabled = true;
  runBtn.textContent = '执行中…';
  $('pg-result-status').className = 'status-pill is-amber';
  $('pg-result-status').textContent = '请求中';

  try {
    const res = await apiFetch('/api/mcp/test', {
      method: 'POST',
      body: { tool: toolName, args },
    });
    $('pg-latency').textContent = `${res.durationMs ?? '—'} ms`;
    const isErr = Boolean(res.isError);
    $('pg-result-status').className = `status-pill ${isErr ? 'is-coral' : 'is-emerald'}`;
    $('pg-result-status').textContent = isErr ? '返回错误 (isError)' : '执行成功';

    let formatted = '';
    const firstText = res.result?.content?.[0]?.text;
    if (typeof firstText === 'string') {
      try {
        formatted = JSON.stringify(JSON.parse(firstText), null, 2);
      } catch {
        formatted = firstText;
      }
    } else if (typeof res.result === 'string') {
      formatted = res.result;
    } else {
      formatted = JSON.stringify(res.result ?? res, null, 2);
    }
    $('pg-result-output').textContent = formatted;
    $('pg-raw-rpc').textContent = JSON.stringify(res.rawRpc ?? res, null, 2);
  } catch (err) {
    $('pg-result-status').className = 'status-pill is-coral';
    $('pg-result-status').textContent = '调用失败';
    $('pg-result-output').textContent = err.message;
    $('pg-raw-rpc').textContent = JSON.stringify(err.data || { error: err.message }, null, 2);
    toast(`测试调用失败：${err.message}`, 'error');
  } finally {
    runBtn.disabled = false;
    runBtn.textContent = '运行测试';
  }
}

// ==================== LOGS & SETTINGS ====================

function classifyLogLine(line) {
  const low = String(line).toLowerCase();
  if (low.includes('[error]') || low.includes('fatal') || low.includes('exception') || low.includes('failed')) {
    return 'is-error';
  }
  if (low.includes('[warn]') || low.includes('warning') || low.includes('fallback')) {
    return 'is-warn';
  }
  if (low.includes('listening') || low.includes('connected') || low.includes('running') || low.includes('ready')) {
    return 'is-ok';
  }
  return '';
}

function getVisibleLogLines() {
  const sourceLines = state.logs[state.logSource] || [];
  const filter = state.logFilter.trim().toLowerCase();
  if (!filter) return sourceLines;
  return sourceLines.filter((line) => String(line).toLowerCase().includes(filter));
}

function renderLogs() {
  const viewer = $('log-viewer');
  const all = state.logs[state.logSource] || [];
  const visible = getVisibleLogLines();

  if (!visible.length) {
    viewer.innerHTML = all.length
      ? '<div class="empty-state compact">没有匹配关键字的日志行</div>'
      : '<div class="empty-state compact">暂无日志输出</div>';
  } else {
    viewer.innerHTML = visible
      .map((line) => `<div class="log-line ${classifyLogLine(line)}">${escapeHtml(line)}</div>`)
      .join('');
  }

  $('log-stats').textContent = `显示 ${visible.length} / ${all.length} 行`;
  $('log-scroll-state').textContent = state.logPaused ? '自动滚屏已暂停' : '自动滚屏已开启';
  if (!state.logPaused) {
    viewer.scrollTop = viewer.scrollHeight;
  }
}

async function loadLogs(source) {
  try {
    const data = await apiFetch(`/api/logs?source=${encodeURIComponent(source)}&lines=200`);
    state.logs[source] = Array.isArray(data.lines) ? data.lines.slice(-MAX_LOG_LINES) : [];
    state.logLoaded[source] = true;
    if (source === state.logSource) renderLogs();
  } catch (err) {
    toast(`加载 ${source} 日志失败：${err.message}`, 'error');
  }
}

function pushLogEvent(payload) {
  let source = 'server';
  let line = '';
  if (typeof payload === 'string') {
    line = payload;
  } else if (payload && typeof payload === 'object') {
    source = payload.source === 'tunnel' ? 'tunnel' : 'server';
    line = payload.line ?? payload.message ?? JSON.stringify(payload);
  }
  if (!line) return;
  const buf = state.logs[source] || (state.logs[source] = []);
  buf.push(String(line));
  if (buf.length > MAX_LOG_LINES) buf.splice(0, buf.length - MAX_LOG_LINES);
  if (source === state.logSource && state.activeTab === 'settings') {
    renderLogs();
  }
}

async function saveSettingsForm() {
  const maxReadRaw = Number($('cfg-max-read').value);
  const body = {
    root: $('cfg-root').value.trim(),
    maxReadBytes: Number.isFinite(maxReadRaw) && maxReadRaw > 0 ? Math.floor(maxReadRaw) : 400000,
    tunnelProvider: $('cfg-tunnel-provider').value,
    manualTunnelUrl: $('cfg-manual-url').value.trim(),
    autoTunnel: $('cfg-auto-tunnel').checked,
    allowWrite: $('cfg-allow-write').checked,
  };

  const btn = $('btn-save-settings');
  btn.disabled = true;
  try {
    const res = await apiFetch('/api/config', { method: 'POST', body });
    if (res.status) {
      state.status = res.status;
      state.statusFetchedAt = Date.now();
    }
    state.settingsDirty = false;
    renderStatus();
    populateSettingsForm();
    $('settings-restart-note').hidden = !res.restartRequired;
    toast(res.restartRequired ? '设置已保存，部分变更重启后生效' : '设置已保存并生效', 'success');
  } catch (err) {
    toast(`保存设置失败：${err.message}`, 'error');
  } finally {
    btn.disabled = false;
  }
}

async function requestShutdown() {
  const res = await confirmModal({
    title: '安全关闭 Local Share MCP？',
    message: '将停止公网隧道并退出本机后台服务进程。所有已连接客户端会暂时断开。',
    confirmText: '确认关闭',
    danger: true,
  });
  if (!res.confirmed) return;

  try {
    state.shutdown = true;
    await apiFetch('/api/server/shutdown', { method: 'POST' });
    if (state.sse) {
      state.sse.close();
      state.sse = null;
    }
    $('shutdown-overlay').hidden = false;
  } catch (err) {
    state.shutdown = false;
    toast(`关闭请求失败：${err.message}`, 'error');
  }
}

// ==================== SSE ====================

function setSseIndicator(kind, text) {
  state.sseState = kind;
  const dot = $('sse-dot');
  dot.className = `status-dot ${kind === 'open' ? 'is-emerald' : kind === 'error' ? 'is-coral' : 'is-amber'}`;
  $('sse-label').textContent = text;
}

function connectSSE() {
  if (state.shutdown) return;
  if (state.sse) {
    try { state.sse.close(); } catch {}
  }

  setSseIndicator('connecting', '连接中');
  const es = new EventSource('/api/events');
  state.sse = es;

  es.addEventListener('open', () => {
    setSseIndicator('open', '实时已连接');
  });

  es.addEventListener('error', () => {
    if (state.shutdown) return;
    if (es.readyState === EventSource.CLOSED) {
      setSseIndicator('error', '已断开');
    } else {
      setSseIndicator('connecting', '重连中');
    }
  });

  const safeParse = (raw) => {
    try {
      return JSON.parse(raw);
    } catch {
      return raw;
    }
  };

  es.addEventListener('status', (e) => {
    const data = safeParse(e.data);
    if (data && typeof data === 'object') {
      state.status = data;
      state.statusFetchedAt = Date.now();
      renderStatus();
    }
  });

  es.addEventListener('tunnel', (e) => {
    const data = safeParse(e.data);
    if (data && typeof data === 'object' && state.status) {
      state.status.tunnel = data;
      renderStatus();
      if (state.activeTab === 'connect') loadSnippets();
    }
  });

  es.addEventListener('mcp', (e) => {
    const data = safeParse(e.data);
    pushMcpEvent(data);
    if (state.status?.stats && data && typeof data === 'object') {
      if (typeof data.totalRequests === 'number') state.status.stats.totalRequests = data.totalRequests;
      if (typeof data.toolCalls === 'number') state.status.stats.toolCalls = data.toolCalls;
      if (data.tool) state.status.stats.lastTool = data.tool;
      renderStatus();
    }
  });

  es.addEventListener('log', (e) => {
    pushLogEvent(safeParse(e.data));
  });
}

// ==================== EVENT BINDING ====================

function bindEvents() {
  // Navigation tabs
  document.querySelectorAll('.nav-item[data-tab]').forEach((btn) => {
    btn.addEventListener('click', () => switchTab(btn.dataset.tab));
  });

  // Jump buttons inside cards
  document.addEventListener('click', (e) => {
    const jump = e.target.closest('[data-jump-tab]');
    if (jump) {
      switchTab(jump.dataset.jumpTab);
      return;
    }

    const copyBtn = e.target.closest('[data-copy-target]');
    if (copyBtn) {
      const target = $(copyBtn.dataset.copyTarget);
      if (target) copyText(target.textContent);
      return;
    }

    const crumb = e.target.closest('[data-crumb]');
    if (crumb) {
      loadFilesDir(crumb.dataset.crumb);
      return;
    }

    const fileAct = e.target.closest('[data-file-action]');
    if (fileAct) {
      e.stopPropagation();
      const rel = fileAct.dataset.rel;
      const type = fileAct.dataset.type;
      if (fileAct.dataset.fileAction === 'rename') {
        handleRenameEntry(rel);
      } else if (fileAct.dataset.fileAction === 'delete') {
        handleDeleteEntry(rel, type === 'dir');
      }
      return;
    }

    const fileRow = e.target.closest('.file-row[data-rel]');
    if (fileRow) {
      const rel = fileRow.dataset.rel;
      if (fileRow.dataset.type === 'dir') {
        loadFilesDir(rel);
      } else {
        openFileInEditor(rel);
      }
      return;
    }

    const revokeClientBtn = e.target.closest('[data-revoke-client]');
    if (revokeClientBtn) {
      handleRevokeClient(revokeClientBtn.dataset.revokeClient, revokeClientBtn.dataset.clientName);
      return;
    }

    const revokeTokenBtn = e.target.closest('[data-revoke-token]');
    if (revokeTokenBtn) {
      handleRevokeToken(revokeTokenBtn.dataset.tokenType, revokeTokenBtn.dataset.revokeToken);
      return;
    }

    const pgToolBtn = e.target.closest('[data-pg-tool]');
    if (pgToolBtn) {
      selectPlaygroundTool(pgToolBtn.dataset.pgTool);
    }
  });

  // Theme toggle
  $('btn-theme-toggle').addEventListener('click', () => {
    const current = document.documentElement.getAttribute('data-theme');
    applyTheme(current === 'light' ? 'dark' : 'light');
  });

  // Global refresh
  $('btn-global-refresh').addEventListener('click', async () => {
    await fetchStatus();
    if (state.activeTab === 'connect') loadSnippets();
    if (state.activeTab === 'oauth') loadOAuth();
    if (state.activeTab === 'files') loadFilesDir(state.filesPath);
    if (state.activeTab === 'settings') {
      populateSettingsForm();
      loadLogs(state.logSource);
    }
    toast('已刷新', 'info', 1800);
  });

  // Topbar copy URL & write toggle
  $('btn-top-copy-url').addEventListener('click', () => {
    const url = $('btn-top-copy-url').dataset.url;
    if (url) copyText(url, '已复制公网 MCP 地址');
    else switchTab('overview');
  });

  $('btn-top-write-toggle').addEventListener('click', () => toggleWriteMode(!state.status?.allowWrite));
  $('btn-kpi-write-toggle').addEventListener('click', () => toggleWriteMode(!state.status?.allowWrite));
  $('ov-write-switch').addEventListener('change', (e) => toggleWriteMode(e.target.checked));

  // Topology copy
  $('btn-topo-copy-url').addEventListener('click', () => {
    const u = state.status?.tunnel?.mcpUrl || '';
    if (u) copyText(u, '已复制公网 MCP 地址');
  });

  // Tunnel controls
  $('btn-tunnel-start').addEventListener('click', async () => {
    const provider = $('tunnel-provider-select').value;
    $('btn-tunnel-start').disabled = true;
    try {
      const res = await apiFetch('/api/tunnel/start', {
        method: 'POST',
        body: { provider },
      });
      if (state.status && res.tunnel) {
        state.status.tunnel = res.tunnel;
        renderStatus();
      }
      toast('已发起隧道启动请求', 'info');
    } catch (err) {
      toast(`启动隧道失败：${err.message}`, 'error');
      await fetchStatus(true);
    }
  });

  $('btn-tunnel-stop').addEventListener('click', async () => {
    $('btn-tunnel-stop').disabled = true;
    try {
      const res = await apiFetch('/api/tunnel/stop', { method: 'POST' });
      if (state.status && res.tunnel) {
        state.status.tunnel = res.tunnel;
        renderStatus();
      }
      toast('隧道已停止', 'success');
    } catch (err) {
      toast(`停止隧道失败：${err.message}`, 'error');
      await fetchStatus(true);
    }
  });

  $('btn-copy-tunnel-url').addEventListener('click', () => {
    const u = state.status?.tunnel?.mcpUrl || '';
    if (u) copyText(u, '已复制公网 MCP 地址');
  });

  $('btn-save-manual-url').addEventListener('click', async () => {
    const url = $('manual-tunnel-url').value.trim();
    try {
      const res = await apiFetch('/api/tunnel/manual', { method: 'POST', body: { url } });
      if (state.status) {
        state.status.manualTunnelUrl = url;
        if (res.tunnel) state.status.tunnel = res.tunnel;
      }
      renderStatus();
      if (state.activeTab === 'connect') loadSnippets();
      toast(url ? '已应用手动固定域名' : '已清除手动固定域名', 'success');
    } catch (err) {
      toast(`保存固定域名失败：${err.message}`, 'error');
    }
  });

  // Root folder & open explorer
  $('btn-ov-open-root').addEventListener('click', () => openFolder('root'));
  $('btn-open-ag-folder').addEventListener('click', () => openFolder('antigravity'));
  $('btn-open-data-dir').addEventListener('click', () => openFolder('data'));

  $('btn-ov-change-root').addEventListener('click', async () => {
    const picked = await openFolderPicker(state.status?.root || '');
    if (!picked) return;
    try {
      const res = await apiFetch('/api/config', { method: 'POST', body: { root: picked } });
      if (res.status) {
        state.status = res.status;
        state.statusFetchedAt = Date.now();
      }
      renderStatus();
      if (!state.settingsDirty) populateSettingsForm();
      state.filesPath = '.';
      state.filesEntries = [];
      toast(`已更换共享目录为：${picked}`, 'success');
    } catch (err) {
      toast(`更换目录失败：${err.message}`, 'error');
    }
  });

  // Access Token
  $('btn-token-reveal').addEventListener('click', async () => {
    if (state.tokenRevealed) {
      state.tokenRevealed = false;
      state.revealedToken = '';
      $('ov-token-display').textContent = state.status?.tokenPreview || '••••••••••••';
      $('btn-token-reveal').textContent = '显示';
      return;
    }
    try {
      const res = await apiFetch('/api/token');
      state.tokenRevealed = true;
      state.revealedToken = res.token || '';
      $('ov-token-display').textContent = state.revealedToken;
      $('btn-token-reveal').textContent = '隐藏';
    } catch (err) {
      toast(`获取口令失败：${err.message}`, 'error');
    }
  });

  $('btn-token-copy').addEventListener('click', async () => {
    if (state.revealedToken) {
      await copyText(state.revealedToken, '已复制访问口令');
      return;
    }
    try {
      const res = await apiFetch('/api/token');
      await copyText(res.token, '已复制访问口令');
    } catch (err) {
      toast(`复制口令失败：${err.message}`, 'error');
    }
  });

  $('btn-token-regen').addEventListener('click', async () => {
    const res = await confirmModal({
      title: '重新生成访问口令？',
      message: '生成新口令后，旧口令将立即失效。',
      warn: '请记得在「接入向导」页重新写入 Antigravity 配置，否则本机直连客户端将鉴权失败。',
      confirmText: '重新生成',
      danger: true,
      checkboxLabel: '同时吊销所有 OAuth 令牌（推荐）',
      checkboxDefault: true,
    });
    if (!res.confirmed) return;

    try {
      const data = await apiFetch('/api/token/regenerate', {
        method: 'POST',
        body: { revokeOAuth: res.checked },
      });
      state.tokenRevealed = true;
      state.revealedToken = data.token || '';
      $('ov-token-display').textContent = state.revealedToken;
      $('btn-token-reveal').textContent = '隐藏';
      await fetchStatus(true);
      toast(
        `已生成新口令${data.revokedTokens ? `，并吊销 ${data.revokedTokens} 个 OAuth 令牌` : ''}`,
        'success',
        4500
      );
    } catch (err) {
      toast(`重新生成失败：${err.message}`, 'error');
    }
  });

  // Clear MCP feed
  $('btn-clear-feed').addEventListener('click', () => {
    state.mcpFeed = [];
    renderMcpFeed();
  });

  // Connect view buttons
  $('btn-conn-copy-gemini').addEventListener('click', () => {
    if (state.snippets?.geminiUrl) copyText(state.snippets.geminiUrl, '已复制 Gemini MCP 地址');
  });
  $('btn-copy-ag-json').addEventListener('click', () => copyText($('conn-ag-json').textContent, '已复制 Antigravity JSON'));
  $('btn-apply-ag').addEventListener('click', applyAntigravityConfig);
  $('btn-dl-bat').addEventListener('click', downloadLaunchBat);
  $('btn-dl-ps1').addEventListener('click', downloadLaunchPs1);

  // Files view controls
  $('btn-files-up').addEventListener('click', () => {
    if (state.filesSearchQuery) {
      loadFilesDir(state.filesPath);
    } else if (state.filesParent) {
      loadFilesDir(state.filesParent);
    }
  });
  $('btn-files-refresh').addEventListener('click', () => {
    if (state.filesSearchQuery) searchFiles(state.filesSearchQuery);
    else loadFilesDir(state.filesPath);
  });
  $('files-search-form').addEventListener('submit', (e) => {
    e.preventDefault();
    searchFiles($('files-search-input').value);
  });
  $('btn-files-clear-search').addEventListener('click', () => loadFilesDir(state.filesPath));

  document.querySelectorAll('.sort-btn[data-sort]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const key = btn.dataset.sort;
      if (state.filesSortKey === key) {
        state.filesSortDir = state.filesSortDir === 'asc' ? 'desc' : 'asc';
      } else {
        state.filesSortKey = key;
        state.filesSortDir = key === 'name' ? 'asc' : 'desc';
      }
      renderFilesList();
    });
  });

  $('btn-files-mkdir').addEventListener('click', async () => {
    const name = await promptModal({
      title: '新建文件夹',
      label: `位于「${state.filesPath}」下的文件夹名称`,
      placeholder: '例如：docs',
      confirmText: '创建文件夹',
    });
    if (!name) return;
    const rel = joinRelPath(state.filesPath, name);
    try {
      await apiFetch('/api/files/mkdir', { method: 'POST', body: { path: rel } });
      toast(`已创建文件夹：${rel}`, 'success');
      loadFilesDir(state.filesPath);
    } catch (err) {
      toast(`创建失败：${err.message}`, 'error');
    }
  });

  $('btn-files-new').addEventListener('click', async () => {
    const name = await promptModal({
      title: '新建文件',
      label: `位于「${state.filesPath}」下的文件名`,
      placeholder: '例如：notes.md',
      confirmText: '创建并打开',
    });
    if (!name) return;
    const rel = joinRelPath(state.filesPath, name);
    try {
      await apiFetch('/api/files/write', { method: 'POST', body: { path: rel, content: '', append: false } });
      toast(`已创建文件：${rel}`, 'success');
      await loadFilesDir(state.filesPath);
      await openFileInEditor(rel);
    } catch (err) {
      toast(`创建失败：${err.message}`, 'error');
    }
  });

  $('editor-textarea').addEventListener('input', updateEditorDirtyState);
  $('btn-editor-discard').addEventListener('click', () => {
    $('editor-textarea').value = state.editorOriginal;
    updateEditorDirtyState();
  });
  $('btn-editor-save').addEventListener('click', () => saveEditorFile(false));
  $('btn-editor-append').addEventListener('click', () => saveEditorFile(true));

  // OAuth controls
  $('btn-oauth-refresh').addEventListener('click', loadOAuth);
  $('btn-oauth-revoke-all').addEventListener('click', async () => {
    const res = await confirmModal({
      title: '吊销所有 OAuth 客户端与令牌？',
      message: '已授权的 Gemini 桌面版及其他远程客户端将全部失效，需要重新输入口令授权。',
      confirmText: '全部吊销',
      danger: true,
    });
    if (!res.confirmed) return;
    try {
      const data = await apiFetch('/api/oauth/revoke-all', { method: 'POST' });
      toast(`已吊销 ${data.removedClients ?? 0} 个客户端与 ${data.removedTokens ?? 0} 个令牌`, 'success');
      await loadOAuth();
      await fetchStatus(true);
    } catch (err) {
      toast(`全部吊销失败：${err.message}`, 'error');
    }
  });

  // Playground controls
  $('btn-pg-run').addEventListener('click', runPlaygroundTest);
  $('btn-pg-reset-args').addEventListener('click', () => {
    const tool = (state.status?.tools || []).find((t) => t.name === state.selectedTool);
    if (tool) {
      $('pg-args-input').value = JSON.stringify(defaultArgsForTool(tool), null, 2);
      $('pg-args-error').hidden = true;
    }
  });
  $('btn-pg-format-args').addEventListener('click', () => {
    try {
      const parsed = JSON.parse($('pg-args-input').value || '{}');
      $('pg-args-input').value = JSON.stringify(parsed, null, 2);
      $('pg-args-error').hidden = true;
    } catch (err) {
      $('pg-args-error').textContent = `JSON 解析错误：${err.message}`;
      $('pg-args-error').hidden = false;
    }
  });
  $('btn-pg-enable-write').addEventListener('click', () => toggleWriteMode(true));

  // Logs controls
  document.querySelectorAll('.seg-btn[data-log-source]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const src = btn.dataset.logSource;
      state.logSource = src;
      document.querySelectorAll('.seg-btn[data-log-source]').forEach((b) => {
        b.classList.toggle('is-active', b.dataset.logSource === src);
      });
      if (!state.logLoaded[src]) loadLogs(src);
      else renderLogs();
    });
  });

  $('log-filter-input').addEventListener('input', (e) => {
    state.logFilter = e.target.value;
    renderLogs();
  });

  $('btn-log-pause').addEventListener('click', () => {
    state.logPaused = !state.logPaused;
    $('btn-log-pause').textContent = state.logPaused ? '恢复滚屏' : '暂停滚屏';
    renderLogs();
  });

  $('btn-log-copy').addEventListener('click', () => {
    const lines = getVisibleLogLines();
    copyText(lines.join('\n'), `已复制 ${lines.length} 行日志`);
  });

  $('btn-log-reload').addEventListener('click', () => loadLogs(state.logSource));

  // Settings form
  $('settings-form').addEventListener('input', () => { state.settingsDirty = true; });
  $('settings-form').addEventListener('change', () => { state.settingsDirty = true; });
  $('settings-form').addEventListener('submit', (e) => {
    e.preventDefault();
    saveSettingsForm();
  });
  $('btn-save-settings').addEventListener('click', saveSettingsForm);

  $('btn-cfg-pick-root').addEventListener('click', async () => {
    const picked = await openFolderPicker($('cfg-root').value.trim() || state.status?.root || '');
    if (picked) {
      $('cfg-root').value = picked;
      state.settingsDirty = true;
    }
  });

  // Shutdown
  $('btn-rail-shutdown').addEventListener('click', requestShutdown);
  $('btn-settings-shutdown').addEventListener('click', requestShutdown);

  // Modal close buttons & backdrop click
  $('modal-close-btn').addEventListener('click', closeActiveModal);
  $('modal-root').addEventListener('click', (e) => {
    if (e.target === $('modal-root')) closeActiveModal();
  });

  // Folder picker modal bindings
  $('fp-close-btn').addEventListener('click', closeActiveModal);
  $('fp-cancel-btn').addEventListener('click', closeActiveModal);
  $('folder-picker-root').addEventListener('click', (e) => {
    if (e.target === $('folder-picker-root')) closeActiveModal();
  });
  $('fp-up-btn').addEventListener('click', () => {
    if (fpState.parent) loadFolderPickerDir(fpState.parent);
  });
  $('fp-go-btn').addEventListener('click', () => loadFolderPickerDir($('fp-path-input').value.trim()));
  $('fp-path-input').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      loadFolderPickerDir($('fp-path-input').value.trim());
    }
  });
  $('fp-select-btn').addEventListener('click', () => {
    if (!fpState.current) return;
    const chosen = fpState.current;
    $('folder-picker-root').hidden = true;
    const fn = fpState.resolve;
    fpState.resolve = null;
    activeModalClose = null;
    if (fn) fn(chosen);
  });

  // Escape closes modals
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && activeModalClose) {
      closeActiveModal();
    }
  });
}

async function openFolder(target) {
  try {
    await apiFetch('/api/server/open-folder', { method: 'POST', body: { target } });
    toast('已在资源管理器中打开目录', 'success', 2200);
  } catch (err) {
    toast(`打开目录失败：${err.message}`, 'error');
  }
}

async function handleRenameEntry(rel) {
  const next = await promptModal({
    title: '重命名 / 移动',
    label: '新的相对路径',
    value: rel,
    hint: '相对共享根目录填写，例如 docs/new-name.md',
    confirmText: '确认移动',
  });
  if (!next || next === rel) return;
  try {
    await apiFetch('/api/files/move', { method: 'POST', body: { from: rel, to: next } });
    if (state.editorPath === rel) {
      state.editorPath = next;
      $('editor-file-path').textContent = next;
    }
    toast(`已移动至：${next}`, 'success');
    if (state.filesSearchQuery) searchFiles(state.filesSearchQuery);
    else loadFilesDir(state.filesPath);
  } catch (err) {
    toast(`移动失败：${err.message}`, 'error');
  }
}

async function handleDeleteEntry(rel, isDir) {
  const res = await confirmModal({
    title: isDir ? '删除文件夹？' : '删除文件？',
    message: `确定永久删除「${rel}」吗？此操作无法撤销。`,
    confirmText: '确认删除',
    danger: true,
    checkboxLabel: isDir ? '递归删除文件夹内全部内容 (recursive)' : '',
    checkboxDefault: false,
  });
  if (!res.confirmed) return;
  try {
    await apiFetch('/api/files/delete', {
      method: 'POST',
      body: { path: rel, recursive: Boolean(isDir && res.checked) },
    });
    if (state.editorPath === rel) {
      state.editorPath = '';
      state.editorOriginal = '';
      state.editorDirty = false;
      $('editor-file-path').textContent = '未选择文件';
      $('editor-file-meta').textContent = '文件已删除';
      $('editor-textarea').value = '';
      $('editor-textarea').disabled = true;
      $('btn-editor-save').disabled = true;
      $('btn-editor-append').disabled = true;
      $('editor-dirty-badge').hidden = true;
    }
    toast(`已删除：${rel}`, 'success');
    if (state.filesSearchQuery) searchFiles(state.filesSearchQuery);
    else loadFilesDir(state.filesPath);
  } catch (err) {
    toast(`删除失败：${err.message}`, 'error');
  }
}

async function handleRevokeClient(clientId, name) {
  const res = await confirmModal({
    title: '吊销 OAuth 客户端？',
    message: `吊销「${name}」后，其关联的所有访问令牌与刷新令牌将立即失效。`,
    confirmText: '确认吊销',
    danger: true,
  });
  if (!res.confirmed) return;
  try {
    const data = await apiFetch('/api/oauth/revoke-client', {
      method: 'POST',
      body: { client_id: clientId },
    });
    toast(`已吊销客户端，并移除 ${data.removedTokens ?? 0} 个令牌`, 'success');
    await loadOAuth();
    await fetchStatus(true);
  } catch (err) {
    toast(`吊销失败：${err.message}`, 'error');
  }
}

async function handleRevokeToken(type, id) {
  const res = await confirmModal({
    title: type === 'refresh' ? '吊销刷新令牌？' : '吊销访问令牌？',
    message: `确定吊销指纹为 ${id} 的令牌吗？`,
    confirmText: '确认吊销',
    danger: true,
  });
  if (!res.confirmed) return;
  try {
    await apiFetch('/api/oauth/revoke-token', {
      method: 'POST',
      body: { type, id },
    });
    toast('令牌已吊销', 'success');
    await loadOAuth();
    await fetchStatus(true);
  } catch (err) {
    toast(`吊销失败：${err.message}`, 'error');
  }
}

// ==================== BOOT ====================

async function init() {
  initTheme();
  bindEvents();

  const initialTab = window.location.hash.replace(/^#/, '');
  if (initialTab && VIEW_META[initialTab]) {
    switchTab(initialTab, false);
  }

  await fetchStatus();
  populateSettingsForm();
  connectSSE();

  window.setInterval(() => {
    if (state.shutdown) return;
    renderUptime();
    tickOAuthCountdowns();
  }, 1000);
}

init();
