// Generates a crisp multi-size PNG-in-ICO file (16, 32, 48, 256) with zero external dependencies.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

function crc32(buf) {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    crc ^= buf[i];
    for (let j = 0; j < 8; j++) {
      crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function clamp(v, min = 0, max = 255) {
  return Math.max(min, Math.min(max, Math.round(v)));
}

function renderIconPng(size) {
  const raw = Buffer.alloc(size * (1 + size * 4));
  const half = size / 2;
  const radius = size * 0.22;

  for (let y = 0; y < size; y++) {
    const rowOff = y * (1 + size * 4);
    raw[rowOff] = 0; // filter: None
    for (let x = 0; x < size; x++) {
      const px = x + 0.5;
      const py = y + 0.5;
      const nx = px / size;
      const ny = py / size;

      // Signed distance to rounded square background
      const qx = Math.abs(px - half) - (half - radius - size * 0.04);
      const qy = Math.abs(py - half) - (half - radius - size * 0.04);
      const outD = Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - radius;

      if (outD > 1.0) {
        continue; // transparent
      }
      const bgAlpha = outD > 0 ? clamp((1 - outD) * 255) : 255;

      // Deep slate gradient background with subtle cerulean-emerald rim
      let r = 13 + nx * 10 + ny * 4;
      let g = 20 + nx * 18 + (1 - ny) * 14;
      let b = 34 + nx * 28 + (1 - ny) * 20;

      // Subtle inner border ring
      if (outD > -Math.max(1.5, size * 0.032)) {
        r = r * 0.45 + 59 * 0.55;
        g = g * 0.45 + 158 * 0.55;
        b = b * 0.45 + 255 * 0.55;
      }

      // Draw Gemini-bridge motif: two glowing linked nodes + bright connector bar
      const dBar =
        Math.abs(ny - 0.5) < 0.06 && nx >= 0.30 && nx <= 0.70
          ? 0
          : Math.hypot(Math.max(Math.abs(nx - 0.5) - 0.20, 0), Math.max(Math.abs(ny - 0.5) - 0.055, 0));

      const leftDist = Math.hypot(nx - 0.31, ny - 0.50);
      const rightDist = Math.hypot(nx - 0.69, ny - 0.50);

      // Soft glow
      const glowLeft = Math.exp(-Math.pow(leftDist / 0.22, 2)) * 0.45;
      const glowRight = Math.exp(-Math.pow(rightDist / 0.22, 2)) * 0.45;
      r += glowLeft * 59 + glowRight * 34;
      g += glowLeft * 158 + glowRight * 197;
      b += glowLeft * 255 + glowRight * 139;

      // Connector bridge bar
      const barMask = dBar < 0.015 ? 1 : dBar < 0.035 ? (0.035 - dBar) / 0.02 : 0;
      if (barMask > 0) {
        const t = Math.max(0, Math.min(1, (nx - 0.31) / 0.38));
        const br = 96 + (34 - 96) * t;
        const bg = 178 + (214 - 178) * t;
        const bb = 255 + (152 - 255) * t;
        r = r * (1 - barMask) + br * barMask;
        g = g * (1 - barMask) + bg * barMask;
        b = b * (1 - barMask) + bb * barMask;
      }

      // Left node (Gemini cerulean)
      if (leftDist < 0.165) {
        const m = leftDist < 0.145 ? 1 : (0.165 - leftDist) / 0.02;
        const nr = leftDist < 0.075 ? 235 : 59;
        const ng = leftDist < 0.075 ? 245 : 158;
        const nb = leftDist < 0.075 ? 255 : 255;
        r = r * (1 - m) + nr * m;
        g = g * (1 - m) + ng * m;
        b = b * (1 - m) + nb * m;
      }

      // Right node (Local sandbox emerald)
      if (rightDist < 0.165) {
        const m = rightDist < 0.145 ? 1 : (0.165 - rightDist) / 0.02;
        const nr = rightDist < 0.075 ? 232 : 34;
        const ng = rightDist < 0.075 ? 255 : 197;
        const nb = rightDist < 0.075 ? 244 : 139;
        r = r * (1 - m) + nr * m;
        g = g * (1 - m) + ng * m;
        b = b * (1 - m) + nb * m;
      }

      // Top small amber spark dot (passcode / auth accent)
      const sparkDist = Math.hypot(nx - 0.50, ny - 0.25);
      if (sparkDist < 0.075) {
        const m = sparkDist < 0.055 ? 1 : (0.075 - sparkDist) / 0.02;
        r = r * (1 - m) + 245 * m;
        g = g * (1 - m) + 178 * m;
        b = b * (1 - m) + 46 * m;
      }

      const off = rowOff + 1 + x * 4;
      raw[off] = clamp(r);
      raw[off + 1] = clamp(g);
      raw[off + 2] = clamp(b);
      raw[off + 3] = bgAlpha;
    }
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

export function generateAppIcon(outPath) {
  const sizes = [16, 32, 48, 256];
  const images = sizes.map((s) => ({ size: s, data: renderIconPng(s) }));
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0); // reserved
  header.writeUInt16LE(1, 2); // type = icon
  header.writeUInt16LE(images.length, 4);

  let offset = 6 + images.length * 16;
  const entries = images.map(({ size, data }) => {
    const e = Buffer.alloc(16);
    e[0] = size >= 256 ? 0 : size;
    e[1] = size >= 256 ? 0 : size;
    e[2] = 0;
    e[3] = 0;
    e.writeUInt16LE(1, 4); // planes
    e.writeUInt16LE(32, 6); // bpp
    e.writeUInt32LE(data.length, 8);
    e.writeUInt32LE(offset, 12);
    offset += data.length;
    return e;
  });

  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, Buffer.concat([header, ...entries, ...images.map((i) => i.data)]));
  return outPath;
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'))) {
  const out = process.argv[2] || path.join(process.cwd(), 'dist', 'app.ico');
  generateAppIcon(out);
  console.log(`Generated icon: ${out}`);
}
