# NEON WHALE — Chạy 24/7 với tên miền FREE

## 1. URL public đang chạy (HTTPS miễn phí)
```
https://dating-quantitative-denied-sensor.trycloudflare.com
```
- Trang chủ: `/` · Dashboard: `/dashboard` · Admin: `/admin`
- API: `/v1/chat/completions` (key `aigiare_sk_...`)

> URL `trycloudflare.com` là **tạm thời** — đổi mỗi khi khởi động lại tunnel.
> Muốn tên miền **cố định, đẹp** → xem mục 3.

## 2. Tự chạy 24/7 (khi máy bật)
```powershell
cd "D:\API key\neonwhale"
powershell -ExecutionPolicy Bypass -File start-247.ps1
```
Script sẽ:
1. Bật `node server.js` (port 3000) nếu chưa chạy
2. Bật `cloudflared tunnel --url http://localhost:3000` (HTTPS free)
3. In URL public mới nhất + lưu vào `public_url.txt`

**Tự chạy khi đăng nhập Windows:** nhấn `Win + R` → `shell:startup` → tạo shortcut tới:
```
powershell.exe -ExecutionPolicy Bypass -WindowStyle Hidden -File "D:\API key\neonwhale\start-247.ps1"
```
Máy phải **bật + có mạng** thì web mới online (laptop không phải VPS).

## 3. Tên miền đẹp FREE (subdomain cố định) — chọn 1 trong 2 cách

### Cách A — US.KG (nhanh, đẹp, free vĩnh viễn, có DNS đầy đủ)
1. Vào https://nic.us.kg → đăng nhập GitHub → đăng ký ví dụ: `aigiare.us.kg` hoặc `aigia.re.us.kg`
2. Trong trang quản lý DNS của US.KG → thêm bản ghi:
   - Type: **CNAME** · Name: `@` (hoặc `api`) · Target: URL tunnel hiện tại (bỏ `https://`)
3. Xong — `https://aigiare.us.kg` trỏ về web.

### Cách B — DuckDNS (nhanh nhất, 1 phút, API cập nhật IP tự động)
1. Vào https://www.duckdns.org → login Google/GitHub → tạo tên: `aigiare`
   → được `aigiare.duckdns.org`
2. Lấy token ở trang chủ DuckDNS → gọi API trỏ tunnel (hoặc IP public):
   ```
   https://www.duckdns.org/update?domains=aigiare&token=<TOKEN>&ip=
   ```
3. Hoặc dùng **Cloudflare Named Tunnel** (miễn phí, ổn định nhất, cần tài khoản Cloudflare + domain):
   ```
   cloudflared tunnel login
   cloudflared tunnel create neonwhale
   cloudflared tunnel route dns neonwhale aigiare.duckdns.org
   cloudflared tunnel run neonwhale
   ```

### Cách C — is-a.dev / eu.org (đẹp kiểu dev: `aigiare.is-a.dev`)
- is-a.dev: fork repo `is-a-dev/register`, thêm file `aigiare.json` (CNAME → URL tunnel), mở Pull Request.
- eu.org: form tại nic.eu.org (duyệt vài ngày).

## 4. Vì sao nên dùng Cloudflare Tunnel (đang chạy)
- Miễn phí, **HTTPS tự động**, không cần mở port router, không cần VPS
- Không cần IP tĩnh
- Server chỉ bind nội bộ `localhost:3000` — an toàn hơn

## 5. Nếu có VPS / muốn tên miền thật (khuyến nghị thử)
Các đuôi `.aigiare` còn trống (kiểm tra RDAP): `aigiare.io`, `aigiare.dev`, `aigiare.app`, `aigiare.ai`
`aigiare.pro`, `aigiare.vip`, `aigiare.live`, `aigiare.link`, `aigiare.run`, `aigiare.page`, `aigiare.asia`
Đã bị chiếm: `aigiare.com`, `.net`, `.vn`, `.gg`, `.store`, `.top`

## 6. Ghi chú triển khai thật
- `.env`: đặt `MEOAI_API_KEY` thật, `DEMO_MODE=0`, `GOOGLE_CLIENT_ID/SECRET` thật
- Nginx (nếu VPS): `proxy_buffering off; proxy_cache off; add_header X-Accel-Buffering no; proxy_read_timeout 300s;`
- Webhook nạp tiền SePay: `https://<domain>/api/webhook/sepay` + header `Authorization: Apikey <WEBHOOK_SECRET>`
