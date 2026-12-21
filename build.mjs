// Build Local Share MCP v3.0.0:
//   1) Generate multi-size app icon (dist/app.ico)
//   2) Bundle backend (server.mjs + embedded public/* for optional CLI/web mode) -> dist/local-share-mcp-core.exe (Node SEA)
//   3) Compile native Windows WPF desktop GUI (desktop/*.cs) with embedded core exe -> dist/LocalShareMCP.exe
import { build } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import { generateAppIcon } from './scripts/gen-icon.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const dist = path.join(__dirname, 'dist');
const publicDir = path.join(__dirname, 'public');
const desktopDir = path.join(__dirname, 'desktop');
fs.mkdirSync(dist, { recursive: true });

// 1) App icon
const iconPath = path.join(dist, 'app.ico');
generateAppIcon(iconPath);
console.log(`Generated: ${iconPath}`);

// 2) Embed public/* assets (still kept for optional --web / CLI mode)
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

// 3) Single-file CommonJS bundle (SEA entry must be CJS)
await build({
  entryPoints: [entryWrapper],
  bundle: true,
  platform: 'node',
  target: 'node22',
  format: 'cjs',
  outfile: path.join(dist, 'server.cjs'),
  logLevel: 'info',
});

// 4) SEA configuration + blob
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

// 5) Inject SEA blob into copy of node.exe -> core binary
const coreName = process.platform === 'win32' ? 'local-share-mcp-core.exe' : 'local-share-mcp-core';
const coreExe = path.join(dist, coreName);
fs.copyFileSync(process.execPath, coreExe);
fs.chmodSync(coreExe, 0o755);

const require = createRequire(import.meta.url);
const { inject } = require('postject');
await inject(coreExe, 'NODE_SEA_BLOB', fs.readFileSync(path.join(dist, 'sea-prep.blob')), {
  sentinelFuse: 'NODE_SEA_FUSE_fce680ab2cc467b6e072b8b5df1996b2',
});
console.log(`Built core: ${coreExe}`);

// 6) Compile native Windows WPF desktop app wrapping core exe into ONE single LocalShareMCP.exe
if (process.platform === 'win32') {
  const fw = path.join(process.env.WINDIR || 'C:\\Windows', 'Microsoft.NET', 'Framework64', 'v4.0.30319');
  const csc = path.join(fw, 'csc.exe');
  if (!fs.existsSync(csc)) {
    throw new Error(`Windows C# compiler not found: ${csc}`);
  }

  const outDesktopExe = path.join(dist, 'LocalShareMCP.exe');
  const csFiles = fs
    .readdirSync(desktopDir)
    .filter((f) => f.endsWith('.cs'))
    .sort()
    .map((f) => path.join(desktopDir, f));

  const refs = [
    path.join(fw, 'WPF', 'PresentationFramework.dll'),
    path.join(fw, 'WPF', 'PresentationCore.dll'),
    path.join(fw, 'WPF', 'WindowsBase.dll'),
    path.join(fw, 'System.Xaml.dll'),
    path.join(fw, 'System.Windows.Forms.dll'),
    path.join(fw, 'System.Drawing.dll'),
    path.join(fw, 'System.Net.Http.dll'),
    path.join(fw, 'System.Web.Extensions.dll'),
    path.join(fw, 'System.dll'),
    path.join(fw, 'System.Core.dll'),
  ];

  const cscArgs = [
    '/nologo',
    '/target:winexe',
    '/optimize+',
    '/platform:x64',
    `/out:${outDesktopExe}`,
    `/win32icon:${iconPath}`,
    `/win32manifest:${path.join(desktopDir, 'app.manifest')}`,
    `/resource:${coreExe},LocalShareMCP.core.exe`,
    ...refs.map((r) => `/r:${r}`),
    ...csFiles,
  ];

  execFileSync(csc, cscArgs, { cwd: __dirname, stdio: 'inherit' });
  const sizeMB = (fs.statSync(outDesktopExe).size / (1024 * 1024)).toFixed(2);
  console.log(`\nBuilt desktop app: ${outDesktopExe} (${sizeMB} MB)`);
  console.log('Double-click LocalShareMCP.exe — auto-configures Cloudflare & opens the native GUI.');
}
