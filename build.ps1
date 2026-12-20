# One-click build: npm install + npm run build -> dist\local-share-mcp.exe
$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot

Write-Host "node: $(node --version)"
Write-Host "npm : $(npm --version)"

npm install
npm run build

if (Test-Path .\dist\local-share-mcp.exe) {
  $f = Get-Item .\dist\local-share-mcp.exe
  Write-Host ""
  Write-Host "OK: $($f.FullName)  ($([math]::Round($f.Length/1MB,1)) MB)"
  Write-Host "Run:  $($f.FullName) --allow-write --tunnel"
} else {
  Write-Host "BUILD FAILED: dist\local-share-mcp.exe not found"
  exit 1
}
