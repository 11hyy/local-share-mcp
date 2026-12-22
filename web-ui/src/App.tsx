import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { ThinkingOrb } from 'thinking-orbs';
import {
  LayoutDashboard,
  FolderKanban,
  ShieldCheck,
  TerminalSquare,
  Link2,
  Settings,
  Plus,
  Lock,
  KeyRound,
  X,
} from 'lucide-react';
import { ConnectLaunchpad } from '@/components/ConnectLaunchpad';
import { WorkspaceView } from '@/components/WorkspaceView';
import { FilesView } from '@/components/FilesView';
import { OAuthView } from '@/components/OAuthView';
import { PlaygroundView } from '@/components/PlaygroundView';
import { ConnectDiagView } from '@/components/ConnectDiagView';
import { SettingsLogsView } from '@/components/SettingsLogsView';
import { LocalFolderPickerModal, ToastStack, type ToastMessage } from '@/components/ui/Primitives';
import { apiFetch, copyToClipboard, isDesktopShell, postNative, requestNativeFolder } from '@/lib/api';
import { cn } from '@/lib/utils';
import type {
  ActiveView,
  ActivityEntry,
  AppStatus,
  CfProgressDetail,
  TaskWorkspace,
} from '@/types';

const NAV_ITEMS: Array<{ id: ActiveView; label: string; icon: typeof LayoutDashboard }> = [
  { id: 'workspace', label: '工作台', icon: LayoutDashboard },
  { id: 'files', label: '共享文件', icon: FolderKanban },
  { id: 'oauth', label: 'OAuth 授权', icon: ShieldCheck },
  { id: 'playground', label: '工具调试', icon: TerminalSquare },
  { id: 'connect', label: '接入与自检', icon: Link2 },
  { id: 'settings', label: '日志与设置', icon: Settings },
];

function folderBasename(p: string): string {
  const clean = p.replace(/[\\/]+$/, '');
  const parts = clean.split(/[\\/]/);
  return parts[parts.length - 1] || clean || '任务';
}

export function App() {
  const params = new URLSearchParams(window.location.search);
  const [stage, setStage] = useState<'connect' | 'harness'>(
    params.get('openHarness') === '1' ? 'harness' : 'connect'
  );
  const [activeView, setActiveView] = useState<ActiveView>('workspace');
  const [status, setStatus] = useState<AppStatus | null>(null);
  const [token, setToken] = useState('');
  const [tasks, setTasks] = useState<TaskWorkspace[]>([]);
  const [activeTaskId, setActiveTaskId] = useState('');
  const [activities, setActivities] = useState<ActivityEntry[]>([]);
  const [serverLogs, setServerLogs] = useState<string[]>([]);
  const [tunnelLogs, setTunnelLogs] = useState<string[]>([]);
  const [cfProgress, setCfProgress] = useState<CfProgressDetail | null>(null);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const [pickerState, setPickerState] = useState<{ open: boolean; purpose: 'newTask' | 'changeRoot' }>({
    open: false,
    purpose: 'newTask',
  });

  const baselineRef = useRef<{ reqs: number; access: number; autoEntered: boolean }>({
    reqs: -1,
    access: -1,
    autoEntered: params.get('openHarness') === '1',
  });
  const lastActivityIdRef = useRef(0);

  function notify(text: string, tone: ToastMessage['tone'] = 'info') {
    const id = `${Date.now()}_${Math.random().toString(16).slice(2)}`;
    setToasts((prev) => [...prev.slice(-3), { id, text, tone }]);
    setTimeout(() => setToasts((prev) => prev.filter((t) => t.id !== id)), 3200);
  }

  async function refreshStatus() {
    try {
      const st = await apiFetch<AppStatus>('/api/status');
      setStatus(st);
      if (baselineRef.current.reqs < 0) {
        baselineRef.current.reqs = st.stats?.totalRequests ?? 0;
        baselineRef.current.access = st.oauthCounts?.accessTokens ?? 0;
      } else if (
        !baselineRef.current.autoEntered &&
        ((st.stats?.totalRequests ?? 0) > baselineRef.current.reqs ||
          (st.oauthCounts?.accessTokens ?? 0) > baselineRef.current.access)
      ) {
        baselineRef.current.autoEntered = true;
        setStage('harness');
        setActiveView('workspace');
        notify('检测到 Gemini 已接入，已自动进入任务工作台', 'success');
      }
      return st;
    } catch {
      return null;
    }
  }

  async function loadTasks(currentRoot?: string) {
    try {
      const res = await apiFetch<{ tasks: TaskWorkspace[] }>('/api/tasks');
      let list = res.tasks || [];
      if (list.length === 0 && currentRoot) {
        const def: TaskWorkspace = {
          id: 'default',
          name: folderBasename(currentRoot),
          folder: currentRoot,
          allowWrite: true,
          createdAt: new Date().toISOString(),
          lastActiveAt: new Date().toISOString(),
        };
        list = [def];
        await apiFetch('/api/tasks', { method: 'POST', body: { tasks: list } });
      }
      setTasks(list);
      const match = currentRoot
        ? list.find((t) => t.folder.toLowerCase() === currentRoot.toLowerCase())
        : undefined;
      setActiveTaskId((prev) => match?.id || prev || list[0]?.id || '');
    } catch {}
  }

  async function refreshActivity() {
    try {
      const res = await apiFetch<{ latestId: number; entries: ActivityEntry[] }>(
        `/api/activity?since=${lastActivityIdRef.current}&limit=100`
      );
      if (res.entries?.length) {
        setActivities((prev) => [...prev, ...res.entries].slice(-200));
      }
      lastActivityIdRef.current = Math.max(lastActivityIdRef.current, res.latestId || 0);
    } catch {}
  }

  async function reloadLogs() {
    try {
      const [s, t] = await Promise.all([
        apiFetch<{ lines: string[] }>('/api/logs?source=server&lines=160'),
        apiFetch<{ lines: string[] }>('/api/logs?source=tunnel&lines=160'),
      ]);
      setServerLogs(s.lines || []);
      setTunnelLogs(t.lines || []);
    } catch {}
  }

  async function persistTasks(next: TaskWorkspace[]) {
    setTasks(next);
    try {
      await apiFetch('/api/tasks', { method: 'POST', body: { tasks: next } });
    } catch {}
  }

  async function switchToTask(tw: TaskWorkspace) {
    setActiveTaskId(tw.id);
    const updated = tasks.map((t) =>
      t.id === tw.id ? { ...t, lastActiveAt: new Date().toISOString() } : t
    );
    await persistTasks(updated);
    await apiFetch('/api/config', {
      method: 'POST',
      body: { root: tw.folder, allowWrite: tw.allowWrite },
    });
    await apiFetch('/api/activity/note', {
      method: 'POST',
      body: {
        kind: 'system',
        title: `已切换任务「${tw.name}」`,
        detail: `自动挂载 ${tw.folder} · ${tw.allowWrite ? '已自动赋予读写权限（9 工具）' : '只读权限（5 工具）'}`,
      },
    });
    await Promise.all([refreshStatus(), refreshActivity()]);
    notify(
      tw.allowWrite
        ? `任务「${tw.name}」已挂载 · 自动开启文件读写权限`
        : `任务「${tw.name}」已挂载 · 只读模式`,
      tw.allowWrite ? 'success' : 'warning'
    );
  }

  async function handleFolderSelected(folder: string, purpose: 'newTask' | 'changeRoot') {
    if (purpose === 'newTask') {
      const tw: TaskWorkspace = {
        id: `t_${Math.random().toString(36).slice(2, 10)}`,
        name: folderBasename(folder),
        folder,
        allowWrite: true,
        createdAt: new Date().toISOString(),
        lastActiveAt: new Date().toISOString(),
      };
      const next = [tw, ...tasks];
      await persistTasks(next);
      setActiveTaskId(tw.id);
      await apiFetch('/api/config', { method: 'POST', body: { root: tw.folder, allowWrite: true } });
      await apiFetch('/api/activity/note', {
        method: 'POST',
        body: { kind: 'system', title: `新建并挂载任务「${tw.name}」`, detail: `自动开启读写权限 · ${tw.folder}` },
      });
      await Promise.all([refreshStatus(), refreshActivity()]);
      notify(`已创建任务「${tw.name}」并自动赋予读写权限`, 'success');
    } else {
      await apiFetch('/api/config', { method: 'POST', body: { root: folder } });
      const st = await refreshStatus();
      await loadTasks(st?.root);
      notify('已更换共享目录', 'success');
    }
  }

  async function openFolderPicker(purpose: 'newTask' | 'changeRoot') {
    if (isDesktopShell()) {
      const picked = await requestNativeFolder();
      if (picked) await handleFolderSelected(picked, purpose);
    } else {
      setPickerState({ open: true, purpose });
    }
  }

  async function setWriteMode(allowWrite: boolean, updateActive = true) {
    await apiFetch('/api/config', { method: 'POST', body: { allowWrite } });
    if (updateActive && activeTaskId) {
      const next = tasks.map((t) => (t.id === activeTaskId ? { ...t, allowWrite } : t));
      await persistTasks(next);
    }
    await Promise.all([refreshStatus(), refreshActivity()]);
    notify(allowWrite ? '已开启文件读写权限（9 工具）' : '已切换为只读浏览（5 工具）', allowWrite ? 'success' : 'warning');
  }

  async function enterStandbyReadOnly() {
    setActiveTaskId('');
    await setWriteMode(false, false);
    await apiFetch('/api/activity/note', {
      method: 'POST',
      body: { kind: 'system', title: '已进入待机只读浏览模式', detail: '已收紧写权限（仅保留 5 个只读工具）' },
    });
    await refreshActivity();
  }

  useEffect(() => {
    (async () => {
      const st = await refreshStatus();
      try {
        const tr = await apiFetch<{ token: string }>('/api/token');
        setToken(tr.token);
      } catch {}
      await loadTasks(st?.root);
      await refreshActivity();
      await reloadLogs();
    })();

    // Live SSE stream
    const es = new EventSource('/api/events');
    es.addEventListener('status', (e) => {
      try {
        const st = JSON.parse((e as MessageEvent).data) as AppStatus;
        setStatus(st);
      } catch {}
    });
    es.addEventListener('log', (e) => {
      try {
        const d = JSON.parse((e as MessageEvent).data) as { source: string; line: string };
        if (d.source === 'tunnel') {
          setTunnelLogs((prev) => [...prev.slice(-240), d.line]);
        } else {
          setServerLogs((prev) => [...prev.slice(-240), d.line]);
        }
      } catch {}
    });
    es.addEventListener('mcp', () => {
      refreshActivity();
    });

    // Native WebView2 CF download progress events
    const onCf = (ev: Event) => {
      const ce = ev as CustomEvent<CfProgressDetail>;
      setCfProgress(ce.detail);
      if (ce.detail?.done) {
        refreshStatus();
        setTimeout(() => setCfProgress(null), 1200);
      }
    };
    window.addEventListener('lsm:cf-progress', onCf);

    const poll = setInterval(() => {
      refreshStatus();
      refreshActivity();
    }, 2500);

    return () => {
      es.close();
      clearInterval(poll);
      window.removeEventListener('lsm:cf-progress', onCf);
    };
  }, []);

  const activeTask = tasks.find((t) => t.id === activeTaskId) || null;
  const tun = status?.tunnel;
  const isOnline = tun?.status === 'connected' && Boolean(tun?.mcpUrl);

  async function restartTunnel() {
    notify('正在重启公网隧道…', 'info');
    try {
      await apiFetch('/api/tunnel/start', { method: 'POST', body: { provider: status?.tunnelProvider || 'auto' } });
      await refreshStatus();
      notify('隧道已更新', 'success');
    } catch (e) {
      notify(e instanceof Error ? e.message : String(e), 'error');
    }
  }

  async function toggleTunnel() {
    if (tun?.status === 'connected' || tun?.status === 'starting') {
      await apiFetch('/api/tunnel/stop', { method: 'POST', body: {} });
      await refreshStatus();
      notify('隧道已停止', 'info');
    } else {
      await restartTunnel();
    }
  }

  async function copyDedicatedUrl() {
    if (!activeTask) {
      notify('请先在左侧选择或新建任务', 'warning');
      return;
    }
    const base = tun?.publicUrl || `http://127.0.0.1:${status?.port ?? 3000}`;
    const url = `${base}/t/${encodeURIComponent(activeTask.id)}/mcp`;
    await copyToClipboard(url);
    notify(`已复制「${activeTask.name}」专属防窜 URL`, 'success');
  }

  async function copyTaskPrompt() {
    const name = activeTask?.name || '当前共享目录';
    const perm = status?.allowWrite ? '已开启读写权限（可创建/编辑/移动/删除文件）' : '当前为只读模式';
    const ep = status?.epoch?.id ? `，epoch=${status.epoch.id}` : '';
    const prompt = `我已通过本地 MCP 挂载任务「${name}」（${perm}${ep}）。请先调用 shared_info 和 list_files 确认当前目录内容，再开始处理我的任务。`;
    await copyToClipboard(prompt);
    notify('已复制任务指令，直接粘贴给 Gemini 即可', 'success');
  }

  return (
    <div className="relative h-screen w-screen overflow-hidden bg-[#07090e] text-white">
      <ToastStack items={toasts} onDismiss={(id) => setToasts((p) => p.filter((x) => x.id !== id))} />

      <AnimatePresence mode="wait">
        {stage === 'connect' ? (
          <motion.div
            key="stage-connect"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0, scale: 0.98 }}
            transition={{ duration: 0.28 }}
            className="h-full w-full"
          >
            <ConnectLaunchpad
              status={status}
              token={token}
              cfProgress={cfProgress}
              onEnterWorkspace={() => {
                baselineRef.current.autoEntered = true;
                setStage('harness');
              }}
              onPickFolder={() => openFolderPicker('changeRoot')}
              onToggleWrite={(n) => setWriteMode(n)}
              onRestartTunnel={restartTunnel}
              onStopOrStartTunnel={toggleTunnel}
              onNotify={notify}
            />
          </motion.div>
        ) : (
          <motion.div
            key="stage-harness"
            initial={{ opacity: 0, scale: 1.01 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.28 }}
            className="flex h-full w-full"
          >
            {/* Fixed Left Harness Sidebar */}
            <aside className="flex w-[256px] shrink-0 flex-col border-r border-white/[0.08] bg-[#0a0f17] p-3.5">
              {/* Brand */}
              <div className="mb-4 flex items-center gap-2.5 px-1">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-white/[0.1] bg-[#101827]">
                  <ThinkingOrb state={isOnline ? 'breathing' : 'connecting'} size={20} theme="dark" />
                </div>
                <div className="min-w-0">
                  <div className="font-display truncate text-sm font-bold text-white">Local Share Harness</div>
                  <div
                    className={cn(
                      'truncate text-[10.5px] font-medium',
                      isOnline ? 'text-emerald-400' : 'text-amber-300'
                    )}
                  >
                    {isOnline ? '隧道在线 · Gemini 就绪' : '隧道未连接'}
                  </div>
                </div>
              </div>

              {/* Primary Task Buttons */}
              <button
                onClick={() => openFolderPicker('newTask')}
                className="mb-2 inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-sky-500 px-3 py-2.5 text-xs font-bold text-white shadow-lg shadow-sky-500/20 transition hover:bg-sky-400"
              >
                <Plus className="h-4 w-4" /> 新建任务（选文件夹）
              </button>
              <button
                onClick={enterStandbyReadOnly}
                className="mb-3.5 inline-flex w-full items-center justify-center gap-1.5 rounded-xl border border-white/[0.1] bg-white/[0.03] px-3 py-2 text-[11.5px] text-slate-300 transition hover:bg-white/[0.07]"
              >
                <Lock className="h-3.5 w-3.5 text-amber-400" /> 待机只读浏览模式
              </button>

              {/* Task Workspace List */}
              <div className="mb-1.5 px-1 text-[10px] font-bold tracking-wider text-slate-500 uppercase">
                任务工作区（切换即自动授权）
              </div>
              <div className="mb-3 min-h-[110px] flex-1 space-y-1.5 overflow-y-auto pr-0.5">
                {tasks.map((tw) => {
                  const active = tw.id === activeTaskId;
                  return (
                    <div
                      key={tw.id}
                      onClick={() => {
                        switchToTask(tw);
                        setActiveView('workspace');
                      }}
                      className={cn(
                        'group cursor-pointer rounded-xl border p-2.5 transition',
                        active
                          ? 'border-sky-400/50 bg-sky-500/15'
                          : 'border-white/[0.06] bg-white/[0.02] hover:border-white/[0.14]'
                      )}
                    >
                      <div className="flex items-start justify-between gap-1">
                        <div className="flex min-w-0 items-center gap-1.5">
                          <span className="truncate text-xs font-semibold text-white">{tw.name}</span>
                          <span
                            className={cn(
                              'shrink-0 rounded px-1 py-0.5 text-[9px] font-bold',
                              tw.allowWrite ? 'bg-emerald-500/20 text-emerald-300' : 'bg-amber-500/20 text-amber-300'
                            )}
                          >
                            {tw.allowWrite ? '读写' : '只读'}
                          </span>
                        </div>
                        <button
                          onClick={async (e) => {
                            e.stopPropagation();
                            const next = tasks.filter((t) => t.id !== tw.id);
                            await persistTasks(next);
                            if (activeTaskId === tw.id) setActiveTaskId('');
                          }}
                          className="hidden rounded p-0.5 text-slate-500 hover:bg-white/[0.1] hover:text-white group-hover:inline-flex"
                          title="移除任务（不删除磁盘文件）"
                        >
                          <X className="h-3 w-3" />
                        </button>
                      </div>
                      <div className="font-mono-code mt-1 truncate text-[10px] text-slate-500">{tw.folder}</div>
                    </div>
                  );
                })}
              </div>

              {/* View Navigation with motion layoutId active pill */}
              <div className="space-y-0.5 border-t border-white/[0.08] pt-3">
                {NAV_ITEMS.map((item) => {
                  const Icon = item.icon;
                  const on = activeView === item.id;
                  return (
                    <button
                      key={item.id}
                      onClick={() => setActiveView(item.id)}
                      className={cn(
                        'relative flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-xs font-medium transition',
                        on ? 'text-white' : 'text-slate-400 hover:bg-white/[0.04] hover:text-slate-200'
                      )}
                    >
                      {on && (
                        <motion.span
                          layoutId="nav-active-pill"
                          transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                          className="absolute inset-0 -z-10 rounded-xl border border-white/[0.12] bg-white/[0.08]"
                        />
                      )}
                      <Icon className={cn('h-3.5 w-3.5', on ? 'text-sky-400' : 'text-slate-500')} />
                      <span>{item.label}</span>
                    </button>
                  );
                })}
              </div>

              <button
                onClick={() => setStage('connect')}
                className="mt-3 inline-flex w-full items-center justify-center gap-1.5 rounded-xl border border-amber-400/30 bg-amber-500/10 px-3 py-2 text-[11.5px] font-semibold text-amber-200 transition hover:bg-amber-500/20"
              >
                <KeyRound className="h-3.5 w-3.5" /> 查看连接地址与口令
              </button>
            </aside>

            {/* Main View Area */}
            <main className="min-w-0 flex-1 overflow-hidden bg-[#07090e]">
              <AnimatePresence mode="wait">
                <motion.div
                  key={activeView}
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -6 }}
                  transition={{ duration: 0.18 }}
                  className="h-full w-full"
                >
                  {activeView === 'workspace' && (
                    <WorkspaceView
                      status={status}
                      activeTask={activeTask}
                      activities={activities}
                      onSetWriteMode={(w) => setWriteMode(w)}
                      onCopyDedicatedUrl={copyDedicatedUrl}
                      onCopyTaskPrompt={copyTaskPrompt}
                      onRestartTunnel={restartTunnel}
                      onOpenRootFolder={() => apiFetch('/api/server/open-folder', { method: 'POST', body: { target: 'root' } })}
                      onNotify={notify}
                    />
                  )}
                  {activeView === 'files' && <FilesView status={status} onNotify={notify} />}
                  {activeView === 'oauth' && <OAuthView onNotify={notify} onChanged={refreshStatus} />}
                  {activeView === 'playground' && <PlaygroundView status={status} />}
                  {activeView === 'connect' && (
                    <ConnectDiagView status={status} tasks={tasks} onNotify={notify} onStatusChanged={refreshStatus} />
                  )}
                  {activeView === 'settings' && (
                    <SettingsLogsView
                      status={status}
                      cfProgress={cfProgress}
                      serverLogs={serverLogs}
                      tunnelLogs={tunnelLogs}
                      onReloadLogs={reloadLogs}
                      onStatusChanged={refreshStatus}
                      onTokenChanged={setToken}
                      onNotify={notify}
                    />
                  )}
                </motion.div>
              </AnimatePresence>
            </main>
          </motion.div>
        )}
      </AnimatePresence>

      <LocalFolderPickerModal
        open={pickerState.open}
        initialPath={status?.root}
        onClose={() => setPickerState((s) => ({ ...s, open: false }))}
        onSelect={async (path) => {
          const p = pickerState.purpose;
          setPickerState((s) => ({ ...s, open: false }));
          await handleFolderSelected(path, p);
        }}
      />
    </div>
  );
}
