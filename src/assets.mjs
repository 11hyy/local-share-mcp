import fs from 'node:fs';
import path from 'node:path';

export function loadWebAsset(filename) {
  const key = String(filename || '').replace(/\\/g, '/').replace(/^\/+/, '');
  const embedded = globalThis.__LSM_EMBEDDED_ASSETS__;
  if (embedded && Object.prototype.hasOwnProperty.call(embedded, key)) {
    return embedded[key];
  }
  const normalized = path.normalize(key).replace(/^(\.\.(\/|\\|$))+/, '');
  const candidates = [
    path.join(process.cwd(), 'dist-web', normalized),
    path.join(path.dirname(process.execPath), 'dist-web', normalized),
    path.join(process.cwd(), 'public', path.basename(normalized)),
    path.join(path.dirname(process.execPath), 'public', path.basename(normalized)),
  ];
  for (const p of candidates) {
    if (fs.existsSync(p) && fs.statSync(p).isFile()) {
      return fs.readFileSync(p, 'utf8');
    }
  }
  throw new Error(`Web asset not found: ${key}`);
}
