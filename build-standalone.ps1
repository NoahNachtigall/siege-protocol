# Builds standalone.html: one double-clickable file with all modules inlined.
# Module order matters: skins.js needs WEAPONS (weapons.js) at load time, and
# ui.js needs Skins/PACKS/RARITY_META from skins.js at boot.
$ErrorActionPreference = 'Stop'
$dir = Split-Path -Parent $MyInvocation.MyCommand.Path
$order = @('audio.js','assets-data.js','assets.js','map.js','weapons.js','skins.js','preview.js','reports.js','ui.js','gadgets.js','bots.js','operators.js','roomhost.js','multiplayer.js','touch.js','main.js')

$html = Get-Content (Join-Path $dir 'index.html') -Raw -Encoding UTF8

$body = "import * as THREE from 'three';`n"
foreach ($f in $order) {
  $src = Get-Content (Join-Path $dir $f) -Raw -Encoding UTF8
  $lines = $src -split "`n" | Where-Object {
    $_ -notmatch "^\s*import\s" -and $_ -notmatch "^\s*import\s*\{"
  }
  $text = ($lines -join "`n")
  # strip 'export ' prefixes so everything is plain top-level code
  $text = $text -replace '(?m)^export\s+(const|let|var|class|function)\s', '$1 '
  $body += "`n// ===== $f =====`n" + $text
}

# Inline the audio samples (lobby music + shotgun reload) so standalone.html
# works from file:// too.
foreach ($pair in @(@('__LOBBY_AUDIO__', 'lobby-loop.mp3'), @('__SHOTGUN_RELOAD_SRC__', 'shotgun-reload.mp3'))) {
  $audioFile = Join-Path $dir $pair[1]
  if (Test-Path $audioFile) {
    $b64 = [Convert]::ToBase64String([IO.File]::ReadAllBytes($audioFile))
    $body = $body.Replace($pair[0], 'data:audio/mpeg;base64,' + $b64)
  } else {
    Write-Host ("warning: " + $pair[1] + " missing; standalone will reference ./" + $pair[1])
  }
}

$marker = '<script type="module" src="./main.js"></script>'
if ($html -notmatch [regex]::Escape($marker)) { throw "script tag not found in index.html" }
$inline = '<script type="module">' + "`n" + $body + "`n</script>"
$html = $html.Replace($marker, $inline)

$outPath = Join-Path $dir 'standalone.html'
[IO.File]::WriteAllText($outPath, $html, (New-Object Text.UTF8Encoding($false)))
Write-Host "wrote $outPath"