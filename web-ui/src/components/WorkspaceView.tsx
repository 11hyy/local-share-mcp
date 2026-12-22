import { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { BorderBeam } from 'border-beam';
import {
  FolderOpen,
  Lock,
  Unlock,
  Copy,
  Link2,
  ShieldAlert,
  ShieldCheck,
  FileText,
  Folder,
  ArrowUp,
  RefreshCw,
  Send,
  RotateCw,
  X,
} from 'lucide-react';
import { SpotlightCard } from '@/components/ui/Primitives';
import { apiFetch, copyToClipboard } from '@/lib/api';
import { cn, formatBytes, formatShortTime } from '@/lib/utils';
import type { ActivityEntry, AppStatus, FileEntry, TaskWorkspace } from '@/types';

interface Props {
  status: AppStatus | null;
  activeTask: TaskWorkspace | null;
  activities: ActivityEntry[];
  onSetWriteMode: (allowWrite: boolean) => void;
  onCopyDedicatedUrl: () => void;
  onCopyTaskPrompt: () => void;
  onRestartTunnel: () => void;
  onOpenRootFolder: () => void;
  onNotify: (t: string, tone?: 'success' | 'warning' | 'error' | 'info') => void;
}

const ALL_TOOLS = [
  { name: 'shared_info', write: false },
  { name: 'list_files', write: false },
  { name: 'read_text_file', write: false },
  { name: 'file_info', write: false },
  { name: 'find_files', write: false },
  { name: 'write_text_file', write: true },
  { name: 'make_directory', write: true },
  { name: 'move_file', write: true },
  { name: 'delete_file', write: true },
];

export function WorkspaceView({
  status,
  activeTask,
  activities,
  onSetWriteMode,
  onCopyDedicatedUrl,
  onCopyTaskPrompt,
  onRestartTunnel,
  onOpenRootFolder,
  onNotify,
}: Props) {
  const [filter, setFilter] = useState<'all' | 'write' | 'read' | 'system_auth' | 'error'>('all');
  const [relPath, setRelPath] = useState('.');
  const [parentPath, setParentPath] = useState<string | null>(null);
  const [files, setFiles] = useState<FileEntry[]>([]);
  const [preview, setPreview] = useState<{ name: string; content: string; isBinary: boolean } | null>(null);

  const allowWrite = Boolean(status?.allowWrite);
  const enabledSet = new Set((status?.tools || []).filter((t) => t.enabled).map((t) => t.name));
  const tun = status?.tunnel;
  const epoch = status?.epoch;

  async function loadFiles(p = relPath) {
    try {
      const res = await apiFetch<{ path: string; parent: string | null; entries: FileEntry[] }>(
        `/api/files?path=${encodeURIComponent(p)}&limit=120`
      );
      setRelPath(res.path);
      setParentPath(res.parent);
      setFiles(res.entries || []);
    } catch {}
  }

  useEffect(() => {
    setRelPath('.');
    setPreview(null);
    loadFiles('.');
  }, [status?.root]);

  const filtered = [...activities]
    .reverse()
    .filter((it) => {
      if (filter === 'all') return true;
      if (filter === 'error') return it.isError;
      if (filter === 'system_auth') return it.kind === 'system' || it.kind === 'auth';
      return it.kind === filter;
    });

  return (
    <div className="flex h-full min-w-0">
      {/* Center Activity & Control Canvas */}
      <div className="flex min-w-0 flex-1 flex-col p-5">
        {/* Header */}
        <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2.5">
              <h2 className="font-display truncate text-2xl font-bold tracking-tight text-white">
                {activeTask ? activeTask.name : '待机浏览（只读）'}
              </h2>
              <span
                className={cn(
                  'inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold',
                  allowWrite
                    ? 'border-emerald-400/40 bg-emerald-500/15 text-emerald-300'
                    : 'border-amber-400/40 bg-amber-500/15 text-amber-300'
                )}
              >
                {allowWrite ? <Unlock className="h-3 w-3" /> : <Lock className="h-3 w-3" />}
                {allowWrite ? '已授权读写' : '仅只读'}
              </span>
            </div>
            <button
              onClick={onOpenRootFolder}
              className="font-mono-code mt-1 inline-flex max-w-full items-center gap-1.5 truncate text-xs text-sky-400 transition hover:text-sky-300"
            >
              <FolderOpen className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">{status?.root || '未挂载目录'}</span>
            </button>
          </div>

          {/* Animated sliding segmented permission switcher */}
          <div className="relative inline-flex items-center rounded-xl border border-white/[0.1] bg-[#080c12] p-1">
            {[
              { id: 'read', label: '只读浏览', val: false },
              { id: 'write', label: '任务读写', val: true },
            ].map((opt) => {
              const active = allowWrite === opt.val;
              return (
                <button
                  key={opt.id}
                  onClick={() => onSetWriteMode(opt.val)}
                  className={cn(
                    'relative z-10 rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-colors',
                    active ? (opt.val ? 'text-emerald-200' : 'text-amber-200') : 'text-slate-400 hover:text-slate-200'
                  )}
                >
                  {active && (
                    <motion.span
                      layoutId="perm-pill"
                      transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                      className={cn(
                        'absolute inset-0 -z-10 rounded-lg border',
                        opt.val
                          ? 'border-emerald-400/50 bg-emerald-500/20'
                          : 'border-amber-400/50 bg-amber-500/20'
                      )}
                    />
                  )}
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* KPI Telemetry Strip */}
        <div className="mb-3.5 grid grid-cols-2 gap-2.5 lg:grid-cols-4">
          <SpotlightCard className="p-3" spotColor="rgba(59,158,255,0.16)">
            <button
              onClick={async () => {
                if (tun?.mcpUrl) {
                  await copyToClipboard(tun.mcpUrl);
                  onNotify('已复制公网 MCP 地址', 'success');
                }
              }}
              className="flex w-full items-center justify-between text-left"
            >
              <div>
                <div className="text-[11px] text-slate-400">公网隧道</div>
                <div
                  className={cn(
                    'mt-0.5 text-xs font-bold',
                    tun?.status === 'connected'
                      ? tun.provider === 'localhost.run'
                        ? 'text-amber-300'
                        : 'text-sky-300'
                      : 'text-rose-300'
                  )}
                >
                  {tun?.status === 'connected'
                    ? tun.provider === 'cloudflare'
                      ? 'Cloudflare HTTPS'
                      : tun.provider === 'localhost.run'
                        ? 'localhost.run'
                        : '固定域名'
                    : tun?.status === 'starting'
                      ? '连接中…'
                      : '未连接'}
                </div>
              </div>
              <Copy className="h-3.5 w-3.5 text-slate-500" />
            </button>
          </SpotlightCard>

          <SpotlightCard className="p-3" spotColor="rgba(34,197,139,0.16)">
            <div className="text-[11px] text-slate-400">已启用工具</div>
            <div className="font-display tabular-nums mt-0.5 text-sm font-bold text-white">
              <span className={allowWrite ? 'text-emerald-400' : 'text-amber-300'}>{enabledSet.size}</span>
              <span className="text-slate-500"> / 9</span>
            </div>
          </SpotlightCard>

          <SpotlightCard className="p-3" spotColor="rgba(129,140,248,0.16)">
            <div className="text-[11px] text-slate-400">防窜目录防呆锁</div>
            <div className="mt-0.5 flex items-center gap-1.5 text-xs font-bold">
              {epoch && epoch.blockedWrites > 0 ? (
                <>
                  <ShieldAlert className="h-3.5 w-3.5 text-amber-400" />
                  <span className="text-amber-300">已拦截 {epoch.blockedWrites}</span>
                </>
              ) : (
                <>
                  <ShieldCheck className="h-3.5 w-3.5 text-indigo-300" />
                  <span className="text-indigo-200">{epoch?.guardActive ? '激活保护中' : '就绪待命'}</span>
                </>
              )}
            </div>
          </SpotlightCard>

          <SpotlightCard className="p-3" spotColor="rgba(245,166,35,0.16)">
            <div className="text-[11px] text-slate-400">授权 / 工具调用</div>
            <div className="font-display tabular-nums mt-0.5 text-sm font-bold text-white">
              {status?.oauthCounts?.clients ?? 0} <span className="text-slate-500">/</span> {status?.stats?.toolCalls ?? 0}
            </div>
          </SpotlightCard>
        </div>

        {/* Filter Bar + Dedicated URL action */}
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            {[
              { id: 'all', label: '全部' },
              { id: 'write', label: '文件写入' },
              { id: 'read', label: '读取搜索' },
              { id: 'system_auth', label: '授权与任务' },
              { id: 'error', label: '拦截 / 错误' },
            ].map((f) => {
              const on = filter === f.id;
              return (
                <button
                  key={f.id}
                  onClick={() => setFilter(f.id as typeof filter)}
                  className={cn(
                    'rounded-lg border px-2.5 py-1 text-[11px] font-medium transition',
                    on
                      ? 'border-sky-400/50 bg-sky-500/20 text-sky-200'
                      : 'border-white/[0.08] bg-white/[0.02] text-slate-400 hover:text-slate-200'
                  )}
                >
                  {f.label}
                </button>
              );
            })}
          </div>
          <div className="flex items-center gap-1.5">
            <button
              onClick={onCopyDedicatedUrl}
              className="inline-flex items-center gap-1.5 rounded-lg border border-sky-400/35 bg-sky-500/15 px-2.5 py-1 text-[11px] font-semibold text-sky-200 transition hover:bg-sky-500/25"
              title="复制仅绑定当前任务的硬隔离地址 /t/<taskId>/mcp"
            >
              <Link2 className="h-3 w-3" /> 复制专属 URL
            </button>
            <button
              onClick={onRestartTunnel}
              className="inline-flex items-center gap-1 rounded-lg border border-white/[0.1] bg-white/[0.04] px-2.5 py-1 text-[11px] text-slate-300 hover:bg-white/[0.08]"
            >
              <RotateCw className="h-3 w-3" /> 重启隧道
            </button>
          </div>
        </div>

        {/* Live Activity Feed */}
        <div className="flex-1 space-y-2 overflow-y-auto pr-1">
          <AnimatePresence initial={false}>
            {filtered.length === 0 ? (
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                className="flex h-48 flex-col items-center justify-center rounded-2xl border border-dashed border-white/[0.1] bg-[#0c1119]/60 p-6 text-center"
              >
                <div className="text-sm font-semibold text-slate-200">任务工作区已就绪</div>
                <div className="mt-1.5 max-w-sm text-xs text-slate-500">
                  Gemini 的每一次文件读取、写入、建目录、OAuth 授权与防呆锁拦截都会实时呈现在这里。
                </div>
              </motion.div>
            ) : (
              filtered.map((it) => {
                const style = it.isError
                  ? { bar: 'bg-rose-500', badge: 'bg-rose-500/15 text-rose-300 border-rose-500/40', label: '拦截' }
                  : it.kind === 'write'
                    ? { bar: 'bg-emerald-500', badge: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40', label: '写入' }
                    : it.kind === 'auth'
                      ? { bar: 'bg-amber-500', badge: 'bg-amber-500/15 text-amber-300 border-amber-500/40', label: '授权' }
                      : it.kind === 'system'
                        ? { bar: 'bg-indigo-400', badge: 'bg-indigo-500/15 text-indigo-200 border-indigo-400/40', label: '任务' }
                        : { bar: 'bg-sky-500', badge: 'bg-sky-500/15 text-sky-300 border-sky-400/40', label: '读取' };
                return (
                  <motion.div
                    key={it.id}
                    layout
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, scale: 0.98 }}
                    transition={{ duration: 0.2 }}
                    className="flex overflow-hidden rounded-xl border border-white/[0.08] bg-[#0e141f]/90"
                  >
                    <div className={cn('w-1 shrink-0', style.bar)} />
                    <div className="min-w-0 flex-1 px-3.5 py-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex min-w-0 items-center gap-2">
                          <span className={cn('shrink-0 rounded border px-1.5 py-0.5 text-[10px] font-bold', style.badge)}>
                            {style.label}
                          </span>
                          <span className="truncate text-xs font-semibold text-white">{it.title}</span>
                        </div>
                        <span className="font-mono-code shrink-0 text-[10.5px] text-slate-500 tabular-nums">
                          {formatShortTime(it.ts)}
                          {it.durationMs !== null ? ` · ${it.durationMs}ms` : ''}
                        </span>
                      </div>
                      {it.detail && (
                        <div className="font-mono-code mt-1 truncate text-[11px] text-slate-400">{it.detail}</div>
                      )}
                    </div>
                  </motion.div>
                );
              })
            )}
          </AnimatePresence>
        </div>

        {/* Bottom Floating BorderBeam Prompt Dock */}
        <BorderBeam size="sm" strength={0.65} colorVariant="ocean" className="mt-3 rounded-2xl">
          <div className="flex items-center justify-between gap-3 rounded-2xl border border-white/[0.12] bg-[#0d1420]/95 px-4 py-3">
            <div className="min-w-0 truncate text-xs text-slate-300">
              {activeTask
                ? `当前任务「${activeTask.name}」· ${allowWrite ? '已自动开启读写权限' : '当前只读'} · 复制指令可直接粘贴给 Gemini`
                : '在左侧点击任意任务，自动挂载对应目录并开启文件读写权限'}
            </div>
            <button
              onClick={onCopyTaskPrompt}
              className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-sky-500 px-3.5 py-2 text-xs font-bold text-white shadow-lg shadow-sky-500/25 transition hover:bg-sky-400"
            >
              <Send className="h-3.5 w-3.5" /> 复制任务指令
            </button>
          </div>
        </BorderBeam>
      </div>

      {/* Right File & Tool Matrix Inspector */}
      <div className="hidden w-[264px] shrink-0 flex-col border-l border-white/[0.08] bg-[#0a0f17] p-4 lg:flex">
        <div className="mb-3 flex items-center justify-between">
          <span className="text-xs font-bold text-white">任务文件</span>
          <span
            className={cn(
              'rounded border px-2 py-0.5 text-[10px] font-bold',
              allowWrite
                ? 'border-emerald-400/40 bg-emerald-500/15 text-emerald-300'
                : 'border-amber-400/40 bg-amber-500/15 text-amber-300'
            )}
          >
            {allowWrite ? '读写' : '只读'}
          </span>
        </div>

        <div className="mb-2 flex items-center gap-1.5">
          <div className="font-mono-code min-w-0 flex-1 truncate rounded-md bg-white/[0.04] px-2 py-1 text-[10.5px] text-slate-400">
            {relPath === '.' ? '/' : `/${relPath}`}
          </div>
          <button
            disabled={parentPath === null}
            onClick={() => parentPath !== null && loadFiles(parentPath)}
            className="rounded-md border border-white/[0.08] p-1 text-slate-400 hover:text-white disabled:opacity-35"
            title="上级"
          >
            <ArrowUp className="h-3 w-3" />
          </button>
          <button
            onClick={() => loadFiles(relPath)}
            className="rounded-md border border-white/[0.08] p-1 text-slate-400 hover:text-white"
            title="刷新"
          >
            <RefreshCw className="h-3 w-3" />
          </button>
        </div>

        <div className="flex-1 space-y-0.5 overflow-y-auto">
          {files.length === 0 ? (
            <div className="p-4 text-center text-[11px] text-slate-500">目录为空</div>
          ) : (
            files.map((e) => (
              <button
                key={e.relPath}
                onClick={async () => {
                  if (e.type === 'dir') {
                    loadFiles(e.relPath);
                  } else {
                    try {
                      const r = await apiFetch<{ content: string; isBinary: boolean }>(
                        `/api/files/read?path=${encodeURIComponent(e.relPath)}&maxBytes=20000`
                      );
                      setPreview({ name: e.name, content: r.content, isBinary: r.isBinary });
                    } catch {}
                  }
                }}
                className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-xs transition hover:bg-white/[0.06]"
              >
                {e.type === 'dir' ? (
                  <Folder className="h-3.5 w-3.5 shrink-0 text-sky-400" />
                ) : (
                  <FileText className="h-3.5 w-3.5 shrink-0 text-slate-500" />
                )}
                <span className={cn('min-w-0 flex-1 truncate', e.type === 'dir' ? 'text-sky-100' : 'text-slate-300')}>
                  {e.name}
                </span>
                {e.type !== 'dir' && (
                  <span className="font-mono-code shrink-0 text-[10px] text-slate-600">{formatBytes(e.size)}</span>
                )}
              </button>
            ))
          )}
        </div>

        {preview && (
          <div className="mt-2.5 rounded-xl border border-white/[0.1] bg-[#070b11] p-2.5">
            <div className="mb-1 flex items-center justify-between">
              <span className="font-mono-code truncate text-[10.5px] font-semibold text-sky-300">{preview.name}</span>
              <button onClick={() => setPreview(null)} className="text-slate-500 hover:text-white">
                <X className="h-3 w-3" />
              </button>
            </div>
            <pre className="font-mono-code max-h-28 overflow-auto text-[10px] leading-relaxed text-slate-300 whitespace-pre-wrap break-all">
              {preview.isBinary ? '[二进制文件，暂不预览文本]' : preview.content}
            </pre>
          </div>
        )}

        <div className="mt-3 border-t border-white/[0.08] pt-3">
          <div className="mb-2 text-[11px] font-semibold text-slate-400">MCP 工具权限快照</div>
          <div className="flex flex-wrap gap-1.5">
            {ALL_TOOLS.map((t) => {
              const on = enabledSet.has(t.name);
              return (
                <span
                  key={t.name}
                  className={cn(
                    'font-mono-code rounded border px-1.5 py-0.5 text-[9.5px] transition',
                    on
                      ? t.write
                        ? 'border-emerald-400/40 bg-emerald-500/15 text-emerald-300'
                        : 'border-sky-400/40 bg-sky-500/15 text-sky-300'
                      : 'border-white/[0.07] bg-white/[0.02] text-slate-600'
                  )}
                >
                  {t.name}
                </span>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
