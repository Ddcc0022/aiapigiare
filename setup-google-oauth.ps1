# ============================================================
# setup-google-oauth.ps1 — Bật đăng nhập Google THẬT cho aiapigiare.pages.dev
# Cách chạy sau khi đã có Client ID + Secret từ Google Cloud Console:
#   $env:CLOUDFLARE_API_TOKEN = "cfut_..."
#   .\setup-google-oauth.ps1 -ClientId "xxxx.apps.googleusercontent.com" -ClientSecret "GOCSPX-xxxx"
# ============================================================
param(
  [Parameter(Mandatory=$true)][string]$ClientId,
  [Parameter(Mandatory=$true)][string]$ClientSecret
)
$ErrorActionPreference = "Stop"
Set-Location (Split-Path -Parent $MyInvocation.MyCommand.Path)

if (-not $env:CLOUDFLARE_API_TOKEN) {
  Write-Host "[X] Thiếu CLOUDFLARE_API_TOKEN (đặt: `$env:CLOUDFLARE_API_TOKEN='cfut_...')"
  exit 1
}

Write-Host "[1/4] Set secret GOOGLE_CLIENT_ID ..."
$ClientId | npx --yes wrangler@4 pages secret put GOOGLE_CLIENT_ID --project-name aiapigiare 2>&1 | Select-Object -Last 2

Write-Host "[2/4] Set secret GOOGLE_CLIENT_SECRET ..."
$ClientSecret | npx --yes wrangler@4 pages secret put GOOGLE_CLIENT_SECRET --project-name aiapigiare 2>&1 | Select-Object -Last 2

Write-Host "[3/4] Kiểm tra GOOGLE_REDIRECT_URI trong wrangler.jsonc ..."
$cfg = Get-Content "wrangler.jsonc" -Raw
if ($cfg -notmatch 'GOOGLE_REDIRECT_URI') {
  Write-Host "[!] wrangler.jsonc chưa có GOOGLE_REDIRECT_URI — thêm dòng theo hướng dẫn"
}

Write-Host "[4/4] Deploy lại Pages ..."
npx --yes wrangler@4 pages deploy --branch=main 2>&1 | Select-Object -Last 4

Write-Host ""
Write-Host "Xong! Test: https://aiapigiare.pages.dev/api/auth/google/status  =>  {\"configured\":true}"
Write-Host "Bấm nút 'Đăng nhập bằng Google' sẽ mở accounts.google.com để chọn tài khoản."
