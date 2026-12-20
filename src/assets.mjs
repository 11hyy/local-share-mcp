import fs from 'node:fs';
import path from 'node:path';

export function loadWebAsset(filename) {
  const embedded = globalThis.__LSM_EMBEDDED_ASSETS__;
  if (embedded && Object.prototype.hasOwnProperty.call(embedded, filename)) {
    return embedded[filename];
  }
  const safeName = path.basename(filename);
  const candidates = [
    path.join(process.cwd(), 'public', safeName),
    path.join(path.dirname(process.execPath), 'public', safeName),
  ];
  for (const p of candidates) {
    if (fs.existsSync(p)) {
      return fs.readFileSync(p, 'utf8');
    }
  }
  throw new Error(`Web asset not found: ${safeName}`);
}
