# Bật đăng nhập Google THẬT (tab chọn tài khoản Google)

Hiện tại nút "Đăng nhập bằng Google" chưa có `GOOGLE_CLIENT_ID` nên web báo lỗi
"Chưa cấu hình đăng nhập Google". Để bấm vào mở bảng chọn tài khoản Google thật:

## Bước 1 — Tạo OAuth Client ID (Google Cloud Console — miễn phí, ~3 phút)
1. Vào https://console.cloud.google.com/ → chọn/tạo project (VD: `aiapigiare`).
2. Menu trái: **APIs & Services → OAuth consent screen**
   - User type: **External** → Create
   - App name: `AIApiGiare` · User support email: email của bạn · Developer contact: email của bạn → Save
   - **Publishing status**: bấm **Publish app** (nếu để "Testing" chỉ email test mới login được)
3. **APIs & Services → Credentials → + Create Credentials → OAuth client ID**
   - Application type: **Web application**
   - Name: `aiapigiare-web`
   - **Authorized redirect URIs** → Add URI:
     ```
     https://aiapigiare.pages.dev/api/auth/google/callback
     ```
   - Create → copy **Client ID** và **Client Secret**

## Bước 2 — Gửi cho mình
Dán vào chat:
```
GOOGLE_CLIENT_ID=...apps.googleusercontent.com
GOOGLE_CLIENT_SECRET=GOCSPX-...
```
(mình sẽ `wrangler pages secret put` lên Cloudflare — không lưu vào code)

## Hoặc bạn tự chạy
```powershell
cd "D:\API key\neonwhale"
$env:CLOUDFLARE_API_TOKEN = "<token>"
"<CLIENT_ID>" | npx wrangler@4 pages secret put GOOGLE_CLIENT_ID --project-name aiapigiare
"<CLIENT_SECRET>" | npx wrangler@4 pages secret put GOOGLE_CLIENT_SECRET --project-name aiapigiare
```
Sau đó deploy lại (hoặc deploy đã tự đọc secret mới).

## Kết quả sau khi có Client ID
- Bấm **Đăng nhập bằng Google** → mở trang `accounts.google.com` cho chọn tài khoản → quay về `/dashboard`
- Lần đầu đăng nhập = tự tạo tài khoản + tự tạo API key `aigiare_sk_...`
