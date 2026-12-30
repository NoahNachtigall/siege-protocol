# build-all.ps1 — run the whole Blender pipeline headless.
# Usage:  powershell -File blender\build-all.ps1
# Requires: layouts.json (dump from the game via window.__GameMap) — refresh it
# whenever map geometry changes. Blender lives at D:\blender.exe (5.3.1).
$ErrorActionPreference = 'Stop'
$here = Split-Path -Parent $MyInvocation.MyCommand.Path
$blender = 'D:\blender.exe'
if (-not (Test-Path $blender)) { $blender = (Get-Command blender -ErrorAction SilentlyContinue).Source }
if (-not $blender) { throw 'Blender not found (expected D:\blender.exe)' }

foreach ($script in 'build_weapons.py', 'build_operators.py', 'build_maps.py') {
    Write-Host "== $script"
    & $blender --background --python (Join-Path $here $script) 2>&1 |
        Where-Object { $_ -notmatch '^Blender |^Read prefs|^found bundled' } |
        Select-Object -Last 6
    if ($LASTEXITCODE -ne 0) { throw "$script failed" }
}

Write-Host "== assets-data.js"
python (Join-Path $here 'make_assets_js.py')
if ($LASTEXITCODE -ne 0) { throw 'make_assets_js failed' }
Write-Host 'pipeline complete'