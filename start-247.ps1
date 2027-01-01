# ============================================================
# Chạy NeonWhale 24/7: server (port 3000) + Cloudflare Tunnel free
# Dùng:  powershell -ExecutionPolicy Bypass -File start-247.ps1
# ============================================================
$ErrorActionPreference = "Continue"
$Root = Split-Path -Parent $MyInvocation.MyCommand.Path
$LogDir = Join-Path $Root "logs"
New-Item -ItemType Directory -Force -Path $LogDir | Out-Null

# 1) Kiểm tra node
$node = Get-Command node -ErrorAction SilentlyContinue
if (-not $node) { Write-Host "[X] Khong thay node.exe - cai Node.js truoc."; exit 1 }

# 2) Khởi động server nếu chưa chạy
function Test-Port($port) {
  try { $c = New-Object Net.Sockets.TcpClient("127.0.0.1", $port); $c.Close(); return $true } catch { return $false }
}
if (-not (Test-Port 3000)) {
  Write-Host "[+] Khoi dong server NeonWhale tren port 3000..."
  $p = Start-Process -FilePath "node" -ArgumentList "server.js" -WorkingDirectory $Root -WindowStyle Hidden -RedirectStandardOutput (Join-Path $LogDir "server.out.log") -RedirectStandardError (Join-Path $LogDir "server.err.log") -PassThru
  Start-Sleep -Seconds 3
  if (-not (Test-Port 3000)) { Write-Host "[X] Server khong len duoc port 3000"; exit 1 }
  Write-Host "[ok] Server PID $($p.Id)"
} else { Write-Host "[ok] Server da chay san tren port 3000" }

# 3) Khởi động Cloudflare quick tunnel nếu chưa chạy (PORTABLE: tai file cloudflared.exe neu chua co)
$cf = Get-Command cloudflared -ErrorAction SilentlyContinue
$cfPath = if ($cf) { $cf.Source } else {
  $local = Join-Path $Root "tools\cloudflared.exe"
  if (-not (Test-Path $local)) {
    New-Item -ItemType Directory -Force -Path (Split-Path $local) | Out-Null
    Write-Host "[+] Tai cloudflared..."
    Invoke-WebRequest -Uri "https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-windows-amd64.exe" -OutFile $local -UseBasicParsing
  }
  $local
}
$cfLog = Join-Path $LogDir "cloudflared.log"
$tunnelRunning = Get-Process cloudflared -ErrorAction SilentlyContinue
if (-not $tunnelRunning) {
  Write-Host "[+] Khoi dong Cloudflare Tunnel..."
  Start-Process -FilePath $cfPath -ArgumentList "tunnel --url http://localhost:3000 --no-autoupdate --logfile `"$cfLog`" --loglevel info" -WindowStyle Hidden -PassThru | Out-Null
  Start-Sleep -Seconds 8
} else { Write-Host "[ok] cloudflared da chay" }

# 4) In URL HTTPS cong khai
$url = ""
if (Test-Path $cfLog) {
  $m = Select-String -Path $cfLog -Pattern "https://[a-z0-9-]+\.trycloudflare\.com" -AllMatches | Select-Object -Last 1
  if ($m) { $url = ($m.Matches | Select-Object -Last 1).Value }
}
if ($url) {
  Write-Host ""
  Write-Host "=========================================================="
  Write-Host "  WEB 24/7: $url"
  Write-Host "  Dashboard: $url/dashboard     Admin: $url/admin"
  Write-Host "  API: $url/v1/chat/completions"
  Write-Host "=========================================================="
  # luu URL moi nhat
  Set-Content -Path (Join-Path $Root "public_url.txt") -Value $url -Encoding UTF8
} else {
  Write-Host "[!] Chua lay duoc URL tunnel - xem logs\cloudflared.log"
}
