import { useEffect, useState } from 'react';
import { BorderBeam } from 'border-beam';
import {
  Activity,
  Copy,
  CheckCircle2,
  XCircle,
  Loader2,
  Link2,
  Sparkles,
  Download,
  Terminal,
  FolderOpen,
} from 'lucide-react';
import { SpotlightCard } from '@/components/ui/Primitives';
import { apiFetch, copyToClipboard } from '@/lib/api';
import { cn } from '@/lib/utils';
import type { AppStatus, DiagnosticCheck, TaskWorkspace } from '@/types';

interface Props {
  status: AppStatus | null;
  tasks: TaskWorkspace[];
  onNotify: (t: string, tone?: 'success' | 'warning' | 'error' | 'info') => void;
  onStatusChanged: () => void;
}

export function ConnectDiagView({ status, tasks, onNotify, onStatusChanged }: Props) {
  const [snippets, setSnippets] = useState<{
    geminiUrl: string;
    localUrl: string;
    antigravityJson: string;
    genericMcpJson: string;
    curlCmd: string;
    cliCmd: string;
    psLaunchCmd: string;
  } | null>(null);
  const [checks, setChecks] = useState<DiagnosticCheck[] | null>(null);
  const [checking, setChecking] = useState(false);

  async function loadSnippets() {
    try {
      const res = await apiFetch<typeof snippets>('/api/clients/snippets');
      setSnippets(res as typeof snippets);
    } catch {}
  }

  useEffect(() => {
    loadSnippets();
  }, [status?.tunnel?.mcpUrl, status?.root, status?.allowWrite]);

  async function runDiag() {
    setChecking(true);
    try {
      const res = await apiFetch<{ checks: DiagnosticCheck[]; allOk: boolean }>('/api/diagnostics');
      setChecks(res.checks || []);
      onNotify(res.allOk ? '全部自检项通过' : '部分自检项未通过，请查看详情', res.allOk ? 'success' : 'warning');
    } catch (e) {
      onNotify(e instanceof Error ? e.message : String(e), 'error');
    } finally {
      setChecking(false);
    }
  }

  function downloadScript(filename: string, content: string) {
    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    a.click();
    URL.revokeObjectURL(a.href);
  }

  const pubBase = status?.tunnel?.publicUrl || '';

  return (
    <div className="h-full overflow-y-auto p-6">
      <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-xl font-bold text-white">接入向导与连接自检</h2>
          <p className="mt-1 text-xs text-slate-400">
            专为 Google Gemini 桌面版设计，同时兼容 claude.ai 自定义连接器与本机 Antigravity 调试。
          </p>
        </div>
        <button
          disabled={checking}
          onClick={runDiag}
          className="inline-flex items-center gap-1.5 rounded-xl bg-sky-500 px-4 py-2 text-xs font-bold text-white shadow-lg shadow-sky-500/25 hover:bg-sky-400 disabled:opacity-50"
        >
          {checking ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Activity className="h-3.5 w-3.5" />}
          一键连接自检
        </button>
      </div>

      {/* Diagnostics Result Cards */}
      {checks && (
        <BorderBeam size="sm" strength={0.55} colorVariant="ocean" className="rounded-2xl">
          <div className="grid gap-2.5 rounded-2xl border border-white/[0.1] bg-[#0c1420] p-4 sm:grid-cols-2">
            {checks.map((c) => (
              <div
                key={c.name}
                className={cn(
                  'flex items-start gap-2.5 rounded-xl border px-3.5 py-2.5',
                  c.ok
                    ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-100'
                    : 'border-rose-500/35 bg-rose-500/10 text-rose-100'
                )}
              >
                {c.ok ? (
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
                ) : (
                  <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
                )}
                <div className="min-w-0">
                  <div className="text-xs font-semibold">{c.name}</div>
                  <div className="font-mono-code mt-0.5 break-all text-[11px] opacity-80">{c.detail}</div>
                </div>
              </div>
            ))}
          </div>
        </BorderBeam>
      )}

      {/* Per-Task Hard-Isolated URLs */}
      <SpotlightCard className="p-5">
        <div className="mb-3 flex items-center gap-2 text-sm font-semibold text-white">
          <Link2 className="h-4 w-4 text-sky-400" /> 每任务专属硬隔离 URL（多对话绝不窜目录）
        </div>
        <p className="mb-3 text-xs text-slate-400">
          每个任务拥有独立路径 <code className="font-mono-code text-sky-300">/t/&lt;taskId&gt;/mcp</code>，固定绑定对应文件夹与读写权限，在 Gemini 或 claude.ai 中分别绑定后互不干扰。
        </p>
        <div className="space-y-2">
          {tasks.length === 0 ? (
            <div className="text-xs text-slate-500">请先在左侧创建任务</div>
          ) : (
            tasks.map((t) => {
              const url = pubBase ? `${pubBase}/t/${encodeURIComponent(t.id)}/mcp` : `http://127.0.0.1:${status?.port ?? 3000}/t/${encodeURIComponent(t.id)}/mcp`;
              return (
                <div
                  key={t.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/[0.08] bg-[#080c12] px-3.5 py-2.5"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-semibold text-white">{t.name}</span>
                      <span
                        className={cn(
                          'rounded px-1.5 py-0.5 text-[10px] font-bold',
                          t.allowWrite ? 'bg-emerald-500/15 text-emerald-300' : 'bg-amber-500/15 text-amber-300'
                        )}
                      >
                        {t.allowWrite ? '读写' : '只读'}
                      </span>
                    </div>
                    <div className="font-mono-code mt-1 truncate text-[11px] text-sky-300">{url}</div>
                  </div>
                  <button
                    onClick={async () => {
                      await copyToClipboard(url);
                      onNotify(`已复制「${t.name}」专属 URL`, 'success');
                    }}
                    className="inline-flex items-center gap-1 rounded-lg bg-sky-500/20 px-3 py-1.5 text-xs font-semibold text-sky-200 hover:bg-sky-500/30"
                  >
                    <Copy className="h-3.5 w-3.5" /> 复制
                  </button>
                </div>
              );
            })
          )}
        </div>
      </SpotlightCard>

      {/* Antigravity & CLI Snippets */}
      <div className="grid gap-5 lg:grid-cols-2">
        <SpotlightCard className="p-5">
          <div className="mb-2 flex items-center justify-between">
            <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-white">
              <Sparkles className="h-4 w-4 text-emerald-400" /> Antigravity 本机直连
            </span>
            <button
              onClick={async () => {
                await apiFetch('/api/server/open-folder', { method: 'POST', body: { target: 'antigravity' } });
              }}
              className="inline-flex items-center gap-1 text-[11px] text-slate-400 hover:text-white"
            >
              <FolderOpen className="h-3 w-3" /> 打开目录
            </button>
          </div>
          <p className="mb-3 text-xs text-slate-400">
            状态：{status?.antigravity?.configured ? (status.antigravity.tokenMatches ? '已配置且口令匹配' : '已配置（口令需同步）') : '尚未写入'}
          </p>
          <pre className="font-mono-code mb-3 max-h-40 overflow-auto rounded-xl bg-[#070b11] p-3 text-[11px] text-slate-300">
            {snippets?.antigravityJson || '加载中…'}
          </pre>
          <div className="flex flex-wrap gap-2">
            <button
              onClick={async () => {
                const res = await apiFetch<{ backupPath: string | null }>('/api/clients/apply-antigravity', { method: 'POST', body: {} });
                onNotify(res.backupPath ? '已写入 Antigravity 配置（已备份 .bak）' : '已写入 Antigravity 配置', 'success');
                onStatusChanged();
              }}
              className="rounded-lg bg-emerald-500 px-3.5 py-1.5 text-xs font-bold text-slate-950 hover:bg-emerald-400"
            >
              一键写入 Antigravity 配置
            </button>
            <button
              onClick={async () => {
                if (snippets?.antigravityJson) {
                  await copyToClipboard(snippets.antigravityJson);
                  onNotify('已复制 JSON 片段', 'success');
                }
              }}
              className="rounded-lg border border-white/[0.12] px-3 py-1.5 text-xs text-slate-200 hover:bg-white/[0.06]"
            >
              复制 JSON
            </button>
          </div>
        </SpotlightCard>

        <SpotlightCard className="p-5" spotColor="rgba(245,166,35,0.12)">
          <div className="mb-2 flex items-center gap-1.5 text-sm font-semibold text-white">
            <Terminal className="h-4 w-4 text-amber-400" /> 命令行与一键脚本
          </div>
          <pre className="font-mono-code mb-3 max-h-40 overflow-auto rounded-xl bg-[#070b11] p-3 text-[11px] text-slate-300">
            {snippets?.curlCmd || '加载中…'}
          </pre>
          <div className="flex flex-wrap gap-2">
            <button
              onClick={async () => {
                if (snippets?.curlCmd) {
                  await copyToClipboard(snippets.curlCmd);
                  onNotify('已复制 curl 调试命令', 'success');
                }
              }}
              className="rounded-lg border border-white/[0.12] px-3 py-1.5 text-xs text-slate-200 hover:bg-white/[0.06]"
            >
              复制 curl
            </button>
            <button
              onClick={() => snippets?.cliCmd && downloadScript('start-local-share-mcp.bat', `@echo off\r\nchcp 65001 >nul\r\n${snippets.cliCmd}\r\n`)}
              className="inline-flex items-center gap-1 rounded-lg border border-white/[0.12] px-3 py-1.5 text-xs text-slate-200 hover:bg-white/[0.06]"
            >
              <Download className="h-3.5 w-3.5" /> 下载 .bat
            </button>
            <button
              onClick={() => snippets?.psLaunchCmd && downloadScript('start-local-share-mcp.ps1', `${snippets.psLaunchCmd}\n`)}
              className="inline-flex items-center gap-1 rounded-lg border border-white/[0.12] px-3 py-1.5 text-xs text-slate-200 hover:bg-white/[0.06]"
            >
              <Download className="h-3.5 w-3.5" /> 下载 .ps1
            </button>
          </div>
        </SpotlightCard>
      </div>
      </div>
    </div>
  );
}
