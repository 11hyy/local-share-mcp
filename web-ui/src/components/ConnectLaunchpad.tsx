import { useState } from 'react';
import { motion } from 'motion/react';
import { BorderBeam } from 'border-beam';
import { ThinkingOrb } from 'thinking-orbs';
import {
  Copy,
  Check,
  Eye,
  EyeOff,
  FolderOpen,
  ArrowRight,
  RotateCw,
  Square,
  Play,
  Sparkles,
  ShieldCheck,
} from 'lucide-react';
import { TextScramble } from '@/components/motion-primitives/text-scramble';
import { Magnetic } from '@/components/motion-primitives/magnetic';
import { AuroraBackdrop } from '@/components/ui/Primitives';
import type { AppStatus, CfProgressDetail } from '@/types';
import { copyToClipboard } from '@/lib/api';

interface Props {
  status: AppStatus | null;
  token: string;
  cfProgress: CfProgressDetail | null;
  onEnterWorkspace: () => void;
  onPickFolder: () => void;
  onToggleWrite: (next: boolean) => void;
  onRestartTunnel: () => void;
  onStopOrStartTunnel: () => void;
  onNotify: (text: string, tone?: 'success' | 'warning' | 'error' | 'info') => void;
}

export function ConnectLaunchpad({
  status,
  token,
  cfProgress,
  onEnterWorkspace,
  onPickFolder,
  onToggleWrite,
  onRestartTunnel,
  onStopOrStartTunnel,
  onNotify,
}: Props) {
  const [showToken, setShowToken] = useState(false);
  const [copiedUrl, setCopiedUrl] = useState(false);
  const [copiedTok, setCopiedTok] = useState(false);

  const tun = status?.tunnel;
  const isConnected = tun?.status === 'connected' && Boolean(tun?.mcpUrl);
  const isFallback = tun?.provider === 'localhost.run';
  const isDownloadingCf = Boolean(cfProgress && !cfProgress.done && !cfProgress.error);
  const isStarting = tun?.status === 'starting' || isDownloadingCf || !status;

  const orbState: 'working' | 'searching' | 'connecting' | 'breathing' = isConnected
    ? 'breathing'
    : isDownloadingCf
      ? 'searching'
      : tun?.status === 'error'
        ? 'working'
        : isStarting
          ? 'connecting'
          : 'breathing';

  const statusHeadline = isDownloadingCf
    ? '正在自动配置 Cloudflare 环境'
    : isConnected
      ? isFallback
        ? '已就绪 · 备用通道 localhost.run'
        : '已就绪 · 可以连接到 Gemini'
      : tun?.status === 'starting'
        ? '正在建立公网 HTTPS 隧道'
        : tun?.status === 'error'
          ? '隧道连接异常'
          : '服务待机中';

  const statusSub = isDownloadingCf
    ? '首次运行自动下载一次官方 cloudflared，支持系统代理'
    : isConnected
      ? isFallback
        ? '建议检查 Cloudflare 环境以获得更快连接'
        : 'Cloudflare HTTP/2 隧道运行正常 · Gemini 连入后将自动进入工作台'
      : tun?.error || '连接地址生成后复制粘贴到 Gemini 桌面版即可';

  const urlValue = isConnected ? tun!.mcpUrl! : isStarting ? '正在生成公网 HTTPS 地址…' : '尚未启动（点击右上角「启动」或「重启隧道」）';
  const maskedToken = token
    ? token.length > 12
      ? `${token.slice(0, 6)}  ••••••••••  ${token.slice(-6)}`
      : '••••••••••••'
    : '加载中…';

  async function handleCopyUrl() {
    if (!isConnected || !tun?.mcpUrl) {
      onNotify('公网地址尚未就绪，请稍等几秒', 'warning');
      return;
    }
    if (await copyToClipboard(tun.mcpUrl)) {
      setCopiedUrl(true);
      onNotify('已复制 Gemini 连接地址', 'success');
      setTimeout(() => setCopiedUrl(false), 2000);
    }
  }

  async function handleCopyToken() {
    if (!token) return;
    if (await copyToClipboard(token)) {
      setCopiedTok(true);
      onNotify('已复制授权口令', 'success');
      setTimeout(() => setCopiedTok(false), 2000);
    }
  }

  return (
    <div className="bg-aurora-grid relative flex h-full w-full items-center justify-center overflow-y-auto px-6 py-8">
      <AuroraBackdrop />

      <motion.div
        initial={{ opacity: 0, y: 18 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.45, ease: [0.16, 1, 0.3, 1] }}
        className="relative z-10 flex w-full max-w-[820px] flex-col gap-5"
      >
        {/* Top Hero Header with Libraries.dev ThinkingOrb + Motion Primitives TextScramble */}
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            <div className="relative flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl border border-white/[0.12] bg-[#0e1522]/90 shadow-lg">
              <ThinkingOrb state={orbState} size={32} theme="dark" />
            </div>
            <div>
              <div className="flex items-center gap-2.5">
                <TextScramble
                  as="h1"
                  key={statusHeadline}
                  duration={0.55}
                  className="font-display text-2xl font-bold tracking-tight text-white"
                >
                  {statusHeadline}
                </TextScramble>
                <span className="inline-flex items-center gap-1 rounded-full border border-sky-400/40 bg-sky-500/15 px-2.5 py-0.5 text-[10px] font-bold tracking-wider text-sky-300">
                  <Sparkles className="h-3 w-3" /> GEMINI MCP
                </span>
              </div>
              <p className="mt-1 text-sm text-slate-400">{statusSub}</p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={onRestartTunnel}
              className="inline-flex items-center gap-1.5 rounded-xl border border-white/[0.12] bg-white/[0.05] px-3.5 py-2 text-xs font-medium text-slate-200 transition hover:bg-white/[0.1]"
            >
              <RotateCw className="h-3.5 w-3.5" /> 重启隧道
            </button>
            <button
              onClick={onStopOrStartTunnel}
              className="inline-flex items-center gap-1.5 rounded-xl border border-white/[0.12] bg-white/[0.05] px-3.5 py-2 text-xs font-medium text-slate-200 transition hover:bg-white/[0.1]"
            >
              {isConnected || tun?.status === 'starting' ? (
                <>
                  <Square className="h-3 w-3 fill-current" /> 停止
                </>
              ) : (
                <>
                  <Play className="h-3 w-3 fill-current" /> 启动
                </>
              )}
            </button>
          </div>
        </div>

        {/* Live Cloudflare Auto-Download Progress Bar */}
        {isDownloadingCf && cfProgress && (
          <motion.div
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            className="overflow-hidden rounded-2xl border border-sky-400/35 bg-[#0c1d33]/90 p-4 backdrop-blur-md"
          >
            <div className="mb-2 flex items-center justify-between text-xs font-medium text-sky-100">
              <span>{cfProgress.message || '正在自动下载 Cloudflare 组件…'}</span>
              <span className="font-mono-code tabular-nums">
                {cfProgress.percent}%
                {cfProgress.totalBytes > 0
                  ? ` · ${(cfProgress.downloadedBytes / 1048576).toFixed(1)} / ${(cfProgress.totalBytes / 1048576).toFixed(1)} MB`
                  : ''}
                {cfProgress.bytesPerSecond > 52428
                  ? ` · ${(cfProgress.bytesPerSecond / 1048576).toFixed(1)} MB/s`
                  : ''}
              </span>
            </div>
            <div className="h-2.5 w-full overflow-hidden rounded-full bg-white/[0.08]">
              <motion.div
                className="shimmer-bar h-full rounded-full"
                animate={{ width: `${Math.max(4, cfProgress.percent)}%` }}
                transition={{ duration: 0.25 }}
              />
            </div>
          </motion.div>
        )}

        {/* STEP 1 — Bright BorderBeam MCP URL Card (Libraries.dev) */}
        <BorderBeam
          size={isConnected ? 'md' : 'sm'}
          strength={isConnected ? 0.9 : 0.55}
          colorVariant="ocean"
          className="rounded-2xl"
        >
          <div className="rounded-2xl border border-sky-400/30 bg-gradient-to-br from-[#0e2038]/95 via-[#0c192b]/95 to-[#0a1423]/95 p-6 shadow-2xl">
            <div className="mb-3 flex items-center gap-2.5">
              <span className="rounded-md bg-sky-500 px-2.5 py-0.5 text-xs font-bold text-white shadow">
                第 1 步
              </span>
              <span className="text-sm font-semibold text-sky-100">
                连接地址（粘贴到 Gemini 自定义 MCP 的 URL）
              </span>
            </div>
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
              <input
                readOnly
                value={urlValue}
                onFocus={(e) => e.currentTarget.select()}
                className="font-mono-code flex-1 rounded-xl border border-sky-400/30 bg-[#070d16] px-4 py-3.5 text-sm font-bold text-white outline-none focus:border-sky-300"
              />
              <Magnetic intensity={0.22}>
                <button
                  onClick={handleCopyUrl}
                  className={`inline-flex h-[50px] w-full shrink-0 items-center justify-center gap-2 rounded-xl px-6 text-sm font-bold shadow-lg transition-all sm:w-[146px] ${
                    copiedUrl
                      ? 'bg-emerald-500 text-white shadow-emerald-500/25'
                      : 'bg-sky-500 text-white shadow-sky-500/30 hover:bg-sky-400'
                  }`}
                >
                  {copiedUrl ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
                  {copiedUrl ? '已复制' : '复制地址'}
                </button>
              </Magnetic>
            </div>
            <p className="mt-2.5 text-xs text-sky-200/75">
              打开 Gemini 桌面版 → 自定义 MCP 连接器 → 粘贴上方 URL → 点击下一步
            </p>
          </div>
        </BorderBeam>

        {/* STEP 2 — Bright BorderBeam Passcode Card (Libraries.dev) */}
        <BorderBeam size="sm" strength={0.75} colorVariant="gold" theme="dark" className="rounded-2xl">
          <div className="rounded-2xl border border-amber-400/30 bg-gradient-to-br from-[#261d0b]/95 via-[#1d1709]/95 to-[#161209]/95 p-6 shadow-2xl">
            <div className="mb-3 flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <span className="rounded-md bg-amber-500 px-2.5 py-0.5 text-xs font-bold text-slate-950 shadow">
                  第 2 步
                </span>
                <span className="text-sm font-semibold text-amber-100">
                  授权口令（粘贴到 Gemini 弹出的授权页）
                </span>
              </div>
              <button
                onClick={() => setShowToken((v) => !v)}
                className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-semibold text-amber-300 transition hover:bg-amber-400/10"
              >
                {showToken ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                {showToken ? '隐藏' : '显示明文'}
              </button>
            </div>
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
              <input
                readOnly
                value={showToken ? token : maskedToken}
                onFocus={(e) => e.currentTarget.select()}
                className="font-mono-code flex-1 rounded-xl border border-amber-400/30 bg-[#0d0a04] px-4 py-3.5 text-sm font-bold tracking-wide text-amber-100 outline-none focus:border-amber-300"
              />
              <Magnetic intensity={0.22}>
                <button
                  onClick={handleCopyToken}
                  className={`inline-flex h-[50px] w-full shrink-0 items-center justify-center gap-2 rounded-xl px-6 text-sm font-bold shadow-lg transition-all sm:w-[146px] ${
                    copiedTok
                      ? 'bg-emerald-500 text-white shadow-emerald-500/25'
                      : 'bg-amber-500 text-slate-950 shadow-amber-500/25 hover:bg-amber-400'
                  }`}
                >
                  {copiedTok ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
                  {copiedTok ? '已复制' : '复制口令'}
                </button>
              </Magnetic>
            </div>
            <p className="mt-2.5 flex items-center gap-1.5 text-xs text-amber-200/75">
              <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
              注意：填入的是上方口令（不是你的 Google 账号密码），直接点「复制口令」即可。
            </p>
          </div>
        </BorderBeam>

        {/* Bottom Compact Controls Bar */}
        <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-white/[0.1] bg-[#0e141e]/90 px-5 py-3.5 backdrop-blur-md">
          <div className="flex min-w-0 flex-1 items-center gap-2.5">
            <FolderOpen className="h-4 w-4 shrink-0 text-sky-400" />
            <div className="min-w-0 flex-1">
              <div className="text-[11px] text-slate-400">当前共享目录</div>
              <div className="font-mono-code truncate text-xs font-medium text-slate-100">
                {status?.root || '加载中…'}
              </div>
            </div>
            <button
              onClick={onPickFolder}
              className="shrink-0 rounded-lg border border-white/[0.12] bg-white/[0.05] px-3 py-1.5 text-xs text-slate-200 transition hover:bg-white/[0.1]"
            >
              更换
            </button>
          </div>

          <div className="flex items-center gap-4">
            <button
              onClick={() => onToggleWrite(!(status?.allowWrite ?? false))}
              className="flex items-center gap-2.5"
            >
              <span className={`text-xs font-semibold ${status?.allowWrite ? 'text-emerald-400' : 'text-amber-300'}`}>
                {status?.allowWrite ? '允许读写' : '仅只读'}
              </span>
              <span
                className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors ${
                  status?.allowWrite ? 'bg-emerald-500' : 'bg-slate-600'
                }`}
              >
                <span
                  className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform ${
                    status?.allowWrite ? 'translate-x-6' : 'translate-x-1'
                  }`}
                />
              </span>
            </button>

            <button
              onClick={onEnterWorkspace}
              className="inline-flex items-center gap-2 rounded-xl border border-sky-400/40 bg-sky-500/15 px-4 py-2 text-xs font-bold text-sky-200 transition hover:bg-sky-500/25 hover:text-white"
            >
              进入 Harness 工作台 <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </motion.div>
    </div>
  );
}
