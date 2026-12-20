import fs from 'node:fs';
import path from 'node:path';

export function createSandbox(getRoot, getMaxRead) {
  function rootDir() {
    return getRoot();
  }

  function isInsideRoot(realPath) {
    const root = rootDir();
    const rel = path.relative(root, realPath);
    if (rel === '') return true;
    if (path.isAbsolute(rel)) return false;
    return rel !== '..' && !rel.startsWith(`..${path.sep}`);
  }

  function normalizeInputPath(relPath) {
    const raw = String(relPath ?? '.').replace(/\\/g, '/');
    if (raw.includes('\0')) throw new Error('Invalid path: contains null byte');
    return raw || '.';
  }

  function resolveInside(relPath, mustExist = true) {
    const root = rootDir();
    const raw = normalizeInputPath(relPath);
    const abs = path.resolve(root, raw);
    if (!isInsideRoot(abs)) {
      throw new Error(`Path escapes shared directory: ${relPath}`);
    }
    if (mustExist) {
      const real = fs.realpathSync(abs);
      if (!isInsideRoot(real)) {
        throw new Error(`Path (via link) escapes shared directory: ${relPath}`);
      }
      return real;
    }
    // For writes/mkdir/move destinations: verify nearest existing ancestor is inside root.
    let probe = path.dirname(abs);
    while (!fs.existsSync(probe) && probe !== path.dirname(probe)) {
      probe = path.dirname(probe);
    }
    const realProbe = fs.realpathSync(probe);
    if (!isInsideRoot(realProbe)) {
      throw new Error(`Path (via link) escapes shared directory: ${relPath}`);
    }
    if (fs.existsSync(abs)) {
      const real = fs.realpathSync(abs);
      if (!isInsideRoot(real)) {
        throw new Error(`Path (via link) escapes shared directory: ${relPath}`);
      }
    }
    return abs;
  }

  function relFromRoot(absPath) {
    const rel = path.relative(rootDir(), absPath);
    if (!rel) return '.';
    return rel.split(path.sep).join('/');
  }

  function listFiles(relPath = '.', limit = 200) {
    const abs = resolveInside(relPath, true);
    const st = fs.statSync(abs);
    if (!st.isDirectory()) throw new Error(`Not a directory: ${relPath}`);
    const entries = fs.readdirSync(abs, { withFileTypes: true });
    entries.sort(
      (a, b) =>
        Number(b.isDirectory()) - Number(a.isDirectory()) ||
        a.name.localeCompare(b.name)
    );
    const capped = Math.max(1, Math.min(500, Number(limit) || 200));
    const currentRel = relFromRoot(abs);
    const out = entries.slice(0, capped).map((e) => {
      const full = path.join(abs, e.name);
      let size = null;
      let mtime = null;
      let type = e.isDirectory() ? 'dir' : e.isFile() ? 'file' : 'other';
      try {
        const s = fs.lstatSync(full);
        if (s.isSymbolicLink()) {
          // Safely report symlink target status without crashing on broken links
          try {
            const rs = fs.statSync(full);
            type = rs.isDirectory() ? 'dir' : rs.isFile() ? 'file' : 'other';
            size = rs.size;
            mtime = rs.mtime.toISOString();
          } catch {
            type = 'other';
          }
        } else {
          size = s.size;
          mtime = s.mtime.toISOString();
        }
      } catch {}
      const entryRel =
        currentRel === '.' ? e.name : `${currentRel}/${e.name}`;
      return {
        name: e.name,
        relPath: entryRel,
        type,
        size,
        mtime,
      };
    });
    const parent =
      currentRel === '.'
        ? null
        : currentRel.includes('/')
          ? currentRel.slice(0, currentRel.lastIndexOf('/'))
          : '.';
    return {
      path: currentRel,
      parent,
      total: entries.length,
      returned: out.length,
      entries: out,
    };
  }

  function looksBinary(buf) {
    const sampleLen = Math.min(buf.length, 4096);
    if (sampleLen === 0) return false;
    let suspicious = 0;
    for (let i = 0; i < sampleLen; i++) {
      const b = buf[i];
      if (b === 0) return true;
      if (b < 7 || (b > 13 && b < 32)) suspicious++;
    }
    return suspicious / sampleLen > 0.25;
  }

  function readTextFile(relPath, maxBytes, offset = 0) {
    const abs = resolveInside(relPath, true);
    const st = fs.statSync(abs);
    if (!st.isFile()) throw new Error(`Not a file: ${relPath}`);
    const cap = getMaxRead();
    const limit = Math.max(1, Math.min(Number(maxBytes ?? cap) || cap, cap));
    const startOffset = Math.max(0, Math.min(Number(offset) || 0, st.size));
    const bytesToRead = Math.min(limit, Math.max(0, st.size - startOffset));
    const fd = fs.openSync(abs, 'r');
    try {
      const buf = Buffer.alloc(bytesToRead);
      if (bytesToRead > 0) {
        fs.readSync(fd, buf, 0, bytesToRead, startOffset);
      }
      const isBinary = looksBinary(buf);
      const truncated = startOffset + bytesToRead < st.size;
      let content = isBinary ? '' : buf.toString('utf8');
      if (!isBinary && truncated) {
        content = content.replace(/\uFFFD$/, '');
      }
      return {
        path: relFromRoot(abs),
        size: st.size,
        offset: startOffset,
        bytesRead: bytesToRead,
        truncated,
        isBinary,
        content,
      };
    } finally {
      fs.closeSync(fd);
    }
  }

  function fileInfo(relPath) {
    const abs = resolveInside(relPath, true);
    const st = fs.statSync(abs);
    const info = {
      path: relFromRoot(abs),
      type: st.isDirectory() ? 'dir' : st.isFile() ? 'file' : 'other',
      size: st.size,
      createdAt: st.birthtime.toISOString(),
      mtime: st.mtime.toISOString(),
      isBinary: null,
      lines: null,
    };
    if (st.isFile() && st.size <= 512_000) {
      const fd = fs.openSync(abs, 'r');
      try {
        const buf = Buffer.alloc(st.size);
        if (st.size > 0) fs.readSync(fd, buf, 0, st.size, 0);
        info.isBinary = looksBinary(buf);
        if (!info.isBinary) {
          let count = st.size > 0 ? 1 : 0;
          for (let i = 0; i < buf.length; i++) {
            if (buf[i] === 10) count++;
          }
          info.lines = count;
        }
      } finally {
        fs.closeSync(fd);
      }
    }
    return info;
  }

  function findFiles(query, relPath = '.', maxDepth = 4, limit = 50) {
    const startAbs = resolveInside(relPath, true);
    const needle = String(query || '').toLowerCase();
    if (!needle) throw new Error('Search query must not be empty');
    const maxD = Math.max(0, Math.min(8, Number(maxDepth ?? 4)));
    const maxL = Math.max(1, Math.min(200, Number(limit ?? 50)));
    const matches = [];

    const walk = (dir, depth) => {
      if (matches.length >= maxL || depth > maxD) return;
      let entries;
      try {
        entries = fs.readdirSync(dir, { withFileTypes: true });
      } catch {
        return;
      }
      for (const e of entries) {
        if (matches.length >= maxL) return;
        const full = path.join(dir, e.name);
        // Never traverse symlinks that escape the sandbox
        let isDir = e.isDirectory();
        let size = null;
        let mtime = null;
        try {
          if (e.isSymbolicLink()) {
            const real = fs.realpathSync(full);
            if (!isInsideRoot(real)) continue;
            const rs = fs.statSync(real);
            isDir = rs.isDirectory();
            size = rs.size;
            mtime = rs.mtime.toISOString();
          } else {
            const s = fs.statSync(full);
            size = s.size;
            mtime = s.mtime.toISOString();
          }
        } catch {
          continue;
        }
        if (e.name.toLowerCase().includes(needle)) {
          matches.push({
            path: relFromRoot(full),
            type: isDir ? 'dir' : 'file',
            size,
            mtime,
          });
        }
        if (isDir) walk(full, depth + 1);
      }
    };

    walk(startAbs, 0);
    return { query, count: matches.length, matches };
  }

  function writeTextFile(relPath, content, append = false) {
    const abs = resolveInside(relPath, false);
    if (abs === rootDir()) throw new Error('Cannot write directly to root directory');
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    const real = resolveInside(relPath, false);
    const text = String(content ?? '');
    if (append) fs.appendFileSync(real, text, 'utf8');
    else fs.writeFileSync(real, text, 'utf8');
    const st = fs.statSync(real);
    return {
      path: relFromRoot(real),
      written: true,
      append: Boolean(append),
      size: st.size,
    };
  }

  function makeDirectory(relPath) {
    const abs = resolveInside(relPath, false);
    fs.mkdirSync(abs, { recursive: true });
    const real = resolveInside(relPath, true);
    return { path: relFromRoot(real), created: true };
  }

  function moveFile(fromRel, toRel) {
    const fromAbs = resolveInside(fromRel, true);
    if (fromAbs === rootDir()) throw new Error('Cannot move the shared root directory');
    const toAbs = resolveInside(toRel, false);
    if (toAbs === rootDir()) throw new Error('Cannot overwrite the shared root directory');
    if (fs.existsSync(toAbs)) {
      throw new Error(`Destination already exists: ${toRel}`);
    }
    fs.mkdirSync(path.dirname(toAbs), { recursive: true });
    const verifiedTo = resolveInside(toRel, false);
    fs.renameSync(fromAbs, verifiedTo);
    return {
      from: relFromRoot(fromAbs),
      to: relFromRoot(verifiedTo),
      moved: true,
    };
  }

  function deleteFile(relPath, recursive = false) {
    const abs = resolveInside(relPath, true);
    if (abs === rootDir()) throw new Error('Refusing to delete the shared root directory');
    const st = fs.lstatSync(abs);
    if (st.isDirectory()) {
      if (recursive) {
        fs.rmSync(abs, { recursive: true, force: false });
      } else {
        fs.rmdirSync(abs);
      }
    } else {
      fs.unlinkSync(abs);
    }
    return { path: relFromRoot(abs), deleted: true };
  }

  return {
    isInsideRoot,
    resolveInside,
    relFromRoot,
    listFiles,
    readTextFile,
    fileInfo,
    findFiles,
    writeTextFile,
    makeDirectory,
    moveFile,
    deleteFile,
  };
}

/**
 * Bounded file tail reader (never reads huge files into memory).
 */
export function tailFileLines(filePath, maxLines = 200, maxBytes = 65536) {
  try {
    if (!fs.existsSync(filePath)) return [];
    const st = fs.statSync(filePath);
    if (!st.isFile() || st.size === 0) return [];
    const readSize = Math.min(st.size, maxBytes);
    const start = st.size - readSize;
    const fd = fs.openSync(filePath, 'r');
    try {
      const buf = Buffer.alloc(readSize);
      fs.readSync(fd, buf, 0, readSize, start);
      let text = buf.toString('utf8');
      if (start > 0) {
        const nl = text.indexOf('\n');
        if (nl >= 0) text = text.slice(nl + 1);
      }
      const lines = text.split(/\r?\n/);
      if (lines.length && lines[lines.length - 1] === '') lines.pop();
      return lines.slice(-Math.max(1, Math.min(1000, maxLines)));
    } finally {
      fs.closeSync(fd);
    }
  } catch {
    return [];
  }
}
