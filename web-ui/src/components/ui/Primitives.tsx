import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { CheckCircle2, AlertTriangle, XCircle, Folder, ArrowUp, X, Loader2 } from 'lucide-react';
import { cn } from '@/lib/utils';
import { apiFetch } from '@/lib/api';

// ---- Subtle animated Aurora backdrop (inspired by React Bits Aurora) ----
export function AuroraBackdrop() {
  return (
    <div className="pointer-events-none fixed inset-0 overflow-hidden z-0">
      <div
        className="aurora-blob absolute -top-40 -left-32 h-[520px] w-[520px] rounded-full blur-[110px]"
        style={{ background: 'radial-gradient(circle, rgba(59,158,255,0.22), transparent 70%)' }}
      />
      <div
        className="aurora-blob-delayed absolute -top-32 right-0 h-[460px] w-[460px] rounded-full blur-[120px]"
        style={{ background: 'radial-gradient(circle, rgba(34,197,139,0.16), transparent 70%)' }}
      />
      <div
        className="aurora-blob absolute bottom-[-160px] left-1/3 h-[420px] w-[540px] rounded-full blur-[120px]"
        style={{ background: 'radial-gradient(circle, rgba(245,166,35,0.12), transparent 70%)' }}
      />
    </div>
  );
}

// ---- Cursor-reactive Spotlight Card (inspired by React Bits SpotlightCard) ----
export function SpotlightCard({
  children,
  className,
  spotColor = 'rgba(59, 158, 255, 0.14)',
}: {
  children: React.ReactNode;
  className?: string;
  spotColor?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ x: -300, y: -300, active: false });

  return (
    <div
      ref={ref}
      onMouseMove={(e) => {
        const rect = ref.current?.getBoundingClientRect();
        if (!rect) return;
        setPos({ x: e.clientX - rect.left, y: e.clientY - rect.top, active: true });
      }}
      onMouseLeave={() => setPos((p) => ({ ...p, active: false }))}
      className={cn(
        'relative overflow-hidden rounded-2xl border border-white/[0.09] bg-[#0e141e]/90 backdrop-blur-md transition-colors duration-200',
        className
      )}
    >
      <div
        className="pointer-events-none absolute -inset-px transition-opacity duration-300"
        style={{
          opacity: pos.active ? 1 : 0,
          background: `radial-gradient(320px circle at ${pos.x}px ${pos.y}px, ${spotColor}, transparent 70%)`,
        }}
      />
      <div className="relative z-10 h-full">{children}</div>
    </div>
  );
}

// ---- Toast notifications ----
export interface ToastMessage {
  id: string;
  text: string;
  tone: 'success' | 'warning' | 'error' | 'info';
}

export function ToastStack({ items, onDismiss }: { items: ToastMessage[]; onDismiss: (id: string) => void }) {
  return (
    <div className="pointer-events-none fixed top-4 left-1/2 z-[100] flex -translate-x-1/2 flex-col items-center gap-2">
      <AnimatePresence>
        {items.map((t) => {
          const Icon =
            t.tone === 'success' ? CheckCircle2 : t.tone === 'warning' ? AlertTriangle : t.tone === 'error' ? XCircle : CheckCircle2;
          const border =
            t.tone === 'success'
              ? 'border-emerald-400/50 text-emerald-100 bg-[#0b231c]/95'
              : t.tone === 'warning'
                ? 'border-amber-400/50 text-amber-100 bg-[#251b09]/95'
                : t.tone === 'error'
                  ? 'border-rose-400/50 text-rose-100 bg-[#2a1115]/95'
                  : 'border-sky-400/50 text-sky-100 bg-[#0e2038]/95';
          return (
            <motion.div
              key={t.id}
              initial={{ opacity: 0, y: -14, scale: 0.94 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -10, scale: 0.95 }}
              transition={{ duration: 0.22, ease: 'easeOut' }}
              onClick={() => onDismiss(t.id)}
              className={cn(
                'pointer-events-auto flex cursor-pointer items-center gap-2.5 rounded-xl border px-4 py-2.5 text-sm font-medium shadow-2xl backdrop-blur-xl',
                border
              )}
            >
              <Icon className="h-4 w-4 shrink-0" />
              <span>{t.text}</span>
            </motion.div>
          );
        })}
      </AnimatePresence>
    </div>
  );
}

// ---- Reusable Glass Confirm / Input Modal ----
export function ConfirmModal({
  open,
  title,
  message,
  confirmText = '确认',
  cancelText = '取消',
  danger = false,
  checkboxLabel,
  inputLabel,
  inputPlaceholder,
  initialInput = '',
  onCancel,
  onConfirm,
}: {
  open: boolean;
  title: string;
  message: string;
  confirmText?: string;
  cancelText?: string;
  danger?: boolean;
  checkboxLabel?: string;
  inputLabel?: string;
  inputPlaceholder?: string;
  initialInput?: string;
  onCancel: () => void;
  onConfirm: (opts: { checked: boolean; inputValue: string }) => void;
}) {
  const [checked, setChecked] = useState(true);
  const [val, setVal] = useState(initialInput);

  useEffect(() => {
    if (open) {
      setChecked(true);
      setVal(initialInput);
    }
  }, [open, initialInput]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCancel();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onCancel]);

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="fixed inset-0 z-[90] flex items-center justify-center bg-black/65 p-4 backdrop-blur-sm"
          onClick={onCancel}
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.94, y: 12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.95, y: 8 }}
            transition={{ duration: 0.18 }}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-2xl border border-white/[0.14] bg-[#101722] p-6 shadow-2xl"
          >
            <h3 className="text-base font-bold text-white">{title}</h3>
            <p className="mt-2 text-sm leading-relaxed text-slate-300">{message}</p>

            {inputLabel && (
              <div className="mt-4">
                <label className="mb-1.5 block text-xs font-medium text-slate-400">{inputLabel}</label>
                <input
                  autoFocus
                  value={val}
                  onChange={(e) => setVal(e.target.value)}
                  placeholder={inputPlaceholder}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') onConfirm({ checked, inputValue: val });
                  }}
                  className="font-mono-code w-full rounded-lg border border-white/[0.14] bg-[#080c12] px-3 py-2 text-sm text-white outline-none focus:border-sky-400"
                />
              </div>
            )}

            {checkboxLabel && (
              <label className="mt-4 flex cursor-pointer items-center gap-2.5 text-sm text-slate-300 select-none">
                <input
                  type="checkbox"
                  checked={checked}
                  onChange={(e) => setChecked(e.target.checked)}
                  className="h-4 w-4 accent-amber-400"
                />
                <span>{checkboxLabel}</span>
              </label>
            )}

            <div className="mt-6 flex justify-end gap-2.5">
              <button
                onClick={onCancel}
                className="rounded-lg border border-white/[0.12] bg-white/[0.04] px-4 py-2 text-sm text-slate-200 transition hover:bg-white/[0.08]"
              >
                {cancelText}
              </button>
              <button
                onClick={() => onConfirm({ checked, inputValue: val })}
                className={cn(
                  'rounded-lg px-4 py-2 text-sm font-semibold transition',
                  danger
                    ? 'bg-rose-500 text-white hover:bg-rose-400'
                    : 'bg-sky-500 text-white hover:bg-sky-400'
                )}
              >
                {confirmText}
              </button>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

// ---- Fallback In-Page Local Folder Picker (used in browser when WebView2 native picker is unavailable) ----
export function LocalFolderPickerModal({
  open,
  initialPath,
  onClose,
  onSelect,
}: {
  open: boolean;
  initialPath?: string;
  onClose: () => void;
  onSelect: (path: string) => void;
}) {
  const [loading, setLoading] = useState(false);
  const [current, setCurrent] = useState('');
  const [parent, setParent] = useState<string | null>(null);
  const [drives, setDrives] = useState<string[]>([]);
  const [shortcuts, setShortcuts] = useState<Array<{ label: string; path: string }>>([]);
  const [dirs, setDirs] = useState<Array<{ name: string; path: string }>>([]);
  const [err, setErr] = useState('');

  async function loadDir(target?: string) {
    setLoading(true);
    setErr('');
    try {
      const q = target ? `?path=${encodeURIComponent(target)}` : '';
      const res = await apiFetch<{
        current: string;
        parent: string | null;
        drives: string[];
        shortcuts: Array<{ label: string; path: string }>;
        dirs: Array<{ name: string; path: string }>;
      }>(`/api/fs/local-dirs${q}`);
      setCurrent(res.current);
      setParent(res.parent);
      setDrives(res.drives || []);
      setShortcuts(res.shortcuts || []);
      setDirs(res.dirs || []);
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (open) loadDir(initialPath);
  }, [open, initialPath]);

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="fixed inset-0 z-[95] flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
          onClick={onClose}
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.95, y: 12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.95 }}
            onClick={(e) => e.stopPropagation()}
            className="flex h-[520px] w-full max-w-2xl flex-col rounded-2xl border border-white/[0.14] bg-[#0f1622] p-5 shadow-2xl"
          >
            <div className="mb-3 flex items-center justify-between">
              <h3 className="text-base font-bold text-white">选择本地文件夹</h3>
              <button onClick={onClose} className="rounded-lg p-1 text-slate-400 hover:bg-white/[0.06] hover:text-white">
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mb-3 flex flex-wrap gap-1.5">
              {shortcuts.map((s) => (
                <button
                  key={s.path}
                  onClick={() => loadDir(s.path)}
                  className="rounded-md border border-white/[0.1] bg-white/[0.04] px-2.5 py-1 text-xs text-slate-200 hover:border-sky-400/50 hover:text-sky-200"
                >
                  {s.label}
                </button>
              ))}
              {drives.map((d) => (
                <button
                  key={d}
                  onClick={() => loadDir(d)}
                  className="font-mono-code rounded-md border border-white/[0.1] bg-white/[0.03] px-2 py-1 text-xs text-slate-300 hover:border-sky-400/50"
                >
                  {d}
                </button>
              ))}
            </div>

            <div className="mb-2 flex items-center gap-2">
              <button
                disabled={!parent || loading}
                onClick={() => parent && loadDir(parent)}
                className="flex items-center gap-1 rounded-lg border border-white/[0.1] bg-white/[0.04] px-2.5 py-1.5 text-xs text-slate-200 disabled:opacity-40"
              >
                <ArrowUp className="h-3.5 w-3.5" /> 上级
              </button>
              <div className="font-mono-code flex-1 truncate rounded-lg border border-white/[0.1] bg-[#080c12] px-3 py-1.5 text-xs text-sky-200">
                {current || '…'}
              </div>
            </div>

            {err && <div className="mb-2 rounded-lg bg-rose-500/15 px-3 py-2 text-xs text-rose-300">{err}</div>}

            <div className="flex-1 overflow-y-auto rounded-xl border border-white/[0.08] bg-[#080c12] p-2">
              {loading ? (
                <div className="flex h-full items-center justify-center text-slate-400">
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" /> 读取目录中…
                </div>
              ) : dirs.length === 0 ? (
                <div className="p-6 text-center text-xs text-slate-500">没有子文件夹</div>
              ) : (
                <div className="grid grid-cols-2 gap-1.5">
                  {dirs.map((d) => (
                    <button
                      key={d.path}
                      onClick={() => loadDir(d.path)}
                      className="flex items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs text-slate-200 transition hover:bg-sky-500/15 hover:text-white"
                    >
                      <Folder className="h-3.5 w-3.5 shrink-0 text-sky-400" />
                      <span className="truncate">{d.name}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div className="mt-4 flex justify-end gap-2">
              <button onClick={onClose} className="rounded-lg border border-white/[0.12] px-4 py-2 text-xs text-slate-300 hover:bg-white/[0.06]">
                取消
              </button>
              <button
                disabled={!current}
                onClick={() => onSelect(current)}
                className="rounded-lg bg-sky-500 px-4 py-2 text-xs font-semibold text-white hover:bg-sky-400 disabled:opacity-40"
              >
                选择当前目录
              </button>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
