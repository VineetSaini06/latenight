# Packs videos saved on this computer and merges them into the live site.
# Existing live videos are kept. Demo cards are not included.
param(
    [Parameter(Mandatory = $true)][string]$Ip,
    [string]$Domain = 'latenight.fun'
)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$stock = Join-Path $root 'stock'
$catalog = Join-Path $stock 'catalog.json'

if (-not (Test-Path $catalog)) {
    Write-Host "No local stock catalog yet. Upload videos on the local admin first." -ForegroundColor Yellow
    exit 1
}
$info = Get-Content $catalog -Raw | ConvertFrom-Json
$count = @($info.videos).Count
if ($count -lt 1) {
    Write-Host "Local stock is empty. Upload videos on http://localhost:3000/admin first." -ForegroundColor Yellow
    exit 1
}

Write-Host "Packing $count local stock video(s) from $stock"
$archive = Join-Path $root 'stock.tgz'
if (Test-Path $archive) { Remove-Item $archive -Confirm:$false }
Push-Location $root
tar -czf stock.tgz stock
Pop-Location
if ($LASTEXITCODE -ne 0) { Write-Host "Packing stock failed." -ForegroundColor Red; exit 1 }

Write-Host "Uploading stock to the server (enter the server's root password)"
scp -o StrictHostKeyChecking=accept-new $archive "$PSScriptRoot\merge-stock.sh" "$PSScriptRoot\merge-stock.js" "root@${Ip}:/root/"
if ($LASTEXITCODE -ne 0) { Write-Host "Upload failed. Check the IP and password." -ForegroundColor Red; exit 1 }

Write-Host "Merging stock on the server (enter the root password again)"
ssh -t -o StrictHostKeyChecking=accept-new "root@$Ip" "mkdir -p /var/www/velvet/deploy && cp /root/merge-stock.js /var/www/velvet/deploy/merge-stock.js && sed -i 's/\r$//' /root/merge-stock.sh && bash /root/merge-stock.sh"
if ($LASTEXITCODE -ne 0) { Write-Host "Stock merge reported a problem." -ForegroundColor Red; exit 1 }

Remove-Item $archive -Confirm:$false -ErrorAction SilentlyContinue
Write-Host "Done. Local stock is on https://$Domain" -ForegroundColor Green
