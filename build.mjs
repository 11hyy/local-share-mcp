// Build a standalone Windows .exe with Node's Single Executable Application (SEA) support:
//   embed public/* -> esbuild CJS bundle -> SEA blob -> injected into a copy of node.exe (postject)
import { build } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const dist = path.join(__dirname, 'dist');
const publicDir = path.join(__dirname, 'public');
fs.mkdirSync(dist, { recursive: true });

// 1) Generate temporary entry wrapper that embeds public/* assets directly into the bundle.
const assetFiles = ['index.html', 'styles.css', 'app.js'];
const embedded = {};
for (const name of assetFiles) {
  const full = path.join(publicDir, name);
  if (!fs.existsSync(full)) {
    throw new Error(`Missing frontend asset: ${full}`);
  }
  embedded[name] = fs.readFileSync(full, 'utf8');
}

const entryWrapper = path.join(dist, 'sea-entry.mjs');
fs.writeFileSync(
  entryWrapper,
  `globalThis.__LSM_EMBEDDED_ASSETS__ = ${JSON.stringify(embedded)};\n` +
    `import '../server.mjs';\n`,
  'utf8'
);

// 2) Single-file CommonJS bundle (SEA entry must be CJS)
await build({
  entryPoints: [entryWrapper],
  bundle: true,
  platform: 'node',
  target: 'node22',
  format: 'cjs',
  outfile: path.join(dist, 'server.cjs'),
  logLevel: 'info',
});

// 3) SEA configuration + blob
const seaConfig = {
  main: 'dist/server.cjs',
  output: 'dist/sea-prep.blob',
  disableExperimentalSEAWarning: true,
  useSnapshot: false,
  useCodeCache: false,
};
fs.writeFileSync(path.join(__dirname, 'sea-config.json'), JSON.stringify(seaConfig, null, 2));
execFileSync(process.execPath, ['--experimental-sea-config', 'sea-config.json'], {
  cwd: __dirname,
  stdio: 'inherit',
});

// 4) Copy the running node binary and inject the blob
const exeName = process.platform === 'win32' ? 'local-share-mcp.exe' : 'local-share-mcp';
const outExe = path.join(dist, exeName);
fs.copyFileSync(process.execPath, outExe);
fs.chmodSync(outExe, 0o755);

const require = createRequire(import.meta.url);
const { inject } = require('postject');
await inject(outExe, 'NODE_SEA_BLOB', fs.readFileSync(path.join(dist, 'sea-prep.blob')), {
  sentinelFuse: 'NODE_SEA_FUSE_fce680ab2cc467b6e072b8b5df1996b2',
});

console.log(`\nBuilt: ${outExe}`);
console.log('Run it:  local-share-mcp.exe [--tunnel] [--allow-write] [--root <dir>] [--port 3000]');
console.log('Double-click the exe to launch both the MCP server and the local web console.');
