# Packs the website into site.tgz (in the project folder) so you can upload it to your server.
# Run from PowerShell:   powershell -ExecutionPolicy Bypass -File "E:\Streaming Platform\deploy\pack.ps1"
# Add -WithData to also include your uploaded videos and database (first deploy only).
param([switch]$WithData)

$root = Split-Path -Parent $PSScriptRoot
Set-Location $root

$items = @('package.json', 'package-lock.json', 'server.js', 'analytics.js', 'faststart.js', 'seed.js', 'public', 'deploy')
if ($WithData) {
    foreach ($d in 'data', 'uploads') { if (Test-Path $d) { $items += $d } }
}

if (Test-Path site.tgz) { Remove-Item site.tgz -Confirm:$false }
tar --exclude=node_modules -czf site.tgz @items
if ($LASTEXITCODE -ne 0) { Write-Host "Packing failed." -ForegroundColor Red; exit 1 }

$size = [math]::Round((Get-Item site.tgz).Length / 1MB, 2)
Write-Host ""
Write-Host "Created $root\site.tgz ($size MB)" -ForegroundColor Green
if ($WithData) { Write-Host "Includes your videos and database." } else { Write-Host "Code only (your server's videos and database are not touched)." }
