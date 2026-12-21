# Copies the build script + data to a Latin path (AfterFX -r ignores Cyrillic paths) and runs it in the open AE 2026.
$ErrorActionPreference = "Stop"
$s = Join-Path $env:TEMP "appercut_ae_build"; New-Item -ItemType Directory -Force $s | Out-Null
$base = $s.Replace([string][char]92, "/") + "/"
Copy-Item "$PSScriptRoot\pa15_v4v6_ae.json" "$s\pa15_v4v6_ae.json" -Force
(Get-Content "$PSScriptRoot\ae_build.jsx" -Raw -Encoding UTF8).Replace("%BASE%", $base) | Set-Content "$s\ae_build.jsx" -Encoding UTF8
Remove-Item "$s\build_log.txt" -ErrorAction SilentlyContinue
& "C:\Program Files\Adobe\Adobe After Effects 2026\Support Files\AfterFX.exe" -r "$s\ae_build.jsx"
$n = 0; while (-not (Test-Path "$s\build_log.txt") -and $n -lt 300) { Start-Sleep 2; $n++ }
Get-Content "$s\build_log.txt" -Encoding UTF8 | Where-Object { $_ -notmatch "scene ok" }

