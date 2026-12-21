# One-click build: npm install + npm run build -> dist\LocalShareMCP.exe
$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot

Write-Host "node: $(node --version)"
Write-Host "npm : $(npm --version)"

npm install
npm run build

if (Test-Path .\dist\LocalShareMCP.exe) {
  $f = Get-Item .\dist\LocalShareMCP.exe
  Write-Host ""
  Write-Host "OK: $($f.FullName)  ($([math]::Round($f.Length/1MB,1)) MB)"
  Write-Host "Double-click $($f.FullName) to launch the native desktop app (auto-downloads Cloudflare if missing)."
} else {
  Write-Host "BUILD FAILED: dist\LocalShareMCP.exe not found"
  exit 1
}
