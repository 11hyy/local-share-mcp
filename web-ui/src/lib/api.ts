declare global {
  interface Window {
    chrome?: {
      webview?: {
        postMessage: (msg: unknown) => void;
        addEventListener?: (type: string, fn: (e: { data: unknown }) => void) => void;
      };
    };
  }
}

export function getAdminToken(): string {
  const meta = document.querySelector('meta[name="lsm-admin-token"]');
  return meta?.getAttribute('content') || '';
}

export function isDesktopShell(): boolean {
  return Boolean(window.chrome?.webview?.postMessage);
}

export function postNative(action: string, payload: Record<string, unknown> = {}): boolean {
  if (!window.chrome?.webview?.postMessage) return false;
  window.chrome.webview.postMessage({ action, ...payload });
  return true;
}

export async function requestNativeFolder(): Promise<string | null> {
  if (!isDesktopShell()) return null;
  return new Promise((resolve) => {
    const id = `pick_${Date.now()}_${Math.random().toString(16).slice(2)}`;
    const handler = (ev: Event) => {
      const ce = ev as CustomEvent<{ id?: string; path?: string | null }>;
      if (ce.detail?.id === id) {
        window.removeEventListener('lsm:folder-picked', handler);
        clearTimeout(timer);
        resolve(ce.detail.path || null);
      }
    };
    const timer = setTimeout(() => {
      window.removeEventListener('lsm:folder-picked', handler);
      resolve(null);
    }, 120000);
    window.addEventListener('lsm:folder-picked', handler);
    postNative('pickFolder', { id });
  });
}

export async function copyToClipboard(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {}
  if (postNative('copyText', { text })) return true;
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    document.execCommand('copy');
    document.body.removeChild(ta);
    return true;
  } catch {
    return false;
  }
}

export async function apiFetch<T = Record<string, unknown>>(
  path: string,
  options: { method?: string; body?: unknown } = {}
): Promise<T> {
  const token = getAdminToken();
  const headers: Record<string, string> = {};
  if (token) headers['X-Admin-Token'] = token;
  if (options.body !== undefined) headers['Content-Type'] = 'application/json';

  const res = await fetch(path, {
    method: options.method || 'GET',
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });
  const data = await res.json().catch(() => ({ ok: false, error: `HTTP ${res.status}` }));
  if (!res.ok || data?.ok === false) {
    throw new Error(data?.error || `请求失败 (HTTP ${res.status})`);
  }
  return data as T;
}
