// Build Local Share MCP v4.0.0:
//   1) Generate multi-size app icon (dist/app.ico)
//   2) Build React + Vite + Tailwind v4 + Motion + Libraries.dev UI (web-ui -> dist-web)
//   3) Bundle backend + embedded dist-web/* -> dist/local-share-mcp-core.exe (Node SEA)
//   4) Ensure Microsoft.Web.WebView2 SDK DLLs exist in dist/webview2/pkg
//   5) Compile native Windows Desktop Shell (WebView2 + WPF fallback) -> dist/LocalShareMCP.exe
import { build } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { execFileSync, execSync } from 'node:child_process';
import { generateAppIcon } from './scripts/gen-icon.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const dist = path.join(__dirname, 'dist');
const webUiDir = path.join(__dirname, 'web-ui');
const distWeb = path.join(__dirname, 'dist-web');
const publicDir = path.join(__dirname, 'public');
const desktopDir = path.join(__dirname, 'desktop');
fs.mkdirSync(dist, { recursive: true });

// 1) App icon
const iconPath = path.join(dist, 'app.ico');
generateAppIcon(iconPath);
console.log(`Generated: ${iconPath}`);

// 2) Build modern React web-ui -> dist-web
if (!fs.existsSync(path.join(webUiDir, 'node_modules'))) {
  console.log('Installing web-ui dependencies...');
  execSync('npm ci --no-audit --no-fund --legacy-peer-deps', { cwd: webUiDir, stdio: 'inherit' });
}
console.log('Building React + Motion + Libraries.dev web-ui...');
execSync('npm run build', { cwd: webUiDir, stdio: 'inherit' });

// 3) Embed dist-web/* (plus legacy public/ fallback keys) into SEA bundle
const embedded = {};
for (const key of ['index.html', 'assets/app.js', 'assets/index.css']) {
  const full = path.join(distWeb, key);
  if (!fs.existsSync(full)) {
    throw new Error(`Missing built web-ui asset: ${full}`);
  }
  embedded[key] = fs.readFileSync(full, 'utf8');
}
for (const legacyKey of ['styles.css', 'app.js']) {
  const full = path.join(publicDir, legacyKey);
  if (fs.existsSync(full)) {
    embedded[legacyKey] = fs.readFileSync(full, 'utf8');
  }
}

const entryWrapper = path.join(dist, 'sea-entry.mjs');
fs.writeFileSync(
  entryWrapper,
  `globalThis.__LSM_EMBEDDED_ASSETS__ = ${JSON.stringify(embedded)};\n` +
    `import '../server.mjs';\n`,
  'utf8'
);

// 4) Single-file CommonJS bundle (SEA entry must be CJS)
await build({
  entryPoints: [entryWrapper],
  bundle: true,
  platform: 'node',
  target: 'node22',
  format: 'cjs',
  outfile: path.join(dist, 'server.cjs'),
  logLevel: 'info',
});

// 5) SEA configuration + blob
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

// 6) Inject SEA blob into copy of node.exe -> core binary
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

// 7) Ensure WebView2 SDK DLLs & compile single portable LocalShareMCP.exe
if (process.platform === 'win32') {
  const wvPkg = path.join(dist, 'webview2', 'pkg');
  const wvCoreDll = path.join(wvPkg, 'lib', 'net462', 'Microsoft.Web.WebView2.Core.dll');
  const wvWpfDll = path.join(wvPkg, 'lib', 'net462', 'Microsoft.Web.WebView2.Wpf.dll');
  const wvLoaderDll = path.join(wvPkg, 'runtimes', 'win-x64', 'native', 'WebView2Loader.dll');

  if (!fs.existsSync(wvCoreDll) || !fs.existsSync(wvWpfDll) || !fs.existsSync(wvLoaderDll)) {
    console.log('Downloading Microsoft.Web.WebView2 NuGet SDK...');
    fs.mkdirSync(path.join(dist, 'webview2'), { recursive: true });
    const indexRaw = execSync(
      'curl.exe -sS --max-time 20 "https://api.nuget.org/v3-flatcontainer/microsoft.web.webview2/index.json"',
      { encoding: 'utf8' }
    ).replace(/^\uFEFF/, '');
    const versions = JSON.parse(indexRaw).versions.filter((v) => !v.includes('-'));
    const latest = versions[versions.length - 1];
    const nupkg = path.join(dist, 'webview2', 'webview2.zip');
    execSync(
      `curl.exe -sS -L --fail -o "${nupkg}" "https://api.nuget.org/v3-flatcontainer/microsoft.web.webview2/${latest}/microsoft.web.webview2.${latest}.nupkg"`,
      { stdio: 'inherit' }
    );
    execSync(
      `powershell -NoProfile -Command "Expand-Archive -Path '${nupkg}' -DestinationPath '${wvPkg}' -Force; Remove-Item -Force '${nupkg}'"`,
      { stdio: 'inherit' }
    );
  }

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
    wvCoreDll,
    wvWpfDll,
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
    `/resource:${wvCoreDll},LocalShareMCP.WebView2.Core.dll`,
    `/resource:${wvWpfDll},LocalShareMCP.WebView2.Wpf.dll`,
    `/resource:${wvLoaderDll},LocalShareMCP.WebView2Loader.dll`,
    ...refs.map((r) => `/r:${r}`),
    ...csFiles,
  ];

  execFileSync(csc, cscArgs, { cwd: __dirname, stdio: 'inherit' });
  const sizeMB = (fs.statSync(outDesktopExe).size / (1024 * 1024)).toFixed(2);
  console.log(`\nBuilt desktop app: ${outDesktopExe} (${sizeMB} MB)`);
  console.log('Includes React 19 + Motion + Libraries.dev UI (WebView2) + WPF fallback + auto Cloudflare setup.');
}
