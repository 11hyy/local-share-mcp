import { useEffect, useState } from 'react';
import {
  Folder,
  FileText,
  ArrowUp,
  RefreshCw,
  Search,
  FilePlus,
  FolderPlus,
  Save,
  Trash2,
  Pencil,
} from 'lucide-react';
import { ConfirmModal } from '@/components/ui/Primitives';
import { apiFetch } from '@/lib/api';
import { cn, formatBytes } from '@/lib/utils';
import type { AppStatus, FileEntry } from '@/types';

interface Props {
  status: AppStatus | null;
  onNotify: (t: string, tone?: 'success' | 'warning' | 'error' | 'info') => void;
}

export function FilesView({ status, onNotify }: Props) {
  const [curPath, setCurPath] = useState('.');
  const [parent, setParent] = useState<string | null>(null);
  const [entries, setEntries] = useState<FileEntry[]>([]);
  const [search, setSearch] = useState('');
  const [selectedPath, setSelectedPath] = useState('');
  const [editorText, setEditorText] = useState('');
  const [originalText, setOriginalText] = useState('');
  const [fileMeta, setFileMeta] = useState<{ size: number; truncated: boolean; isBinary: boolean } | null>(null);

  const [modal, setModal] = useState<{
    open: boolean;
    mode: 'newFile' | 'newDir' | 'rename' | 'delete';
    target?: FileEntry;
  }>({ open: false, mode: 'newFile' });

  const isDirty = Boolean(selectedPath) && !fileMeta?.isBinary && editorText !== originalText;

  async function loadDir(p = curPath) {
    try {
      const res = await apiFetch<{ path: string; parent: string | null; entries: FileEntry[] }>(
        `/api/files?path=${encodeURIComponent(p)}&limit=300`
      );
      setCurPath(res.path);
      setParent(res.parent);
      setEntries(res.entries || []);
    } catch (e) {
      onNotify(e instanceof Error ? e.message : String(e), 'error');
    }
  }

  async function runSearch() {
    const q = search.trim();
    if (!q) return loadDir(curPath);
    try {
      const res = await apiFetch<{ matches: Array<{ path: string; type: 'dir' | 'file' | 'other'; size: number | null; mtime: string | null }> }>(
        `/api/files/search?query=${encodeURIComponent(q)}&path=.&maxDepth=5&limit=100`
      );
      setEntries(
        (res.matches || []).map((m) => ({
          name: m.path.split('/').pop() || m.path,
          relPath: m.path,
          type: m.type,
          size: m.size,
          mtime: m.mtime,
        }))
      );
    } catch (e) {
      onNotify(e instanceof Error ? e.message : String(e), 'error');
    }
  }

  async function openFile(rel: string) {
    try {
      const r = await apiFetch<{ path: string; size: number; truncated: boolean; isBinary: boolean; content: string }>(
        `/api/files/read?path=${encodeURIComponent(rel)}&maxBytes=200000`
      );
      setSelectedPath(r.path);
      setFileMeta({ size: r.size, truncated: r.truncated, isBinary: r.isBinary });
      const normalized = (r.content || '').replace(/\r\n/g, '\n');
      setOriginalText(normalized);
      setEditorText(normalized);
    } catch (e) {
      onNotify(e instanceof Error ? e.message : String(e), 'error');
    }
  }

  async function saveFile(append = false) {
    if (!selectedPath) return;
    try {
      await apiFetch('/api/files/write', {
        method: 'POST',
        body: { path: selectedPath, content: editorText, append },
      });
      onNotify(append ? '已追加保存' : '已保存文件', 'success');
      if (append) {
        await openFile(selectedPath);
      } else {
        setOriginalText(editorText);
      }
      loadDir(curPath);
    } catch (e) {
      onNotify(e instanceof Error ? e.message : String(e), 'error');
    }
  }

  useEffect(() => {
    setCurPath('.');
    setSelectedPath('');
    setFileMeta(null);
    loadDir('.');
  }, [status?.root]);

  return (
    <div className="flex h-full flex-col p-5">
      {/* Toolbar */}
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <button
            disabled={parent === null}
            onClick={() => parent !== null && loadDir(parent)}
            className="rounded-lg border border-white/[0.1] bg-white/[0.04] p-2 text-slate-300 hover:bg-white/[0.08] disabled:opacity-35"
          >
            <ArrowUp className="h-3.5 w-3.5" />
          </button>
          <button
            onClick={() => {
              setSearch('');
              loadDir(curPath);
            }}
            className="rounded-lg border border-white/[0.1] bg-white/[0.04] p-2 text-slate-300 hover:bg-white/[0.08]"
          >
            <RefreshCw className="h-3.5 w-3.5" />
          </button>
          <div className="font-mono-code max-w-[300px] truncate rounded-lg border border-white/[0.1] bg-[#080c12] px-3 py-1.5 text-xs text-sky-200">
            {curPath === '.' ? '/' : `/${curPath}`}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative flex items-center">
            <Search className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-slate-500" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && runSearch()}
              placeholder="搜索文件名…"
              className="w-44 rounded-lg border border-white/[0.1] bg-[#080c12] py-1.5 pr-3 pl-8 text-xs text-white outline-none focus:border-sky-400"
            />
          </div>
          <button
            onClick={() => setModal({ open: true, mode: 'newFile' })}
            className="inline-flex items-center gap-1 rounded-lg border border-white/[0.1] bg-white/[0.04] px-2.5 py-1.5 text-xs text-slate-200 hover:bg-white/[0.08]"
          >
            <FilePlus className="h-3.5 w-3.5 text-sky-400" /> 新建文件
          </button>
          <button
            onClick={() => setModal({ open: true, mode: 'newDir' })}
            className="inline-flex items-center gap-1 rounded-lg border border-white/[0.1] bg-white/[0.04] px-2.5 py-1.5 text-xs text-slate-200 hover:bg-white/[0.08]"
          >
            <FolderPlus className="h-3.5 w-3.5 text-emerald-400" /> 新建目录
          </button>
        </div>
      </div>

      {/* Split Master-Detail */}
      <div className="grid min-h-0 flex-1 grid-cols-1 gap-4 lg:grid-cols-[320px_1fr]">
        <div className="overflow-y-auto rounded-2xl border border-white/[0.09] bg-[#0c121b] p-2">
          {entries.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-500">目录为空或无匹配项</div>
          ) : (
            entries.map((e) => (
              <div
                key={e.relPath}
                className={cn(
                  'group flex items-center justify-between gap-1 rounded-lg px-2.5 py-2 text-xs transition',
                  selectedPath === e.relPath ? 'bg-sky-500/20 text-white' : 'text-slate-300 hover:bg-white/[0.05]'
                )}
              >
                <button
                  onClick={() => (e.type === 'dir' ? loadDir(e.relPath) : openFile(e.relPath))}
                  className="flex min-w-0 flex-1 items-center gap-2 text-left"
                >
                  {e.type === 'dir' ? (
                    <Folder className="h-4 w-4 shrink-0 text-sky-400" />
                  ) : (
                    <FileText className="h-4 w-4 shrink-0 text-slate-500" />
                  )}
                  <span className="truncate">{e.name}</span>
                </button>
                <div className="flex shrink-0 items-center gap-1">
                  {e.type !== 'dir' && (
                    <span className="font-mono-code text-[10px] text-slate-500 group-hover:hidden">
                      {formatBytes(e.size)}
                    </span>
                  )}
                  <button
                    onClick={() => setModal({ open: true, mode: 'rename', target: e })}
                    className="hidden rounded p-1 text-slate-400 hover:bg-white/[0.08] hover:text-white group-hover:inline-flex"
                    title="重命名 / 移动"
                  >
                    <Pencil className="h-3 w-3" />
                  </button>
                  <button
                    onClick={() => setModal({ open: true, mode: 'delete', target: e })}
                    className="hidden rounded p-1 text-slate-400 hover:bg-rose-500/20 hover:text-rose-300 group-hover:inline-flex"
                    title="删除"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                </div>
              </div>
            ))
          )}
        </div>

        {/* Editor */}
        <div className="flex min-h-0 flex-col rounded-2xl border border-white/[0.09] bg-[#0c121b]">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.08] px-4 py-3">
            <div className="flex min-w-0 items-center gap-2">
              <span className="font-mono-code truncate text-xs font-semibold text-white">
                {selectedPath || '未选择文件'}
              </span>
              {fileMeta && <span className="text-[11px] text-slate-500">{formatBytes(fileMeta.size)}</span>}
              {isDirty && (
                <span className="rounded border border-amber-400/40 bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-bold text-amber-300">
                  未保存
                </span>
              )}
            </div>
            <div className="flex items-center gap-2">
              <button
                disabled={!isDirty}
                onClick={() => setEditorText(originalText)}
                className="rounded-lg border border-white/[0.1] px-2.5 py-1 text-xs text-slate-300 hover:bg-white/[0.06] disabled:opacity-35"
              >
                放弃
              </button>
              <button
                disabled={!selectedPath || Boolean(fileMeta?.isBinary)}
                onClick={() => saveFile(true)}
                className="rounded-lg border border-white/[0.1] px-2.5 py-1 text-xs text-slate-200 hover:bg-white/[0.06] disabled:opacity-35"
              >
                追加保存
              </button>
              <button
                disabled={!selectedPath || Boolean(fileMeta?.isBinary)}
                onClick={() => saveFile(false)}
                className="inline-flex items-center gap-1 rounded-lg bg-sky-500 px-3 py-1 text-xs font-semibold text-white hover:bg-sky-400 disabled:opacity-35"
              >
                <Save className="h-3.5 w-3.5" /> 保存
              </button>
            </div>
          </div>

          {fileMeta?.truncated && (
            <div className="border-b border-amber-500/30 bg-amber-500/10 px-4 py-2 text-[11px] text-amber-200">
              文件超过 200 KB 预览上限，直接保存会覆盖完整文件，请谨慎操作或改用「追加保存」。
            </div>
          )}

          <textarea
            value={fileMeta?.isBinary ? '' : editorText}
            onChange={(e) => setEditorText(e.target.value)}
            disabled={!selectedPath || Boolean(fileMeta?.isBinary)}
            placeholder={fileMeta?.isBinary ? '二进制文件，不支持文本编辑。' : '点击左侧文件即可预览与在线编辑…'}
            className="font-mono-code min-h-0 flex-1 resize-none bg-transparent p-4 text-xs leading-relaxed text-slate-100 outline-none placeholder:text-slate-600"
          />
        </div>
      </div>

      <ConfirmModal
        open={modal.open}
        title={
          modal.mode === 'newFile'
            ? '新建文本文件'
            : modal.mode === 'newDir'
              ? '新建文件夹'
              : modal.mode === 'rename'
                ? '重命名 / 移动'
                : `删除「${modal.target?.name}」？`
        }
        message={
          modal.mode === 'delete'
            ? '此操作会从本机共享目录中真实删除目标，无法撤销。'
            : '请输入相对当前目录或根目录的路径：'
        }
        danger={modal.mode === 'delete'}
        confirmText={modal.mode === 'delete' ? '确认删除' : '确定'}
        inputLabel={modal.mode === 'delete' ? undefined : '路径'}
        initialInput={
          modal.mode === 'rename'
            ? modal.target?.relPath || ''
            : curPath === '.'
              ? ''
              : `${curPath}/`
        }
        checkboxLabel={modal.mode === 'delete' && modal.target?.type === 'dir' ? '递归删除非空目录' : undefined}
        onCancel={() => setModal({ open: false, mode: 'newFile' })}
        onConfirm={async ({ checked, inputValue }) => {
          const mode = modal.mode;
          const target = modal.target;
          setModal({ open: false, mode: 'newFile' });
          try {
            if (mode === 'newFile' && inputValue.trim()) {
              await apiFetch('/api/files/write', { method: 'POST', body: { path: inputValue.trim(), content: '' } });
              await loadDir(curPath);
              await openFile(inputValue.trim());
            } else if (mode === 'newDir' && inputValue.trim()) {
              await apiFetch('/api/files/mkdir', { method: 'POST', body: { path: inputValue.trim() } });
              await loadDir(curPath);
            } else if (mode === 'rename' && target && inputValue.trim()) {
              await apiFetch('/api/files/move', { method: 'POST', body: { from: target.relPath, to: inputValue.trim() } });
              await loadDir(curPath);
            } else if (mode === 'delete' && target) {
              await apiFetch('/api/files/delete', { method: 'POST', body: { path: target.relPath, recursive: checked } });
              if (selectedPath === target.relPath) setSelectedPath('');
              await loadDir(curPath);
            }
            onNotify('操作完成', 'success');
          } catch (e) {
            onNotify(e instanceof Error ? e.message : String(e), 'error');
          }
        }}
      />
    </div>
  );
}
