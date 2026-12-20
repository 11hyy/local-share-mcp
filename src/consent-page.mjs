// Standalone OAuth 2.1 consent page matching the Local Share MCP Deep Slate Instrument UI.
// Zero external CDNs, zero external fonts, strict HTML escaping on every dynamic value.

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function getRedirectHost(redirectUri) {
  try {
    return new URL(String(redirectUri || '')).host || String(redirectUri || '');
  } catch {
    return String(redirectUri || '未知回调地址');
  }
}

export function renderConsentPage({ params = {}, client = {}, error = null, root = '', allowWrite = false, tokenFile = '' }) {
  const clientName = escapeHtml(client?.client_name || client?.client_id || '未知 MCP 客户端');
  const clientId = escapeHtml(client?.client_id || params?.client_id || '');
  const redirectHost = escapeHtml(getRedirectHost(params?.redirect_uri));
  const safeRoot = escapeHtml(root || '未指定目录');
  const safeTokenFile = escapeHtml(tokenFile || 'token.txt');
  const safeError = error ? escapeHtml(error) : '';

  const permBadgeClass = allowWrite ? 'perm-pill is-write' : 'perm-pill is-read';
  const permBadgeText = allowWrite ? '读写权限（可读取、新建、修改文件）' : '只读权限（仅浏览、搜索与读取文本）';

  const hiddenFields = [
    'response_type',
    'client_id',
    'redirect_uri',
    'code_challenge',
    'code_challenge_method',
    'state',
    'scope',
    'resource',
  ]
    .map((key) => `<input type="hidden" name="${key}" value="${escapeHtml(params?.[key] ?? '')}">`)
    .join('\n          ');

  const errorBanner = safeError
    ? `<div class="alert-error" role="alert">
          <svg viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <circle cx="10" cy="10" r="8"/>
            <path d="M10 6.5v4.2M10 13.5h.01"/>
          </svg>
          <span>${safeError}</span>
        </div>`
    : '';

  return `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="color-scheme" content="dark light">
  <title>授权访问 · Local Share MCP</title>
  <style>
    :root {
      --font-display: "Bahnschrift", "DIN Alternate", "Segoe UI Variable Display", "PingFang SC", "HarmonyOS Sans SC", "Microsoft YaHei UI", sans-serif;
      --font-sans: "Segoe UI Variable Text", "Microsoft YaHei UI", "PingFang SC", "HarmonyOS Sans SC", sans-serif;
      --font-mono: "Cascadia Mono", "Cascadia Code", "Consolas", ui-monospace, monospace;

      --bg: #0b0e13;
      --surface: #131820;
      --inset: #0d1117;
      --border: rgba(255, 255, 255, 0.09);
      --border-strong: rgba(255, 255, 255, 0.16);
      --ink: #eef1f6;
      --ink-2: #c5cedb;
      --muted: #8b97a8;
      --faint: #5e6a7c;
      --emerald: #22c58b;
      --emerald-soft: rgba(34, 197, 139, 0.14);
      --emerald-line: rgba(34, 197, 139, 0.38);
      --amber: #f0a429;
      --amber-soft: rgba(240, 164, 41, 0.14);
      --amber-line: rgba(240, 164, 41, 0.38);
      --cerulean: #3b9eff;
      --cerulean-soft: rgba(59, 158, 255, 0.14);
      --coral: #f0565c;
      --coral-soft: rgba(240, 86, 92, 0.14);
      --coral-line: rgba(240, 86, 92, 0.42);
      --dot: rgba(255, 255, 255, 0.055);
      --shadow: 0 24px 64px rgba(0, 0, 0, 0.5);
    }

    @media (prefers-color-scheme: light) {
      :root {
        --bg: #f4f2ec;
        --surface: #ffffff;
        --inset: #f2efe8;
        --border: rgba(20, 24, 31, 0.10);
        --border-strong: rgba(20, 24, 31, 0.20);
        --ink: #14181f;
        --ink-2: #2e3642;
        --muted: #5a6473;
        --faint: #848e9c;
        --emerald: #0c9464;
        --emerald-soft: rgba(12, 148, 100, 0.10);
        --emerald-line: rgba(12, 148, 100, 0.35);
        --amber: #b87108;
        --amber-soft: rgba(184, 113, 8, 0.11);
        --amber-line: rgba(184, 113, 8, 0.36);
        --cerulean: #1370da;
        --cerulean-soft: rgba(19, 112, 218, 0.10);
        --coral: #cf343b;
        --coral-soft: rgba(207, 52, 59, 0.10);
        --coral-line: rgba(207, 52, 59, 0.35);
        --dot: rgba(20, 24, 31, 0.05);
        --shadow: 0 18px 48px rgba(20, 24, 31, 0.12);
      }
    }

    *, *::before, *::after { box-sizing: border-box; }

    body {
      margin: 0;
      min-height: 100vh;
      display: grid;
      place-items: center;
      padding: 24px 16px;
      background-color: var(--bg);
      background-image:
        radial-gradient(ellipse 64% 48% at 50% 0%, rgba(59, 158, 255, 0.09), transparent 72%),
        radial-gradient(circle, var(--dot) 1px, transparent 1px);
      background-size: auto, 24px 24px;
      color: var(--ink);
      font-family: var(--font-sans);
      font-size: 14px;
      line-height: 1.5;
      -webkit-font-smoothing: antialiased;
    }

    .card {
      position: relative;
      width: min(460px, 100%);
      background: var(--surface);
      border: 1px solid var(--border-strong);
      border-radius: 14px;
      box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.05), var(--shadow);
      padding: 28px 26px 24px;
      animation: rise 0.32s cubic-bezier(0.22, 1, 0.36, 1) both;
    }

    .card::before, .card::after {
      content: "";
      position: absolute;
      width: 10px;
      height: 10px;
      border-style: solid;
      border-color: var(--border-strong);
      pointer-events: none;
    }
    .card::before { top: 8px; left: 8px; border-width: 1px 0 0 1px; }
    .card::after { right: 8px; bottom: 8px; border-width: 0 1px 1px 0; }

    @keyframes rise {
      from { opacity: 0; transform: translateY(10px); }
      to { opacity: 1; transform: translateY(0); }
    }

    .brand {
      display: flex;
      align-items: center;
      gap: 11px;
      margin-bottom: 20px;
    }

    .brand-mark {
      width: 38px;
      height: 38px;
      border-radius: 8px;
      background: var(--inset);
      border: 1px solid var(--border-strong);
      display: grid;
      place-items: center;
      color: var(--ink);
      flex-shrink: 0;
    }

    .eyebrow {
      font-family: var(--font-display);
      font-size: 10px;
      font-weight: 700;
      letter-spacing: 0.14em;
      color: var(--faint);
      text-transform: uppercase;
    }

    .brand-name {
      font-family: var(--font-display);
      font-size: 16px;
      font-weight: 700;
      letter-spacing: 0.04em;
      line-height: 1.2;
    }

    h1 {
      margin: 0 0 6px;
      font-family: var(--font-display);
      font-size: 20px;
      font-weight: 700;
    }

    .lead {
      margin: 0 0 18px;
      color: var(--muted);
      font-size: 13px;
    }

    .summary-box {
      border: 1px solid var(--border);
      background: var(--inset);
      border-radius: 10px;
      padding: 13px 14px;
      display: flex;
      flex-direction: column;
      gap: 11px;
      margin-bottom: 18px;
    }

    .kv {
      display: flex;
      flex-direction: column;
      gap: 2px;
    }
    .kv-label {
      font-size: 11px;
      color: var(--faint);
    }
    .kv-val {
      font-size: 13px;
      color: var(--ink);
      font-weight: 600;
      word-break: break-all;
    }
    .kv-sub {
      font-family: var(--font-mono);
      font-size: 11px;
      color: var(--muted);
      word-break: break-all;
    }

    .perm-pill {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      width: fit-content;
      padding: 3px 10px;
      border-radius: 99px;
      font-size: 11.5px;
      font-weight: 600;
      border: 1px solid;
      margin-top: 2px;
    }
    .perm-pill::before {
      content: "";
      width: 6px;
      height: 6px;
      border-radius: 50%;
      background: currentColor;
    }
    .perm-pill.is-read {
      background: var(--amber-soft);
      border-color: var(--amber-line);
      color: var(--amber);
    }
    .perm-pill.is-write {
      background: var(--emerald-soft);
      border-color: var(--emerald-line);
      color: var(--emerald);
    }

    .alert-error {
      display: flex;
      align-items: center;
      gap: 8px;
      padding: 10px 12px;
      border-radius: 8px;
      border: 1px solid var(--coral-line);
      background: var(--coral-soft);
      color: var(--coral);
      font-size: 12.5px;
      font-weight: 500;
      margin-bottom: 14px;
    }

    .field-label {
      display: block;
      font-size: 12.5px;
      font-weight: 600;
      color: var(--ink-2);
      margin-bottom: 7px;
    }

    .pw-wrap {
      position: relative;
      display: flex;
      align-items: center;
    }

    .pw-input {
      width: 100%;
      padding: 10px 64px 10px 12px;
      border-radius: 8px;
      border: 1px solid var(--border-strong);
      background: var(--inset);
      color: var(--ink);
      font-family: var(--font-mono);
      font-size: 13.5px;
      letter-spacing: 0.04em;
      transition: border-color 0.15s, box-shadow 0.15s;
    }
    .pw-input:focus {
      outline: none;
      border-color: var(--cerulean);
      box-shadow: 0 0 0 3px var(--cerulean-soft);
    }

    .pw-toggle {
      position: absolute;
      right: 7px;
      padding: 4px 9px;
      border-radius: 6px;
      border: 1px solid var(--border);
      background: var(--surface);
      color: var(--muted);
      font: inherit;
      font-size: 11.5px;
      cursor: pointer;
    }
    .pw-toggle:hover {
      color: var(--ink);
      border-color: var(--border-strong);
    }

    .hint {
      margin: 8px 0 18px;
      font-size: 11.8px;
      color: var(--muted);
      line-height: 1.55;
    }
    .hint code {
      font-family: var(--font-mono);
      font-size: 11px;
      color: var(--ink-2);
      padding: 1px 4px;
      border-radius: 4px;
      background: var(--inset);
      border: 1px solid var(--border);
      word-break: break-all;
    }

    .submit-btn {
      width: 100%;
      padding: 11px 16px;
      border: 1px solid var(--cerulean);
      border-radius: 8px;
      background: var(--cerulean);
      color: #ffffff;
      font: inherit;
      font-size: 14px;
      font-weight: 700;
      cursor: pointer;
      transition: filter 0.15s, transform 0.1s;
    }
    .submit-btn:hover:not(:disabled) { filter: brightness(1.08); }
    .submit-btn:active:not(:disabled) { transform: translateY(1px); }
    .submit-btn:disabled { opacity: 0.65; cursor: wait; }

    .foot-note {
      margin-top: 16px;
      padding-top: 12px;
      border-top: 1px solid var(--border);
      font-size: 11px;
      color: var(--faint);
      display: flex;
      justify-content: space-between;
      gap: 10px;
      flex-wrap: wrap;
    }

    :focus-visible {
      outline: 2px solid var(--cerulean);
      outline-offset: 2px;
    }
  </style>
</head>
<body>
  <main class="card">
    <div class="brand">
      <div class="brand-mark" aria-hidden="true">
        <svg viewBox="0 0 32 32" width="26" height="26" fill="none">
          <rect x="2" y="6" width="8" height="20" rx="2" stroke="currentColor" stroke-width="2"/>
          <rect x="22" y="6" width="8" height="20" rx="2" stroke="currentColor" stroke-width="2"/>
          <path d="M10 16H22" stroke="var(--emerald)" stroke-width="2" stroke-dasharray="2.5 2"/>
          <circle cx="16" cy="16" r="2.75" fill="var(--cerulean)"/>
        </svg>
      </div>
      <div>
        <div class="eyebrow">OAUTH 2.1 AUTHORIZATION</div>
        <div class="brand-name">LOCAL SHARE MCP</div>
      </div>
    </div>

    <h1>授权连接本机共享目录</h1>
    <p class="lead">确认以下客户端与权限范围无误后，输入您的本机访问口令完成授权。</p>

    <section class="summary-box" aria-label="授权请求摘要">
      <div class="kv">
        <span class="kv-label">请求授权的客户端</span>
        <span class="kv-val">${clientName}</span>
        <span class="kv-sub">${clientId}</span>
      </div>

      <div class="kv">
        <span class="kv-label">回调目标域名</span>
        <span class="kv-val" style="font-family: var(--font-mono); font-size: 12.5px;">${redirectHost}</span>
      </div>

      <div class="kv">
        <span class="kv-label">沙箱共享目录</span>
        <span class="kv-sub">${safeRoot}</span>
      </div>

      <div class="kv">
        <span class="kv-label">授予的访问权限</span>
        <span class="${permBadgeClass}">${permBadgeText}</span>
      </div>
    </section>

    ${errorBanner}

    <form method="POST" action="/authorize" id="consent-form" autocomplete="off">
          ${hiddenFields}

      <label class="field-label" for="passcode">本机访问口令 (Access Token)</label>
      <div class="pw-wrap">
        <input
          id="passcode"
          name="passcode"
          type="password"
          class="pw-input"
          required
          autofocus
          autocomplete="current-password"
          placeholder="粘贴访问口令…"
        >
        <button type="button" class="pw-toggle" id="pw-toggle" aria-label="显示或隐藏口令">显示</button>
      </div>

      <p class="hint">
        可在 Local Share MCP 控制台「总览」页复制口令，或从本机文件 <code>${safeTokenFile}</code> 中查看。若不是您本人发起的连接请求，请直接关闭此页面。
      </p>

      <button type="submit" class="submit-btn" id="submit-btn">确认授权并连接</button>
    </form>

    <div class="foot-note">
      <span>Local Share MCP · PKCE S256</span>
      <span>授权后可随时在控制台吊销</span>
    </div>
  </main>

  <script>
    (function () {
      var input = document.getElementById('passcode');
      var toggle = document.getElementById('pw-toggle');
      var form = document.getElementById('consent-form');
      var btn = document.getElementById('submit-btn');

      if (toggle && input) {
        toggle.addEventListener('click', function () {
          var showing = input.type === 'text';
          input.type = showing ? 'password' : 'text';
          toggle.textContent = showing ? '显示' : '隐藏';
          input.focus();
        });
      }

      if (form && btn) {
        form.addEventListener('submit', function () {
          btn.disabled = true;
          btn.textContent = '正在验证并授权…';
        });
      }
    })();
  </script>
</body>
</html>`;
}
