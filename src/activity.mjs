// Bounded in-memory activity ring buffer for the Harness-style desktop workspace.
// Stores ONLY short metadata (never full file bodies or secrets).

export function createActivityLog(maxEntries = 200) {
  let seq = 0;
  const entries = [];

  function clip(val, max = 180) {
    const s = String(val ?? '');
    return s.length > max ? s.slice(0, max) + '…' : s;
  }

  function summarizeArgs(tool, args) {
    if (!args || typeof args !== 'object') return '';
    if (tool === 'move_file') return clip(`${args.from ?? ''} → ${args.to ?? ''}`);
    if (tool === 'find_files') return clip(`"${args.query ?? ''}" @ ${args.path ?? '.'}`);
    if (args.path !== undefined) return clip(args.path);
    return '';
  }

  function classifyTool(tool, method) {
    if (
      tool === 'write_text_file' ||
      tool === 'make_directory' ||
      tool === 'move_file' ||
      tool === 'delete_file'
    ) {
      return 'write';
    }
    if (method === 'tools/call') return 'read';
    return 'system';
  }

  function push({ kind, title, detail = '', tool = null, method = null, status = null, durationMs = null, isError = false }) {
    const entry = {
      id: ++seq,
      ts: new Date().toISOString(),
      kind: kind || classifyTool(tool, method),
      title: clip(title, 120),
      detail: clip(detail, 240),
      tool: tool ? clip(tool, 64) : null,
      method: method ? clip(method, 64) : null,
      status: status ?? null,
      durationMs: durationMs ?? null,
      isError: Boolean(isError),
    };
    entries.push(entry);
    if (entries.length > maxEntries) entries.shift();
    return entry;
  }

  function list(sinceId = 0, limit = 100) {
    const s = Number(sinceId) || 0;
    const lim = Math.max(1, Math.min(maxEntries, Number(limit) || 100));
    const filtered = s > 0 ? entries.filter((e) => e.id > s) : entries;
    return {
      latestId: seq,
      entries: filtered.slice(-lim),
    };
  }

  return { push, list, summarizeArgs, classifyTool };
}
