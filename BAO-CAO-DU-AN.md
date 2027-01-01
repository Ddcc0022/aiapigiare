# BÁO CÁO DỰ ÁN — AIApiGiare (NeonWhale Reseller Gateway)

> Tài liệu bàn giao cho AI khác / lập trình viên tiếp nhận dự án.
> Cập nhật: 2026-01-02 · Production: **https://aiapigiare.pages.dev**
> Repo: **https://github.com/Ddcc0022/aiapigiare** (branch `master`)

---

## 1. TỔNG QUAN

**AIApiGiare** là một **API Gateway trung gian (reseller)**: khách hàng đăng ký trên web, nhận API key thương hiệu dạng `aigiare_sk_<32 hex>`, gọi tới
`https://aiapigiare.pages.dev/v1/chat/completions`; backend **tráo key** sang key gốc của tổng kho **meoai.top**
(`MEOAI_API_KEY` giấu trong secret), gọi upstream thật, rồi trả kết quả + tính tiền khách bằng **giá VNĐ = ×2 giá meoai**.

- Nền tảng: **Cloudflare Pages + Pages Functions** (runtime Workers V8) — chạy 24/7, không sleep, không phụ thuộc máy cá nhân.
- Database: **Cloudflare KV** (1 namespace `aiapigiare-kv`) — không phải SQL. Lớp truy cập: `worker/src/kvstore.js`.
- Frontend: HTML/CSS/JS thuần (không build), theme "Terminal Amber" (nền tối than chì + cam hổ phách + cyan, monospace-first).
- Auth: email + mật khẩu (PBKDF2-SHA256, JWT HS256 cookie `nw_session`) **và** Google OAuth 2.0 (Authorization Code) — đã cấu hình thật.
- Ngôn ngữ UI: tiếng Việt. Đơn vị tiền: **VND, số nguyên, hậu tố `đ`** (vd `9.945đ`).

### Kiến trúc luồng chính

```
[Khách / App / Tool]
   │  Authorization: Bearer aigiare_sk_xxxx
   ▼
[Cloudflare Pages Functions  aiapigiare.pages.dev]
   ├─ /v1/chat/completions  (worker/src/index.js → chatCompletions)
   │     1. tìm key: KV "kv:<key_value>" → id → KV "k:<id>"
   │     2. checks: status active · user active · hạn sử dụng · RPM · số dư · budget tháng
   │     3. TRÁO KEY: Authorization: Bearer <MEOAI_API_KEY> → https://api.meoai.top/v1/chat/completions
   │     4. stream (SSE) hoặc json → trả nguyên văn cho khách
   │     5. recordUsage(): tính cost VND theo bảng giá web → trừ ví user → append "logs" (KV)
   ▼
[meoai.top upstream]   (trừ tiền thật vào key MEOAI_API_KEY)
```

---

## 2. TRẠNG THÁI HIỆN TẠI (production)

| Hạng mục | Giá trị |
|---|---|
| URL	web | https://aiapigiare.pages.dev |
| API base | `https://aiapigiare.pages.dev/v1` |
| Cloudflare Account ID | `f721f101731b60b16e83520d47f00b8d` |
| Pages project | `aiapigiare` (Pages Functions + static) |
| KV namespace | tên `aiapigiare-kv`, id `fba73837b8754bf79bf93f72a9b1198b`, binding **`KV`** |
| Secrets (Pages production) | `MEOAI_API_KEY`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` |
| Vars (wrangler.jsonc) | `MEOAI_BASE_URL=https://api.meoai.top/v1`, `MARKUP_MULTIPLIER=2.0`, `MIN_BALANCE_VND=500`, `KEY_PREFIX=aigiare_sk_`, `USD_RATE=26000`, `DEMO_MODE=0`, `PUBLIC_BASE_URL`, `GOOGLE_REDIRECT_URI`, `BANK_*`, `ADMIN_EMAIL` |
| Google OAuth Client | Client ID `190612131176-e569e0frpu8kha6enu6d9h9n2ov4f68c.apps.googleusercontent.com`, redirect URI `https://aiapigiare.pages.dev/api/auth/google/callback`; Google Cloud project `aiapigiare` |
| Admin mặc định | `demo@neonwhale.dev` / `demo1234` (role admin, uid 3) |
| User thật | `nmnghia3011@gmail.com` (uid 10, role user) — key hiện tại `aigiare_sk_0f7f3ae4248be26d8e378943d3184964` (id 22, tên "Key mới") |
| Nguồn meoai model/pricing | `https://meoai.top/api/public/models` (6 model, giá USD+VND), `https://api.meoai.top/v1/models` (cần Bearer) |

> ⚠️ File `.env`, `data.sqlite`, `_*.json` **không** nằm trong repo (gitignore). Secret không được commit.

---

## 3. CẤU TRÚC THƯ MỤC

```
D:\API key\neonwhale\  (repo gốc)
├─ worker/
│  ├─ src/
│  │  ├─ index.js        ← TOÀN BỘ BACKEND (Pages Functions fetch handler), ~55KB
│  │  └─ kvstore.js      ← Lớp DB trên KV (index array, get/put/del/list)
│  └─ migrations/        ← SQL D1 (dự phòng, hiện KHÔNG dùng vì dùng KV)
│     ├─ 0001_schema.sql
│     └─ 0002_seed_models.sql
├─ functions/            ← Pages Functions entry (gọi vào worker/src/index.js)
│  ├─ api/[[path]].js    ← bọc mọi /api/*
│  ├─ v1/[[path]].js     ← bọc mọi /v1/*
│  └─ health.js          ← /health
├─ index.html            ← Trang chủ (landing): hero, thông số, leaderboard, playground, pricing, models, variants, footer
├─ login.html / register.html  ← Đăng nhập / Đăng ký (Gmail+password và Google)
├─ guide.html / contact.html
├─ dashboard.html        ← Bảng điều khiển khách hàng (10 tab)
├─ admin.html            ← Trang quản trị (7 tab)
├─ style.css             ← CSS chính (landing + shared) theme Terminal Amber
├─ auth.css / subpage.css / dashboard.css / admin.css
├─ app.js                ← JS landing (code typing hero, leaderboard, playground, models động từ /api/models)
├─ auth.js               ← JS login/register
├─ dashboard.js          ← JS dashboard (overview, keys, topup, logs, docs, models, profile, settings, chat, giftcode)
├─ admin.js              ← JS admin
├─ wrangler.jsonc        ← Config Cloudflare Pages hiện tại (KV binding + vars)  ← FILE QUAN TRỌNG
├─ wrangler.worker.jsonc ← Config worker riêng (cũ, không dùng để deploy pages)
├─ render.yaml, Dockerfile, Dockerfile.hf ← phương án PaaS dự phòng (Render / HuggingFace) — chưa dùng
├─ server.js, db.js      ← Bản backend Node.js + SQLite (sql.js) chạy local (dự phòng, KHÔNG phải bản production)
├─ setup-google-oauth.ps1, deploy-worker.ps1, start-247.ps1 ← script tiện ích
├─ HUONG-DAN-*.md        ← Hướng dẫn OAuth / 24-7
└─ models_seed.json, meoai_models.json ← dữ liệu 6 model lấy từ meoai.top
```

**Lưu ý kiến trúc**: có **2 bản backend**:
- **Bản PRODUCTION**: `worker/src/index.js` + `worker/src/kvstore.js` (KV, chạy trên Cloudflare Pages Functions qua `functions/*`).
- **Bản LOCAL dự phòng**: `server.js` + `db.js` (Node + sqlite sql.js) — không còn dùng nhưng vẫn giữ.
Chỉnh sửa production phải sửa trong `worker/src/`.

---

## 4. DATABASE (Cloudflare KV) — CẤU TRÚC KEY

KV là key-value. Quy ước key (xem `kvstore.js`):

| Key | Kiểu | Nội dung |
|---|---|---|
| `seq` | JSON | `{ "u": n, "k": n, "log": n, "tx": n, "c": n, "sess": n }` bộ đếm ID |
| `idx_users` | JSON array | `[id,...]` danh sách user (THAY cho KV.list) |
| `idx_keys` | JSON array | `[id,...]` danh sách key |
| `idx_chats` | JSON array | `[id,...]` chat |
| `u:<id>` | JSON | User: `{id,email,name,password_hash,balance_vnd,role,default_model,status,created_at,avatar?}` |
| `email:<email lowercase>` | number | id của user |
| `k:<id>` | JSON | API key: `{id,user_id,name,key_value,status,rpm_limit,budget_limit_vnd,expires_enabled,expires_at,created_at}` |
| `kv:<key_value>` | number | id của key (máppa từ chuỗi key sang id) |
| `logs` | JSON array | Nhật ký usage: `{id,user_id,api_key_id,model,input_tokens,output_tokens,cache_tokens,cost_vnd,status,ttft_ms,created_at}` (ring buffer 5000) |
| `txs` | JSON array | Giao dịch nạp: `{id,tx_ref,user_id,amount_vnd,description,created_at}` |
| `sessions` | JSON array | `{id,user_id,jti,user_agent,ip,created_at,expires_at}` |
| `giftcodes` | JSON array | `{id,code,amount_vnd,max_uses,used_count,active,created_at}` |
| `redemptions` | JSON array | `{code,user_id,amount_vnd,created_at}` |
| `models` | JSON array | Bảng giá model (XEM MỤC 5) |
| `c:<id>` | JSON | Chat playground: `{id,user_id,title,messages,[...],created_at,updated_at}` |
| `seeded` | string | cờ `"1"` đã seed |
| `rl:k<keyid>` | JSON | bộ đếm RPM: `{t, c}` (TTL 120s) |

**BẪY QUAN TRỌNG**: `KV.list()` có **eventual consistency (trễ tới ~60s)** → KHÔNG dùng để liệt kê. Phải dùng `idx_*` array. Nếu thêm loại đối tượng mới cần list → phải thêm index array.
Xoá object phải xoá cả bản ghi chính + bản ghi phụ (`kv:`/`email:`) + khỏi `idx_*`.

---

## 5. MODEL & BẢNG GIÁ (VND = ×2 meoai)

Giá lưu trong `models` KV (JSON array) — trường `input_cost_usd`, `output_cost_usd`, `cache_cost_usd` **thực chất là VND/1M token** (tên giữ để tương thích).

| Model ID | Tên | in/1M | out/1M | cache/1M | ctx/max |
|---|---|---|---|---|---|
| `deepseek/deepseek-v4.1-flash-1214` | DeepSeek-V4.1-Flash-1214 | 188đ | 660đ | 8đ | 1M/64K |
| `deepseek/deepseek-v4.1-flash-1214-jb` | ...-1214 JB | 188đ | 660đ | 8đ | 1M/64K |
| `deepseek/deepseek-v4.1-flash-1017` | DeepSeek-V4.1-Flash-1017 | 188đ | 660đ | 8đ | 1M/64K |
| `deepseek/deepseek-v4.1-flash-1017-jb` | ...-1017 JB | 188đ | 660đ | 8đ | 1M/64K |
| `z-ai/glm-5.3-flash` | GLM-5.3-Flash | 108đ | 370đ | 22đ | 1M/64K |
| `z-ai/glm-5.3-flash-jb` | GLM-5.3-Flash JB | 108đ | 370đ | 22đ | 1M/64K |

- Giá meoai gốc (USD): DS 0.003701 / 0.012992 / 0.000157 · GLM 0.002126 / 0.007283 / 0.000433 (≈ VND meoai 94/330/4 · 54/185/11) → web ×2.
- **Công thức tính**: `costVnd = ((in - cache)*giá_in + cache*giá_cache + out*giá_out)/1_000_000`, tối thiểu **1đ/request** (`MIN_REQ_VND`).
- `coding_avg_per_1m` = 0.83*cache + 0.15*input + 0.02*output → DS ≈ **48.04đ/1M**, GLM ≈ 41.86đ → **10.000đ ≈ 208M token** (câu marketing trên landing).
- `/api/models` trả: `id, name, input_per_1m, output_per_1m, cache_per_1m, currency:"VND", context_window, max_out, variant, tag, description, provider, coding_avg_per_1m`; endpoint có **Cache API 60s** (xoá cache khi admin PATCH model).

---

## 6. DANH SÁCH ENDPOINT (worker/src/index.js)

### 6.1 Gateway công khai
| Method | Path | Ghi chú |
|---|---|---|
| GET | `/health` | `{ok,service,edge,db:"kv",ts}` |
| GET | `/v1/models` | cần Bearer key khách |
| POST | `/v1/chat/completions` | **Lõi**: auth key → checks → tráo key → proxy meoai (stream SSE + non-stream) → trừ ví + log |

**Checks trong `/v1/chat/completions` (thứ tự)**: key tồn tại (401) → `status=active` (403) → `expires_enabled && now>expires_at` (403 `key_expired`) → `rpm_limit` vượt → 429 `rate_limit` → user active (403) → `balance_vnd < MIN_BALANCE_VND` (402 `insufficient_balance`) → `budget_limit_vnd` (spent tháng của key) → 429 `budget_exceeded`.
Stream: chèn `stream_options:{include_usage:true}` gửi meoai; bóc `usage` ở chunk cuối; `env.ctx.waitUntil(recordUsage(...))`.
Chuẩn lỗi: `{ "error": { "message": "...", "type": "..." } }`.

### 6.2 Auth
`POST /api/auth/register` · `POST /api/auth/login` · `POST /api/auth/logout` · `GET /api/auth/session`
`GET /api/auth/google/status` · `GET /api/auth/google` (redirect accounts.google.com, prompt=select_account) · `GET /api/auth/google/callback` (đổi code → userinfo → tạo/đăng nhập user → tự tạo API key mặc định → cookie → redirect `/dashboard`)

### 6.3 User
`GET/PATCH /api/me` · `GET /api/me/profile` · `POST /api/me/password` · `GET /api/me/sessions` · `DELETE /api/me/sessions/:id`
`GET /api/keys` · `POST /api/keys/create` (body: `name, rpm_limit, budget_limit_vnd, expires_enabled, expires_at`) · `PATCH /api/keys/:id` (name/status/rpm/budget/expires) · `DELETE /api/keys/:id`
`GET /api/overview` (user, kpi, series 14 ngày, byModel, recent, keys kèm `spent_month_vnd`)
`GET /api/requests?page&limit&model` · `/api/chats` CRUD · `POST /api/playground`
`GET /api/billing/info` · `GET /api/billing/invoices` · `GET /api/billing/qr?amount` · `POST /api/webhook/sepay` (header `Authorization: Apikey <WEBHOOK_SECRET>`, bóc `NAP <user_id>`, chống trùng `tx_ref`) · `POST /api/giftcodes/redeem` · `GET /api/giftcodes/history`

### 6.4 Admin (role=admin, `requireAdmin`)
`GET /api/admin/stats` · `GET /api/admin/users?q=` · `POST /api/admin/users/:id/balance` `{amount_vnd}` · `POST /api/admin/users/:id/create-key` · `PATCH /api/admin/users/:id` (status/role) · `DELETE /api/admin/users/:id` (xoá user+keys+chats+sessions) · `GET /api/admin/keys` · `DELETE /api/admin/keys/:id` · `GET /api/admin/usage?page&limit` · `GET /api/admin/transactions` · `GET/POST/PATCH/DELETE /api/admin/giftcodes[/:id]` · `GET/POST/PATCH /api/admin/models[/:id]`

---

## 7. FRONTEND — 6 LUỒNG CHÍNH

### 7.1 Landing (`index.html` + `app.js`)
Hero code typing cURL/Python/Node, spec grid 6 model, leaderboard (5 tab sort), playground mô phỏng, quickstart, pricing (3 cột Input/Output/Cache), bảng models **động** nạp từ `/api/models` (seg filter theo model, search, "Thử model"), variants 6 card, footer 6 link model. Header session-aware (dropdown user + số dư đ + link Admin nếu role admin).
⚠️ Trong `index.html` vẫn còn **nội dung tĩnh** bảng giá/spec để render trước khi JS chạy — phải giữ đồng bộ với API.

### 7.2 Auth (`login.html`, `register.html`, `auth.js`)
Form Gmail + mật khẩu (register yêu cầu `@gmail.com` nếu `GMAIL_ONLY=1`, mật khẩu ≥ 6), nút Google (`/api/auth/google`), link qua lại login↔register. Không Turnstile.

### 7.3 Dashboard khách hàng (`dashboard.html` + `dashboard.js`) — 10 tab
`overview` (KPI 4 card, chart SVG 14 ngày, breakdown model, recent) · `playground` (chat + system prompt + history) · `keys` · `topup` (VietQR + giftcode) · `giftcode` · `logs` (phân trang, filter model) · `models` (bảng giá + calculator chi phí) · `docs` (code cURL/Python/Node động) · `profile` (đổi tên/mật khẩu, sessions) · `settings`.
Boot: 1 request `/api/overview` (không gọi session riêng), rồi `loadModels()` song song.

**Tab Keys (đã làm lại theo yêu cầu):**
- Form "Tạo API Key mới": Tên, **Giới hạn tốc độ (RPM)**, **Giới hạn chi tiêu hàng tháng (đ)**, **Ngày hết hạn** + checkbox **Bật hạn** (input date chỉ mở khi tick).
- Tạo xong: hiện khung vàng "Key đã tạo:" full chuỗi + nút Copy; tự copy clipboard; render bảng ngay.
- Bảng: `Tên · API Key (mask + Xem/Ẩn + Copy) · Đã dùng / Tối đa (spent_month_vnd / budget_limit_vnd + thanh %) · RPM (∞ nếu 0) · Hết hạn · Ngày tạo · Trạng thái · Thao tác (Sửa/Tắt-Bật/Xoá)`.
- Nút **Sửa** dùng `prompt()` lần lượt đổi name → RPM → budget → ngày hết hạn.
- Search theo tên/key. Chỉ giữ form tạo + list (không có chữ chú thích nhỏ).

### 7.4 Admin (`admin.html` + `admin.js`) — 7 tab
`stats` (KPI toàn hệ thống, chart, top user) · `users` (search, cộng/trừ số dư, khóa/mở, đổi role, xoá) · `keys` · `usage` · `transactions` · `giftcodes` · `models` (sửa giá in/out/cache, bật/tắt, thêm).

### 7.5 Guide / Contact: trang tĩnh hướng dẫn + hỗ trợ.

### 7.6 Theme/CSS
`style.css`: `:root` variables (--bg #0b0d10, --amber #ffb020, --cyan #3ee6d0, --pink, --violet, --green, --red…), class chung: `.wrap .btn .btn-dark .btn-outline .btn-sm .panel .data-table .table-scroll .tag .status-badge .toast .kv-row .field .input .mono .muted` … Dashboard/admin dùng thêm class riêng trong `dashboard.css`/`admin.css`.

---

## 8. CÁCH LÀM VIỆC & TRIỂN KHAI (rất quan trọng khi bàn giao)

### 8.1 Deploy Cloudflare Pages (từ máy Windows, đã setup)
```powershell
$env:CLOUDFLARE_API_TOKEN = "cfut_..."        # token account Ddcc0022/nmnghia3011 — phải xin lại khi token hết hạn
cd "D:\API key\neonwhale"
npx --yes wrangler@4 pages deploy --branch=main
```
- `wrangler.jsonc` hiện là **Pages config**: `pages_build_output_dir: "./"`, `kv_namespaces` binding `KV`, `compatibility_flags:["nodejs_compat"]`, `vars` (DEMO_MODE=0 …).
- Secret (không nằm trong file): `npx wrangler@4 pages secret put MEOAI_API_KEY --project-name aiapigiare` (tương tự GOOGLE_CLIENT_ID/SECRET) — **lưu ý: sau khi `secret put` phải deploy lại** để function thấy secret mới.
- Ghi chú: `pages deploy` upload **mọi file ở thư mục gốc** (kể cả `node_modules` nếu có — tránh để node_modules trong thư mục khi deploy vì nặng; có thể deploy từ thư mục sạch chỉ gồm file web + functions).
- Tên miền: `aiapigiare.pages.dev` (production branch `main`). Muốn custom domain (ví dụ `aiapigiare.us.kg`) cần thêm trong Pages project hoặc CNAME.

### 8.2 Cập nhật secret/kv Bằng REST API (không cần wrangler)
- KV đọc/ghi: `https://api.cloudflare.com/client/v4/accounts/<ACC>/storage/kv/namespaces/<KV_ID>/values/<key>` (PUT body text, header Authorization Bearer token).
- Lưu ý: ghi trực tiếp KV qua REST **không hiệu lực ngay cho worker** trong vài giây (eventual), và **không có metadata** — an toàn nhất là tạo/sửa qua API app (sẽ đồng bộ index + `kv:` mapping).

### 8.3 Token/credential hiện có (đã dùng, cần xin lại nếu hết hạn)
- Cloudflare API token: `<CF_API_TOKEN — xem ở Pages secret / chat, KHÔNG commit>` (User API Token, scope Workers/Pages/KV; **KHÔNG có quyền D1** → đã chuyển sang KV). Token này nằm trong lịch sử chat — coi là lộ, nên tạo token mới khi bàn giao.
- MEOAI_API_KEY: `<MEOAI_API_KEY — nằm ở Cloudflare Pages secret, KHÔNG commit>` — key gốc meoai.top (secret Pages đã set; **giữ kín**).
- GitHub: account `Ddcc0022` (gh CLI logged in), repo `Ddcc0022/aiapigiare` (public).
- Google OAuth: Client ID `190612131176-e569e0frpu8kha6enu6d9h9n2ov4f68c.apps.googleusercontent.com`; secret `<GOOGLE_CLIENT_SECRET — Pages secret>` (đã set Pages secret).
- Webhook secret: env `WEBHOOK_SECRET` (đặt khi dùng webhook SePay; hiện đang trống → webhook không bắt secret).

### 8.4 Build / test nhanh
- Syntax: `node --check worker/src/index.js worker/src/kvstore.js dashboard.js app.js admin.js auth.js`
- Test API production: login → `/api/overview`, `/api/keys`, `POST /v1/chat/completions` bằng key `aigiare_sk_...` (xem `curl` mẫu ở mục 9).
- **CẬP NHẬT**: khi sửa `index.js`, luôn `node --check`, deploy, chờ ~15s rồi test lại. Cache `/api/models` 60s → sau khi đổi giá model phải xoá cache (admin models PATCH đã gọi `caches.default.delete`).

---

## 9. VÍ DỤ GỌI API (khách)

```bash
curl https://aiapigiare.pages.dev/v1/chat/completions \
  -H "Authorization: Bearer aigiare_sk_XXXXXXXX" \
  -H "Content-Type: application/json" \
  -d '{"model":"deepseek/deepseek-v4.1-flash-1214","messages":[{"role":"user","content":"Xin chào"}],"stream":true}'
```
SDK OpenAI: `base_url="https://aiapigiare.pages.dev/v1"`, `api_key="aigiare_sk_..."`, model ở trên.
Stream SSE: proxy nguyên văn từ meoai; chunk cuối có `usage` (nhờ `include_usage:true`).

Webhook nạp tiền SePay: `POST /api/webhook/sepay` header `Authorization: Apikey <WEBHOOK_SECRET>` body `{"referenceCode":"...","transferAmount":50000,"content":"NAP <user_id>"}` → cộng ví, chống trùng theo `tx_ref`.

---

## 10. CÁC LỖI/BẪY THƯỜNG GẶP (khi tiếp tục phát triển)

1. **KV.list eventual** → luôn dùng `idx_*` (xem mục 4). `listUsers/listKeys/listChats` đã có fallback list nhưng chỉ để migrate.
2. **Chỉnh sửa trực tiếp KV bằng REST** dễ làm "mất key" (thiếu `kv:` hoặc `idx_keys`) → luôn tạo qua API `/api/keys/create` hoặc admin `create-key`.
3. `seq` (bộ đếm ID) không tự tính object chèn tay → **tránh chèn id tay** (gây trùng id).
4. `nextId` không nguyên tử: KV `get`+`put` có thể trùng ID khi 2 request đồng thời (hiếm). Nếu cần chuẩn → dùng D1/DO hoặc cơ chế khác.
5. `getUser(req, env, db, C)` đọc JWT cookie `nw_session` hoặc `Authorization: Bearer <token>`; không có user → route rơi xuống `{error:"Not found"}` 404 (không phải 401).
6. **Trừ tiền**: `recordUsage()` gọi sau khi trả response (stream: sau khi `controller.close()`), nên số dư trong DB có thể trễ vài trăm ms; lỗi ghi có thể bị nuốt (`.catch(()=>{})`).
7. Stream: khi upstream lỗi giữa chừng không deduct → chấp nhận.
8. `expires_at` so sánh `new Date(k.expires_at)` — lưu dạng `YYYY-MM-DD` → hết hạn từ 00:00 UTC ngày đó.
9. `rpm_limit`: bộ đếm `rl:k<keyid>` theo cửa sổ trượt 60s **cố định theo thời điểm request đầu** (không phải sliding window).
10. **DEMO_MODE**: `1` → trả nội dung mô phỏng, vẫn trừ ví/log; `0` (hiện tại) → gọi meoai thật. Biến trong `wrangler.jsonc` vars.
11. Token Cloudflare hiện tại không có quyền D1 → nếu muốn dùng D1 phải xin token có `Workers D1: Edit` (migration SQL đã có sẵn trong `worker/migrations/`, không dùng).
12. Bản `server.js` + `db.js` là Node/SQLite local — không đồng bộ với bản KV. **Đừng sửa nhầm file**.
13. Gmail-only: env `GMAIL_ONLY` (0 hiện tại) — bật "1" sẽ chặn mọi email không phải @gmail.com (cả register + login).
14. `idx_users`/`idx_keys` là JSON array ghi đè cả mảng mỗi lần add/remove → nếu mất đồng bộ phải sửa tay qua KV REST (như đã làm với `[3,4,10]`).
15. Ngày giờ `created_at` lưu `YYYY-MM-DD HH:MM:SS` (UTC, `toISOString` cắt gọn) — code so sánh chuỗi `startsWith("YYYY-MM")` cho tháng.

---

## 11. VIỆC CÒN LẠI / GỢI Ý CẢI TIẾN

- [ ] **Biểu đồ "lấy từ meoai"**: hiện chart dashboard dựng từ logs của web (14 ngày). Muốn lấy số liệu thật bên meoai cần API/token của meoai.top (chưa có).
- [ ] **Tên miền**: `aiapigiare.pages.dev` → muốn `aiapigiare.<tld>` (đang trống: .io .dev .app .ai .me .to .sh .so .page .run .vip; hoặc free subdomain us.kg/duckdns/eu.org — is-a.dev đã bị lấy).
- [ ] Token Cloudflare có quyền D1 (tuỳ chọn).
- [ ] Webhook SePay: đặt `WEBHOOK_SECRET` + bank info; test 1 giao dịch.
- [ ] `DEMO_MODE` và `meoai` key: chuyển key mới khi bàn giao.
- [ ] Tối ưu: thêm index cho `logs` nếu data lớn (KV array 5000 record → mỗi lần đọc `logs` là đọc cả 5000 record; ước tính > 25MB có thể vượt KV limit 25MB/key. **Cần chuyển sang D1 hoặc chia key theo tháng** nếu nhiều user).
- [ ] Rate-limit đăng nhập/register (chưa có).
- [ ] `recordUsage` không dùng transaction như bản `server.js`.

---

## 12. THÔNG TIN USERS HIỆN TẠI (sau dọn dẹp)
| id | email | tên | số dư | role |
|---|---|---|---|---|
| 3 | demo@neonwhale.dev | Demo User | 200.000đ | admin |
| 4 | testkv1@gmail.com | Test KV | ~49.988đ | user |
| 10 | nmnghia3011@gmail.com | Minh Nghĩa Nguyễn | 9.945đ | user |

- Key sống: user 10 → id 22 `aigiare_sk_0f7f3ae4248be26d8e378943d3184964`; user 4 → id 4,13,14,18,19,20; admin → id 3.
- Giftcode seed: `NEONWELCOME` 10.000đ (999 lượt) · `NEON50` 50.000đ (50 lượt).

---

## 13. QUICK-START CHO AI/DEV MỚI

1. Clone: `gh repo clone Ddcc0022/aiapigiare` hoặc mở `D:\API key\neonwhale`.
2. Đọc theo thứ tự: `worker/src/index.js` → `worker/src/kvstore.js` → `wrangler.jsonc` → `functions/api/[[path]].js` → `dashboard.js` (phần keys/overview) → `index.html` + `app.js`.
3. Cấu hình: cần `CLOUDFLARE_API_TOKEN` khác (tạo ở dash.cloudflare.com → API Tokens → template Edit Cloudflare Workers + KV).
4. Sửa gì cũng `node --check`, rồi `npx wrangler@4 pages deploy --branch=main`.
5. Nguyên tắc bất biến: `MEOAI_API_KEY` KHÔNG BAO GIỜ xuống frontend; key khách chỉ tồn tại trong KV; giá hiển thị VND số nguyên + `đ`; mọi số tiền là VND không có deximal; tính toán trừ ví chỉ ở `recordUsage()`.

