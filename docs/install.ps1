# Megalomanic installer for Windows 10/11.
# Usage (PowerShell):  irm https://megalomanic.vercel.app/install.ps1 | iex
# Downloads the latest Setup .exe from GitHub Releases and starts it.
# Set $env:MEGALOMANIC_DRYRUN = "1" to only print what would be downloaded.
$ErrorActionPreference = 'Stop'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
$repo = 'imredavid64-glitch/megalomanic'

$rel = Invoke-RestMethod "https://api.github.com/repos/$repo/releases/latest" -Headers @{ 'User-Agent' = 'megalomanic-install' }
$asset = $rel.assets | Where-Object { $_.name -like 'Megalomanic-Setup-*.exe' } | Select-Object -First 1
if (-not $asset) { throw "No Windows installer found in release $($rel.tag_name)." }

Write-Host "Megalomanic $($rel.tag_name): $($asset.name)"
if ($env:MEGALOMANIC_DRYRUN -eq '1') { Write-Host "Dry run. Would download $($asset.browser_download_url)"; return }

$out = Join-Path $env:TEMP $asset.name
Write-Host 'Downloading...'
Invoke-WebRequest $asset.browser_download_url -OutFile $out -UseBasicParsing
Write-Host "Starting the installer. (Builds are unsigned: if Windows shows a warning, choose More info > Run anyway.)"
Start-Process $out
