import { useState } from 'react';
import { Play, Wrench, CheckCircle2, AlertTriangle, Loader2 } from 'lucide-react';
import { apiFetch } from '@/lib/api';
import { cn } from '@/lib/utils';
import type { AppStatus, ToolItem } from '@/types';

export function PlaygroundView({ status }: { status: AppStatus | null }) {
  const tools = status?.tools || [];
  const [selected, setSelected] = useState<string>(tools[0]?.name || 'shared_info');
  const [argsText, setArgsText] = useState<string>('{}');
  const [running, setRunning] = useState(false);
  const [output, setOutput] = useState<{
    durationMs: number;
    isError: boolean;
    result: unknown;
    rawRpc: unknown;
  } | null>(null);
  const [err, setErr] = useState('');

  const curTool: ToolItem | undefined = tools.find((t) => t.name === selected);

  function pickTool(t: ToolItem) {
    setSelected(t.name);
    setArgsText(JSON.stringify(t.sampleArgs || {}, null, 2));
    setOutput(null);
    setErr('');
  }

  async function runTest() {
    setRunning(true);
    setErr('');
    try {
      const args = argsText.trim() ? JSON.parse(argsText) : {};
      const res = await apiFetch<{
        durationMs: number;
        isError: boolean;
        result: unknown;
        rawRpc: unknown;
      }>('/api/mcp/test', { method: 'POST', body: { tool: selected, args } });
      setOutput(res);
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setRunning(false);
    }
  }

  return (
    <div className="flex h-full flex-col p-5">
      <div className="mb-4">
        <h2 className="font-display text-xl font-bold text-white">MCP 工具调试台</h2>
        <p className="mt-1 text-xs text-slate-400">
          直接向本机 <code className="font-mono-code text-sky-300">http://127.0.0.1:{status?.port ?? 3000}/mcp</code> 发送真实 JSON-RPC 2.0 调用。
        </p>
      </div>

      <div className="grid min-h-0 flex-1 grid-cols-1 gap-4 md:grid-cols-[230px_1fr]">
        <div className="space-y-1.5 overflow-y-auto rounded-2xl border border-white/[0.09] bg-[#0c121b] p-2.5">
          {tools.map((t) => (
            <button
              key={t.name}
              onClick={() => pickTool(t)}
              className={cn(
                'flex w-full items-center justify-between rounded-xl border px-3 py-2.5 text-left transition',
                selected === t.name
                  ? 'border-sky-400/50 bg-sky-500/15 text-white'
                  : 'border-transparent text-slate-300 hover:bg-white/[0.04]'
              )}
            >
              <div className="min-w-0">
                <div className="font-mono-code truncate text-xs font-semibold">{t.name}</div>
                <div className="truncate text-[10.5px] text-slate-500">{t.title}</div>
              </div>
              <span
                className={cn(
                  'shrink-0 rounded px-1.5 py-0.5 text-[10px] font-bold',
                  !t.enabled
                    ? 'bg-white/[0.05] text-slate-500'
                    : t.mode === 'write'
                      ? 'bg-emerald-500/15 text-emerald-300'
                      : 'bg-sky-500/15 text-sky-300'
                )}
              >
                {!t.enabled ? '禁用' : t.mode === 'write' ? '写' : '读'}
              </span>
            </button>
          ))}
        </div>

        <div className="flex min-h-0 flex-col gap-3">
          <div className="rounded-2xl border border-white/[0.09] bg-[#0c121b] p-4">
            <div className="mb-2 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Wrench className="h-4 w-4 text-sky-400" />
                <span className="font-mono-code text-sm font-bold text-white">{selected}</span>
              </div>
              <button
                disabled={running}
                onClick={runTest}
                className="inline-flex items-center gap-1.5 rounded-xl bg-sky-500 px-4 py-1.5 text-xs font-bold text-white hover:bg-sky-400 disabled:opacity-50"
              >
                {running ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Play className="h-3.5 w-3.5" />}
                运行测试
              </button>
            </div>
            <p className="mb-3 text-xs text-slate-400">{curTool?.description}</p>
            <textarea
              value={argsText}
              onChange={(e) => setArgsText(e.target.value)}
              rows={3}
              className="font-mono-code w-full rounded-xl border border-white/[0.1] bg-[#070b11] p-3 text-xs text-sky-100 outline-none focus:border-sky-400"
            />
            {err && <div className="mt-2 rounded-lg bg-rose-500/15 px-3 py-2 text-xs text-rose-300">{err}</div>}
          </div>

          <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-2xl border border-white/[0.09] bg-[#0c121b] p-4">
            <div className="mb-2 flex items-center justify-between text-xs">
              <span className="font-semibold text-slate-300">执行结果</span>
              {output && (
                <div className="flex items-center gap-2">
                  <span
                    className={cn(
                      'inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-bold',
                      output.isError ? 'bg-rose-500/15 text-rose-300' : 'bg-emerald-500/15 text-emerald-300'
                    )}
                  >
                    {output.isError ? <AlertTriangle className="h-3 w-3" /> : <CheckCircle2 className="h-3 w-3" />}
                    {output.isError ? '返回错误' : '执行成功'}
                  </span>
                  <span className="font-mono-code text-[11px] text-slate-400">{output.durationMs} ms</span>
                </div>
              )}
            </div>
            <pre className="font-mono-code min-h-0 flex-1 overflow-auto rounded-xl bg-[#070b11] p-3.5 text-[11px] leading-relaxed text-slate-200">
              {output
                ? typeof output.result === 'string'
                  ? output.result
                  : JSON.stringify(output.result, null, 2)
                : '点击「运行测试」查看返回结果…'}
            </pre>
          </div>
        </div>
      </div>
    </div>
  );
}
