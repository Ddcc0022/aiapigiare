# ============================================================
# deploy-worker.ps1 — Deploy NeonWhale lên Cloudflare Workers + D1
# Yêu cầu: đã đặt biến môi trường CLOUDFLARE_API_TOKEN
#   $env:CLOUDFLARE_API_TOKEN = "..."   (Cloudflare token có quyền Workers + D1 + DNS)
# Chạy:  powershell -ExecutionPolicy Bypass -File deploy-worker.ps1
# ============================================================
$ErrorActionPreference = "Stop"
$Root = Split-Path -Parent $MyInvocation.MyCommand.Path
Set-Location $Root

function CfgGet($key) {
  $txt = Get-Content (Join-Path $Root "wrangler.jsonc") -Raw
  $m = [regex]::Match($txt, '"' + [regex]::Escape($key) + '"\s*:\s*"([^"]*)"')
  if ($m.Success) { return $m.Groups[1].Value } else { return "" }
}
function CfgSet($key, $val) {
  $p = Join-Path $Root "wrangler.jsonc"
  $txt = Get-Content $p -Raw
  $txt = [regex]::Replace($txt, '(' + [regex]::Escape($key) + '"\s*:\s*")[^"]*(")', "`$1$val`$2")
  Set-Content -Path $p -Value $txt -Encoding UTF8
}

if (-not $env:CLOUDFLARE_API_TOKEN) {
  Write-Host "[X] Thiếu CLOUDFLARE_API_TOKEN. Đặt: `$env:CLOUDFLARE_API_TOKEN='...'"
  exit 1
}

Write-Host "[1/6] Cài wrangler (npx)..."
npx --yes wrangler@4 --version | Out-Null

Write-Host "[2/6] Tạo D1 database aiapigiare-db (nếu chưa có)..."
$dbId = CfgGet "database_id"
if ($dbId -eq "FILL_AFTER_D1_CREATE" -or $dbId -eq "") {
  $out = npx --yes wrangler@4 d1 create aiapigiare-db 2>&1 | Out-String
  Write-Host $out
  $m = [regex]::Match($out, 'database_id\s*[=:]\s*"?([0-9a-f\-]{36})"?')
  if ($m.Success) {
    $dbId = $m.Groups[1].Value
    CfgSet "database_id" $dbId
    Write-Host "[ok] database_id = $dbId"
  } else {
    Write-Host "[!] Không tự parse được database_id. Xem output trên, tự paste vào wrangler.jsonc"
    exit 1
  }
} else { Write-Host "[ok] database_id đã có: $dbId" }

Write-Host "[3/6] Apply migrations (schema + 6 models)..."
npx --yes wrangler@4 d1 migrations apply aiapigiare-db --remote --yes 2>&1 | Out-String | Write-Host

Write-Host "[4/6] Đặt secrets (MEOAI_API_KEY, JWT_SECRET, WEBHOOK_SECRET)..."
if ($env:MEOAI_API_KEY) { $env:MEOAI_API_KEY | npx --yes wrangler@4 secret put MEOAI_API_KEY 2>&1 | Out-String | Write-Host }
if (-not $env:JWT_SECRET) { $env:JWT_SECRET = -join ((48..57) + (65..90) + (97..122) | Get-Random -Count 48 | % { [char]$_ }) }
$env:JWT_SECRET | npx --yes wrangler@4 secret put JWT_SECRET 2>&1 | Out-String | Write-Host
if ($env:WEBHOOK_SECRET) { $env:WEBHOOK_SECRET | npx --yes wrangler@4 secret put WEBHOOK_SECRET 2>&1 | Out-String | Write-Host }

Write-Host "[5/6] Deploy worker..."
npx --yes wrangler@4 deploy 2>&1 | Out-String | Write-Host

Write-Host "[6/6] Xong! Kiểm tra https://aiapigiare.us.kg/health (sau khi DNS trỏ về Cloudflare)"
Write-Host "  Nếu chưa trỏ domain: deploy tạm dùng workers.dev -> xoá 'routes' trong wrangler.jsonc rồi deploy lại."
