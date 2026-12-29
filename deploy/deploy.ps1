# One command to put the site online (or update it).
# Usage (replace the IP with your server's IP):
#   powershell -ExecutionPolicy Bypass -File "E:\Streaming Platform\deploy\deploy.ps1" -Ip 203.0.113.25
# Optional: -Domain other.com   -WithData (also upload local videos + database; first deploy only)
param(
    [Parameter(Mandatory = $true)][string]$Ip,
    [string]$Domain = 'nightdaysvideos.xyz',
    [switch]$WithData
)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot

function Step($msg) { Write-Host ""; Write-Host "==> $msg" -ForegroundColor Cyan }

if (-not ($Ip -as [ipaddress])) { Write-Host "'$Ip' doesn't look like an IP address." -ForegroundColor Red; exit 1 }
foreach ($tool in 'ssh', 'scp', 'tar') {
    if (-not (Get-Command $tool -ErrorAction SilentlyContinue)) {
        Write-Host "$tool is missing. Install 'OpenSSH Client' from Settings > System > Optional features." -ForegroundColor Red; exit 1
    }
}

Step "Checking that $Domain points to $Ip"
try {
    $found = (Resolve-DnsName $Domain -Type A -DnsOnly -ErrorAction Stop | Where-Object { $_.Type -eq 'A' }).IPAddress
} catch { $found = @() }
if ($found -contains $Ip) {
    Write-Host "OK - DNS is ready." -ForegroundColor Green
} else {
    Write-Host "Not yet: $Domain points to '$($found -join ', ')' instead of $Ip." -ForegroundColor Yellow
    Write-Host "The site will still be installed, but HTTPS only starts working once DNS is updated (Step 2 in DEPLOY.md)."
    Write-Host "Using Cloudflare? Set both records to 'DNS only' (grey cloud), not 'Proxied'."
}

Step "Packing the website"
& "$PSScriptRoot\pack.ps1" -WithData:$WithData
if ($LASTEXITCODE -ne 0) { exit 1 }

Step "Uploading to the server (enter the server's root password; nothing shows while typing)"
scp -o StrictHostKeyChecking=accept-new "$root\site.tgz" "$PSScriptRoot\setup-server.sh" "root@${Ip}:/root/"
if ($LASTEXITCODE -ne 0) { Write-Host "Upload failed. Check the IP and password." -ForegroundColor Red; exit 1 }

Step "Running setup on the server (enter the root password again)"
ssh -t -o StrictHostKeyChecking=accept-new "root@$Ip" "sed -i 's/\r$//' /root/setup-server.sh && bash /root/setup-server.sh $Domain"
if ($LASTEXITCODE -ne 0) { Write-Host "Setup reported a problem - read the messages above." -ForegroundColor Red; exit 1 }

Remove-Item "$root\site.tgz" -Confirm:$false -ErrorAction SilentlyContinue
Write-Host ""
Write-Host "All done. Open https://$Domain and https://$Domain/admin" -ForegroundColor Green
