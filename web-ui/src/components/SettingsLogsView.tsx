import { useEffect, useRef, useState } from 'react';
import {
  Cloud,
  RefreshCw,
  KeyRound,
  FolderOpen,
  Power,
  Pause,
  Play,
  Copy,
  Save,
} from 'lucide-react';
import { SpotlightCard, ConfirmModal } from '@/components/ui/Primitives';
import { apiFetch, copyToClipboard, isDesktopShell, postNative } from '@/lib/api';
import { cn } from '@/lib/utils';
import type { AppStatus, CfProgressDetail } from '@/types';

interface Props {
  status: AppStatus | null;
  cfProgress: CfProgressDetail | null;
  serverLogs: string[];
  tunnelLogs: string[];
  onReloadLogs: () => void;
  onStatusChanged: () => void;
  onTokenChanged: (next: string) => void;
  onNotify: (t: string, tone?: 'success' | 'warning' | 'error' | 'info') => void;
}

export function SettingsLogsView({
  status,
  cfProgress,
  serverLogs,
  tunnelLogs,
  onReloadLogs,
  onStatusChanged,
  onTokenChanged,
  onNotify,
}: Props) {
  const [source, setSource] = useState<'server' | 'tunnel'>('tunnel');
  const [filter, setFilter] = useState('');
  const [paused, setPaused] = useState(false);
  const [manualUrl, setManualUrl] = useState('');
  const [provider, setProvider] = useState<'auto' | 'cloudflare' | 'localhost.run'>('auto');
  const [maxReadBytes, setMaxReadBytes] = useState(400000);
  const [autoTunnel, setAutoTunnel] = useState(false);
  const [confirmRegen, setConfirmRegen] = useState(false);
  const [confirmShutdown, setConfirmShutdown] = useState(false);
  const logRef = useRef<HTMLPreElement>(null);

  useEffect(() => {
    if (!status) return;
    setProvider(status.tunnelProvider || 'auto');
    setMaxReadBytes(status.maxReadBytes || 400000);
    setAutoTunnel(Boolean(status.autoTunnel));
    if (document.activeElement?.getAttribute('data-manual-url') !== '1') {
      setManualUrl(status.manualTunnelUrl || '');
    }
  }, [status?.tunnelProvider, status?.maxReadBytes, status?.autoTunnel, status?.manualTunnelUrl]);

  const rawLines = source === 'tunnel' ? tunnelLogs : serverLogs;
  const visibleLines = filter.trim()
    ? rawLines.filter((l) => l.toLowerCase().includes(filter.trim().toLowerCase()))
    : rawLines;

  useEffect(() => {
    if (!paused && logRef.current) {
      logRef.current.scrollTop = logRef.current.scrollHeight;
    }
  }, [visibleLines.length, paused, source]);

  const isDownloadingCf = Boolean(cfProgress && !cfProgress.done && !cfProgress.error);

  return (
    <div className="h-full overflow-y-auto p-6">
      <div className="space-y-5">
      <div>
        <h2 className="font-display text-xl font-bold text-white">日志与系统设置</h2>
        <p className="mt-1 text-xs text-slate-400">
          Cloudflare 组件管理、隧道策略、口令轮换、运行环境与实时日志。
        </p>
      </div>

      {/* Cloudflare & Tunnel Card */}
      <SpotlightCard className="p-5">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <Cloud className="h-4 w-4 text-sky-400" />
            <div>
              <div className="text-sm font-semibold text-white">Cloudflare 环境与隧道策略</div>
              <div className="font-mono-code text-[11px] text-slate-400">
                {status?.hasCloudflared
                  ? `已就绪 · ${status.cloudflaredPath}`
                  : '未检测到 cloudflared.exe（点击右侧自动下载）'}
              </div>
            </div>
          </div>
          <button
            disabled={isDownloadingCf}
            onClick={() => {
              if (isDesktopShell()) {
                postNative('redownloadCf');
                onNotify('正在后台重新下载官方 cloudflared…', 'info');
              } else {
                apiFetch('/api/tunnel/start', { method: 'POST', body: { provider: 'cloudflare' } })
                  .then(() => onNotify('已触发 Cloudflare 隧道启动', 'success'))
                  .catch((e) => onNotify(e.message, 'error'));
              }
            }}
            className="inline-flex items-center gap-1.5 rounded-lg border border-sky-400/40 bg-sky-500/15 px-3 py-1.5 text-xs font-semibold text-sky-200 hover:bg-sky-500/25 disabled:opacity-50"
          >
            <RefreshCw className={cn('h-3.5 w-3.5', isDownloadingCf && 'animate-spin')} />
            {isDownloadingCf ? `下载中 ${cfProgress?.percent ?? 0}%` : '重新下载 / 更新 CF'}
          </button>
        </div>

        <div className="grid gap-3 md:grid-cols-[200px_1fr_auto]">
          <select
            value={provider}
            onChange={(e) => setProvider(e.target.value as typeof provider)}
            className="rounded-lg border border-white/[0.12] bg-[#080c12] px-3 py-2 text-xs text-white outline-none focus:border-sky-400"
          >
            <option value="auto">自动（优先 Cloudflare）</option>
            <option value="cloudflare">仅 Cloudflare</option>
            <option value="localhost.run">仅 localhost.run</option>
          </select>
          <input
            data-manual-url="1"
            value={manualUrl}
            onChange={(e) => setManualUrl(e.target.value)}
            placeholder="可选：手动固定域名 HTTPS 隧道地址（如 https://mcp.yourdomain.com）"
            className="font-mono-code rounded-lg border border-white/[0.12] bg-[#080c12] px-3 py-2 text-xs text-white outline-none focus:border-sky-400"
          />
          <button
            onClick={async () => {
              await apiFetch('/api/tunnel/manual', { method: 'POST', body: { url: manualUrl.trim() } });
              await apiFetch('/api/config', { method: 'POST', body: { tunnelProvider: provider, maxReadBytes: Number(maxReadBytes), autoTunnel } });
              onNotify('隧道设置已保存', 'success');
              onStatusChanged();
            }}
            className="inline-flex items-center gap-1.5 rounded-lg bg-sky-500 px-4 py-2 text-xs font-bold text-white hover:bg-sky-400"
          >
            <Save className="h-3.5 w-3.5" /> 保存设置
          </button>
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-4 border-t border-white/[0.08] pt-4 text-xs text-slate-300">
          <label className="flex items-center gap-2">
            <span className="text-slate-400">单次读取上限 (字节)</span>
            <input
              type="number"
              min={1024}
              max={5000000}
              value={maxReadBytes}
              onChange={(e) => setMaxReadBytes(Number(e.target.value))}
              className="font-mono-code w-28 rounded-md border border-white/[0.12] bg-[#080c12] px-2 py-1 text-xs text-white"
            />
          </label>
          <label className="flex cursor-pointer items-center gap-2 select-none">
            <input
              type="checkbox"
              checked={autoTunnel}
              onChange={(e) => setAutoTunnel(e.target.checked)}
              className="h-3.5 w-3.5 accent-sky-400"
            />
            <span>核心启动时自动拉起隧道</span>
          </label>
        </div>
      </SpotlightCard>

      {/* Actions & Danger Zone */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-white/[0.09] bg-[#0c121b] px-5 py-3.5">
        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={() => setConfirmRegen(true)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-amber-400/40 bg-amber-500/15 px-3 py-1.5 text-xs font-semibold text-amber-200 hover:bg-amber-500/25"
          >
            <KeyRound className="h-3.5 w-3.5" /> 重新生成访问口令
          </button>
          <button
            onClick={() => apiFetch('/api/server/open-folder', { method: 'POST', body: { target: 'data' } })}
            className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.12] px-3 py-1.5 text-xs text-slate-200 hover:bg-white/[0.06]"
          >
            <FolderOpen className="h-3.5 w-3.5" /> 打开数据目录
          </button>
          <span className="font-mono-code ml-2 text-[11px] text-slate-500">
            v{status?.version || '4.0.0'} · PID {status?.pid ?? '—'} · Node {status?.nodeVersion}
          </span>
        </div>
        <button
          onClick={() => setConfirmShutdown(true)}
          className="inline-flex items-center gap-1.5 rounded-lg border border-rose-500/40 bg-rose-500/15 px-3.5 py-1.5 text-xs font-semibold text-rose-200 hover:bg-rose-500/25"
        >
          <Power className="h-3.5 w-3.5" /> 安全关闭服务
        </button>
      </div>

      {/* Live Logs */}
      <div className="flex h-[280px] flex-col rounded-2xl border border-white/[0.09] bg-[#0c121b] p-4">
        <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            {(['tunnel', 'server'] as const).map((s) => (
              <button
                key={s}
                onClick={() => setSource(s)}
                className={cn(
                  'rounded-lg border px-2.5 py-1 text-xs font-semibold transition',
                  source === s
                    ? 'border-sky-400/50 bg-sky-500/20 text-sky-200'
                    : 'border-white/[0.08] text-slate-400 hover:text-white'
                )}
              >
                {s === 'tunnel' ? '隧道日志' : 'server.log'}
              </button>
            ))}
          </div>
          <div className="flex items-center gap-2">
            <input
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              placeholder="关键字过滤…"
              className="w-36 rounded-lg border border-white/[0.1] bg-[#080c12] px-2.5 py-1 text-xs text-white outline-none focus:border-sky-400"
            />
            <button
              onClick={() => setPaused((p) => !p)}
              className="inline-flex items-center gap-1 rounded-lg border border-white/[0.1] px-2.5 py-1 text-xs text-slate-300 hover:bg-white/[0.06]"
            >
              {paused ? <Play className="h-3 w-3" /> : <Pause className="h-3 w-3" />}
              {paused ? '恢复' : '暂停'}
            </button>
            <button
              onClick={onReloadLogs}
              className="rounded-lg border border-white/[0.1] px-2.5 py-1 text-xs text-slate-300 hover:bg-white/[0.06]"
            >
              重载
            </button>
            <button
              onClick={async () => {
                await copyToClipboard(visibleLines.join('\n'));
                onNotify('已复制可见日志', 'success');
              }}
              className="inline-flex items-center gap-1 rounded-lg border border-white/[0.1] px-2.5 py-1 text-xs text-slate-300 hover:bg-white/[0.06]"
            >
              <Copy className="h-3 w-3" /> 复制
            </button>
          </div>
        </div>
        <pre
          ref={logRef}
          className="font-mono-code min-h-0 flex-1 overflow-auto rounded-xl bg-[#070a10] p-3 text-[11px] leading-relaxed text-slate-300"
        >
          {visibleLines.length ? visibleLines.join('\n') : '暂无日志输出…'}
        </pre>
      </div>

      <ConfirmModal
        open={confirmRegen}
        title="重新生成访问口令？"
        message="生成后需要更新 Gemini 授权（以及 Antigravity 配置，若你有使用）。"
        checkboxLabel="同时吊销全部已有 OAuth 令牌（推荐）"
        confirmText="确认重新生成"
        danger
        onCancel={() => setConfirmRegen(false)}
        onConfirm={async ({ checked }) => {
          setConfirmRegen(false);
          const res = await apiFetch<{ token: string }>('/api/token/regenerate', {
            method: 'POST',
            body: { revokeOAuth: checked },
          });
          onTokenChanged(res.token);
          onNotify('已生成新访问口令', 'warning');
          onStatusChanged();
        }}
      />

      <ConfirmModal
        open={confirmShutdown}
        title="安全关闭 Local Share MCP？"
        message="将断开公网隧道并停止本地 MCP 服务。"
        confirmText="确认关闭"
        danger
        onCancel={() => setConfirmShutdown(false)}
        onConfirm={async () => {
          setConfirmShutdown(false);
          if (isDesktopShell()) {
            postNative('quitApp');
          } else {
            await apiFetch('/api/server/shutdown', { method: 'POST', body: {} });
            onNotify('服务正在关闭…', 'info');
          }
        }}
      />
      </div>
    </div>
  );
}
