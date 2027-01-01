// ============================================================
// server.js — Neon Whale API Reseller (cơ chế tráo key)
// Theo đặc tả: MEOAI_API_KEY (key gốc duy nhất) tráo vào header
// khi khách gọi bằng key thương hiệu aigiare_sk_...
// ============================================================
require("dotenv").config();
const path = require("path");
const crypto = require("crypto");
const fs = require("fs");
const express = require("express");
const helmet = require("helmet");
const rateLimit = require("express-rate-limit");
// .env chỉ đọc nếu tồn tại (khi deploy PaaS sẽ dùng Environment Variables)
if (fs.existsSync(path.join(__dirname, ".env"))) require("dotenv").config();
const { ready: dbReady, MODEL_PRICING, hashPassword, verifyPassword } = require("./db");
let db = null; // gán sau khi sql.js wasm khởi tạo xong (bên dưới, trước app.listen)

const app = express();
app.set("trust proxy", 1); // chạy sau Render/Cloudflare tunnel
app.disable("x-powered-by");
app.use(helmet({ contentSecurityPolicy: false, crossOriginResourcePolicy: false }));
app.use(express.json({ limit: "4mb" }));
// Webhook SePay cần raw body? Không cần — dùng JSON bình thường.

const CFG = {
  PORT: Number(process.env.PORT || 3000),
  MEOAI_API_KEY: process.env.MEOAI_API_KEY || "",
  MEOAI_BASE_URL: (process.env.MEOAI_BASE_URL || "https://api.aigiare.com/v1").replace(/\/+$/, ""),
  MARKUP: Number(process.env.MARKUP_MULTIPLIER || 2.0),
  MIN_BALANCE_VND: Number(process.env.MIN_BALANCE_VND || 500),
  WEBHOOK_SECRET: process.env.WEBHOOK_SECRET || "",
  JWT_SECRET: process.env.JWT_SECRET || "dev_secret",
  KEY_PREFIX: process.env.KEY_PREFIX || "aigiare_sk_",
  USD_RATE: Number(process.env.USD_RATE || 26000),
  BANK_ID: process.env.BANK_ID || "970416",
  BANK_ACCOUNT: process.env.BANK_ACCOUNT || "21616047",
  BANK_NAME: process.env.BANK_NAME || "ACB",
  ACCOUNT_NAME: process.env.ACCOUNT_NAME || "NEON WHALE API",
  DEMO_MODE: process.env.DEMO_MODE !== "0",
  // P_in/P_out tối thiểu cho 1 request (USD) -> quy ra VND bằng USD_RATE
  MIN_REQ_USD: Number(process.env.MIN_REQ_USD || 0.0001),
  // Google OAuth
  GOOGLE_CLIENT_ID: process.env.GOOGLE_CLIENT_ID || "",
  GOOGLE_CLIENT_SECRET: process.env.GOOGLE_CLIENT_SECRET || "",
  GOOGLE_REDIRECT_URI: process.env.GOOGLE_REDIRECT_URI || "http://localhost:3000/api/auth/google/callback",
  PUBLIC_BASE_URL: process.env.PUBLIC_BASE_URL || "http://localhost:3000",
  GMAIL_ONLY: process.env.GMAIL_ONLY === "1",
  ADMIN_EMAIL: process.env.ADMIN_EMAIL || "demo@neonwhale.dev",
};

// ---------- Dùng chung: chống dùng code OAuth 2 lần ----------
const usedOAuthStates = new Set();

// ---------- Bảng giá động: ưu tiên bảng `models` trong DB ----------
function loadModelsFromDb() {
  try {
    const rows = db.prepare("SELECT * FROM models ORDER BY sort_order ASC, id ASC").all();
    if (rows && rows.length) {
      const out = {};
      for (const r of rows) {
        out[r.id] = {
          in: r.input_cost_usd, out: r.output_cost_usd, cache: r.cache_cost_usd,
          ctx: r.context_window, maxOut: r.max_out, variant: r.variant, tag: r.tag,
          name: r.name,  description: r.description, bestFor: "", provider: r.provider || "",
          active: !!r.active,
        };
      }
      return out;
    }
  } catch (e) { console.error("loadModelsFromDb:", e.message); }
  return MODEL_PRICING;
}
function getPricing(modelId) {
  const map = loadModelsFromDb();
  return map[modelId] || map[Object.keys(map)[0]] || MODEL_PRICING["deepseek-v4.1-flash-1214"];
}

// ---------- JWT (HS256 tự viết, không cần dependency) ----------
function b64url(buf) { return Buffer.from(buf).toString("base64url"); }
function signJwt(payload, expSec = 60 * 60 * 24 * 30) {
  const header = b64url(JSON.stringify({ alg: "HS256", typ: "JWT" }));
  const body = b64url(JSON.stringify({ ...payload, exp: Math.floor(Date.now() / 1000) + expSec }));
  const sig = crypto.createHmac("sha256", CFG.JWT_SECRET).update(`${header}.${body}`).digest("base64url");
  return `${header}.${body}.${sig}`;
}
function verifyJwt(token) {
  try {
    const [h, b, s] = String(token).split(".");
    const expect = crypto.createHmac("sha256", CFG.JWT_SECRET).update(`${h}.${b}`).digest("base64url");
    if (!crypto.timingSafeEqual(Buffer.from(s), Buffer.from(expect))) return null;
    const payload = JSON.parse(Buffer.from(b, "base64url").toString("utf8"));
    if (payload.exp && payload.exp < Math.floor(Date.now() / 1000)) return null;
    return payload;
  } catch { return null; }
}

// ---------- Auth middleware (cookie or Bearer) ----------
function getUserFromReq(req) {
  let token = null;
  const auth = req.headers.authorization || "";
  if (auth.startsWith("Bearer ")) token = auth.slice(7).trim();
  if (!token && req.headers.cookie) {
    const m = req.headers.cookie.match(/(?:^|; )nw_session=([^;]+)/);
    if (m) token = decodeURIComponent(m[1]);
  }
  if (!token) return null;
  const payload = verifyJwt(token);
  if (!payload || !payload.uid) return null;
  return db.prepare("SELECT id, email, name, balance_vnd, role, default_model, status, created_at FROM users WHERE id = ?").get(payload.uid) || null;
}
function requireAuth(req, res, next) {
  const u = getUserFromReq(req);
  if (!u) return res.status(401).json({ error: "Unauthorized" });
  if (u.status !== "active") return res.status(403).json({ error: "Tài khoản đã bị khóa" });
  req.user = u;
  next();
}
function setSessionCookie(res, token, rememberDays = 30) {
  res.setHeader("Set-Cookie", `nw_session=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${60 * 60 * 24 * rememberDays}`);
}
function createSession(userId, req, res, remember = true) {
  const jti = crypto.randomBytes(12).toString("hex");
  const days = remember ? 30 : 1;
  const exp = new Date(Date.now() + days * 86400000).toISOString();
  db.prepare("INSERT INTO sessions (user_id, jti, user_agent, ip, expires_at) VALUES (?, ?, ?, ?, ?)")
    .run(userId, jti, String(req.headers["user-agent"] || "").slice(0, 180), String(req.ip || ""), exp);
  const token = signJwt({ uid: userId, jti }, 60 * 60 * 24 * days);
  setSessionCookie(res, token, days);
  return token;
}
function requireAdmin(req, res, next) {
  const u = getUserFromReq(req);
  if (!u) return res.status(401).json({ error: "Unauthorized" });
  if (u.role !== "admin") return res.status(403).json({ error: "Chỉ admin mới có quyền truy cập" });
  req.user = u;
  next();
}

// ============================================================
// 1) AUTH
// ============================================================
app.post("/api/auth/register", (req, res) => {
  const { email, password, name } = req.body || {};
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return res.status(400).json({ error: "Email không hợp lệ" });
  if (CFG.GMAIL_ONLY && !/@gmail\.com$/i.test(email)) return res.status(400).json({ error: "Hệ thống chỉ cho phép đăng ký bằng @gmail.com" });
  if (!password || String(password).length < 6) return res.status(400).json({ error: "Mật khẩu tối thiểu 6 ký tự" });
  const exists = db.prepare("SELECT id FROM users WHERE email = ?").get(email.toLowerCase());
  if (exists) return res.status(409).json({ error: "Email đã được đăng ký" });
  const info = db.prepare("INSERT INTO users (email, name, password_hash) VALUES (?, ?, ?)")
    .run(email.toLowerCase(), String(name || "").trim(), hashPassword(password));
  const user = db.prepare("SELECT id, email, name, balance_vnd, role FROM users WHERE id = ?").get(info.lastInsertRowid);
  const token = createSession(user.id, req, res, true);
  res.json({ ok: true, user, token });
});

app.post("/api/auth/login", (req, res) => {
  const { email, password, remember } = req.body || {};
  if (CFG.GMAIL_ONLY && email && !/@gmail\.com$/i.test(email)) return res.status(400).json({ error: "Chỉ cho phép đăng nhập bằng @gmail.com" });
  const row = db.prepare("SELECT * FROM users WHERE email = ?").get(String(email || "").toLowerCase());
  if (!row || !verifyPassword(password || "", row.password_hash)) return res.status(401).json({ error: "Sai email hoặc mật khẩu" });
  if (row.status !== "active") return res.status(403).json({ error: "Tài khoản đã bị khóa" });
  const user = { id: row.id, email: row.email, name: row.name, balance_vnd: row.balance_vnd, role: row.role, default_model: row.default_model };
  const token = createSession(row.id, req, res, remember !== false);
  res.json({ ok: true, user, token });
});

// ---------- Google OAuth 2.0 (Authorization Code) ----------
app.get("/api/auth/google/status", (req, res) => res.json({ configured: !!CFG.GOOGLE_CLIENT_ID, demo: !CFG.GOOGLE_CLIENT_ID }));
// Bước 1: /api/auth/google -> redirect sang Google. Nếu chưa cấu hình Client ID thì chuyển sang demo mode.
app.get("/api/auth/google", (req, res) => {
  const state = crypto.randomBytes(16).toString("hex");
  usedOAuthStates.add(state);
  if (CFG.GOOGLE_CLIENT_ID) {
    const params = new URLSearchParams({
      client_id: CFG.GOOGLE_CLIENT_ID,
      redirect_uri: CFG.GOOGLE_REDIRECT_URI,
      response_type: "code",
      scope: "openid email profile",
      state,
      access_type: "online",
      prompt: "select_account",
    });
    return res.redirect(`https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`);
  }
  // DEMO: không có Client ID -> quay lại /api/auth/google/callback?demo=1
  return res.redirect(`/api/auth/google/callback?demo=1&state=${state}`);
});

// Bước 2: /api/auth/google/callback
app.get("/api/auth/google/callback", async (req, res) => {
  const fail = (code) => res.redirect(`/login?error=${encodeURIComponent(code)}`);
  const { code, state, demo } = req.query;
  if (!state || !usedOAuthStates.has(state)) return fail("google_state_invalid");
  usedOAuthStates.delete(state);

  let profile = null;
  if (demo === "1" || !CFG.GOOGLE_CLIENT_ID) {
    // DEMO: tạo profile Google giả để test luồng OAuth
    const n = Math.floor(1000 + Math.random() * 9000);
    profile = { email: `google.user${n}@gmail.com`, name: `Google User ${n}`, picture: "" };
  } else {
    if (!code) return fail("google_cancelled");
    try {
      const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          code: String(code),
          client_id: CFG.GOOGLE_CLIENT_ID,
          client_secret: CFG.GOOGLE_CLIENT_SECRET,
          redirect_uri: CFG.GOOGLE_REDIRECT_URI,
          grant_type: "authorization_code",
        }),
      });
      if (!tokenRes.ok) return fail("google_token_failed");
      const tokenJson = await tokenRes.json();
      const uiRes = await fetch("https://www.googleapis.com/oauth2/v3/userinfo", {
        headers: { Authorization: `Bearer ${tokenJson.access_token}` },
      });
      if (!uiRes.ok) return fail("google_profile_failed");
      const ui = await uiRes.json();
      if (!ui.email) return fail("google_profile_failed");
      if (ui.email_verified === false) return fail("email_unverified");
      profile = { email: ui.email, name: ui.name || ui.email.split("@")[0], picture: ui.picture || "" };
    } catch { return fail("google_token_failed"); }
  }

  if (!profile?.email) return fail("google_profile_failed");
  const email = String(profile.email).toLowerCase();
  if (CFG.GMAIL_ONLY && !/@gmail\.com$/i.test(email)) return fail("gmail_only");

  let row = db.prepare("SELECT * FROM users WHERE email = ?").get(email);
  if (!row) {
    // Tạo user mới từ Google (mật khẩu ngẫu nhiên vô dụng — chỉ đăng nhập bằng Google)
    const info = db.prepare("INSERT INTO users (email, name, password_hash, role) VALUES (?, ?, ?, ?)")
      .run(email, profile.name || email.split("@")[0], hashPassword(crypto.randomBytes(24).toString("hex")), email === CFG.ADMIN_EMAIL.toLowerCase() ? "admin" : "user");
    row = db.prepare("SELECT * FROM users WHERE id = ?").get(info.lastInsertRowid);
  }
  if (row.status !== "active") return fail("account_suspended");
  // đảm bảo user có 1 key mặc định khi đăng nhập Google lần đầu
  const kc = db.prepare("SELECT COUNT(*) c FROM api_keys WHERE user_id = ?").get(row.id).c;
  if (kc === 0) db.prepare("INSERT INTO api_keys (user_id, name, key_value) VALUES (?, ?, ?)").run(row.id, "Key mặc định", CFG.KEY_PREFIX + crypto.randomBytes(16).toString("hex"));
  createSession(row.id, req, res, true);
  return res.redirect("/dashboard");
});

app.post("/api/auth/logout", (req, res) => {
  res.setHeader("Set-Cookie", "nw_session=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0");
  res.json({ ok: true });
});

app.get("/api/auth/session", (req, res) => {
  const u = getUserFromReq(req);
  if (!u) return res.json({ authenticated: false });
  res.json({ authenticated: true, user: { id: u.id, name: u.name || u.email.split("@")[0], email: u.email, balance_usd: +(u.balance_vnd / CFG.USD_RATE).toFixed(2), balance_vnd: u.balance_vnd, role: u.role } });
});

app.get("/api/me", requireAuth, (req, res) => res.json({ user: req.user }));
app.patch("/api/me", requireAuth, (req, res) => {
  const b = req.body || {};
  if (b.default_model) db.prepare("UPDATE users SET default_model = ? WHERE id = ?").run(String(b.default_model), req.user.id);
  if (typeof b.name === "string" && b.name.trim()) db.prepare("UPDATE users SET name = ? WHERE id = ?").run(b.name.trim().slice(0, 60), req.user.id);
  res.json({ ok: true });
});

// ---------- Profile / mật khẩu / phiên đăng nhập ----------
app.get("/api/me/profile", requireAuth, (req, res) => {
  const u = db.prepare("SELECT id, email, name, balance_vnd, role, default_model, status, created_at FROM users WHERE id = ?").get(req.user.id);
  const keys = db.prepare("SELECT COUNT(*) c FROM api_keys WHERE user_id = ? AND status='active'").get(req.user.id).c;
  const txs = db.prepare("SELECT COALESCE(SUM(amount_vnd),0) s, COUNT(*) c FROM transactions WHERE user_id = ?").get(req.user.id);
  const us = db.prepare("SELECT COUNT(*) c FROM usage_logs WHERE user_id = ?").get(req.user.id).c;
  res.json({
    user: { ...u, balance_usd: +(u.balance_vnd / CFG.USD_RATE).toFixed(2) },
    stats: { active_keys: keys, total_topup_vnd: txs.s, total_topup_count: txs.c, total_requests: us },
  });
});
app.post("/api/me/password", requireAuth, (req, res) => {
  const { current_password, new_password } = req.body || {};
  if (!new_password || String(new_password).length < 6) return res.status(400).json({ error: "Mật khẩu mới tối thiểu 6 ký tự" });
  const row = db.prepare("SELECT password_hash FROM users WHERE id = ?").get(req.user.id);
  if (!verifyPassword(current_password || "", row.password_hash)) return res.status(400).json({ error: "Mật khẩu hiện tại không đúng" });
  db.prepare("UPDATE users SET password_hash = ? WHERE id = ?").run(hashPassword(new_password), req.user.id);
  res.json({ ok: true });
});
app.get("/api/me/sessions", requireAuth, (req, res) => {
  const rows = db.prepare("SELECT id, user_agent, ip, created_at, expires_at FROM sessions WHERE user_id = ? ORDER BY id DESC LIMIT 20").all(req.user.id);
  res.json({ sessions: rows });
});
app.delete("/api/me/sessions/:id", requireAuth, (req, res) => {
  db.prepare("DELETE FROM sessions WHERE id = ? AND user_id = ?").run(req.params.id, req.user.id);
  res.json({ ok: true });
});

// ============================================================
// 2) API KEYS (nội bộ — KHÔNG gọi MeoAI)
// ============================================================
const keyLimiter = rateLimit({ windowMs: 60_000, limit: 60, standardHeaders: true, legacyHeaders: false });

app.get("/api/keys", requireAuth, (req, res) => {
  const keys = db.prepare("SELECT id, name, key_value, status, created_at FROM api_keys WHERE user_id = ? ORDER BY id DESC").all(req.user.id);
  res.json({ keys });
});

app.post("/api/keys/create", keyLimiter, requireAuth, (req, res) => {
  const name = String((req.body && req.body.name) || "Key mới").trim() || "Key mới";
  const count = db.prepare("SELECT COUNT(*) c FROM api_keys WHERE user_id = ?").get(req.user.id).c;
  if (count >= 20) return res.status(400).json({ error: "Tối đa 20 key mỗi tài khoản" });
  const key_value = CFG.KEY_PREFIX + crypto.randomBytes(16).toString("hex");
  const info = db.prepare("INSERT INTO api_keys (user_id, name, key_value) VALUES (?, ?, ?)").run(req.user.id, name, key_value);
  const row = db.prepare("SELECT id, name, key_value, status, created_at FROM api_keys WHERE id = ?").get(info.lastInsertRowid);
  res.json({ ok: true, key: row });
});

app.patch("/api/keys/:id", requireAuth, (req, res) => {
  const row = db.prepare("SELECT * FROM api_keys WHERE id = ? AND user_id = ?").get(req.params.id, req.user.id);
  if (!row) return res.status(404).json({ error: "Không tìm thấy key" });
  const next = req.body && req.body.status === "active" ? "active" : "disabled";
  db.prepare("UPDATE api_keys SET status = ? WHERE id = ?").run(next, row.id);
  res.json({ ok: true, status: next });
});

app.delete("/api/keys/:id", requireAuth, (req, res) => {
  const info = db.prepare("DELETE FROM api_keys WHERE id = ? AND user_id = ?").run(req.params.id, req.user.id);
  if (!info.changes) return res.status(404).json({ error: "Không tìm thấy key" });
  res.json({ ok: true });
});

// ============================================================
// 3) MODELS — cache RAM 10 phút; ưu tiên bảng `models` trong DB
// ============================================================
let modelsCache = { at: 0, data: null };
function fallbackModels() {
  const map = loadModelsFromDb();
  return Object.keys(map).map((id) => ({ id, object: "model", owned_by: "neonwhale" }));
}
async function getUpstreamModels() {
  if (modelsCache.data && Date.now() - modelsCache.at < 10 * 60 * 1000) return modelsCache.data;
  // Ưu tiên danh sách model trong DB (do admin cấu hình, 6 model meoai)
  let data = null;
  try {
    const rows = db.prepare("SELECT id, name FROM models WHERE active = 1 ORDER BY sort_order ASC, id ASC").all();
    if (rows && rows.length) data = rows.map((r) => ({ id: r.id, object: "model", owned_by: "neonwhale" }));
  } catch {}
  if (!data) {
    try {
      const r = await fetch(`${CFG.MEOAI_BASE_URL}/models`, {
        headers: { Authorization: `Bearer ${CFG.MEOAI_API_KEY}` },
        signal: AbortSignal.timeout(8000),
      });
      if (r.ok) {
        const j = await r.json();
        if (Array.isArray(j.data)) data = j.data.map((m) => ({ id: m.id, object: "model", owned_by: "neonwhale" }));
      }
    } catch { /* upstream lỗi -> fallback */ }
  }
  if (!data) data = fallbackModels();
  modelsCache = { at: Date.now(), data };
  return data;
}

// Gateway public: khách gọi bằng key thương hiệu
app.get("/v1/models", async (req, res) => {
  const key = getBearer(req);
  if (!key) return res.status(401).json({ error: { message: "Missing API key", type: "auth_error" } });
  const row = db.prepare("SELECT k.*, u.status us, u.balance_vnd FROM api_keys k JOIN users u ON u.id = k.user_id WHERE k.key_value = ?").get(key);
  if (!row) return res.status(401).json({ error: { message: "Invalid API key", type: "auth_error" } });
  if (row.status !== "active" || row.us !== "active") return res.status(403).json({ error: { message: "API key disabled", type: "auth_error" } });
  const data = await getUpstreamModels();
  res.json({ object: "list", data });
});

// Models cho frontend (có giá)
app.get("/api/models", async (req, res) => {
  const raw = await getUpstreamModels();
  const map = loadModelsFromDb();
  const list = raw.map((m) => {
    const p = map[m.id] || map[Object.keys(map)[0]] || MODEL_PRICING["deepseek-v4.1-flash-1214"];
    return {
      id: m.id, object: "model",
      name: p.name || m.id,
      input_per_1m: +(p.in * CFG.MARKUP).toFixed(4),
      output_per_1m: +(p.out * CFG.MARKUP).toFixed(4),
      cache_per_1m: +(p.cache * CFG.MARKUP).toFixed(4),
      context_window: p.ctx || "1M", max_out: p.maxOut || "64K",
      variant: p.variant || "Bản gốc", tag: p.tag || "",
      description: p.description || "",
      input_cost_usd: p.in, output_cost_usd: p.out, cache_cost_usd: p.cache,
      provider: p.provider || "",
    };
  });
  res.json({ models: list, markup: CFG.MARKUP, usd_rate: CFG.USD_RATE });
});

// ============================================================
// 4) GATEWAY LÕI: POST /v1/chat/completions — TRÁO KEY + TÍNH TIỀN
// ============================================================
function getBearer(req) {
  const a = req.headers.authorization || "";
  return a.startsWith("Bearer ") ? a.slice(7).trim() : "";
}

function calcCostVnd(usage, model) {
  const p = getPricing(model);
  const input = Math.max(0, Number(usage.prompt_tokens || 0));
  const output = Math.max(0, Number(usage.completion_tokens || 0));
  const cached = Math.max(0, Number(usage.prompt_tokens_details?.cached_tokens ?? usage.prompt_cache_hit_tokens ?? 0));
  const billableIn = Math.max(0, input - cached);
  const costUsd = (billableIn * p.in + cached * p.cache + output * p.out) / 1_000_000;
  const minReq = CFG.MIN_REQ_USD;
  const billedUsd = Math.max(costUsd, minReq) * CFG.MARKUP;
  return { costUsd, billedUsd, costVnd: +(billedUsd * CFG.USD_RATE).toFixed(2), input, output, cached };
}

let deductTx = null; // gán sau khi DB ready
function initDeductTx() {
  deductTx = db.transaction((userId, keyId, model, usage, status, ttft) => {
    const c = calcCostVnd(usage, model);
    db.prepare("UPDATE users SET balance_vnd = balance_vnd - ? WHERE id = ?").run(c.costVnd, userId);
    db.prepare(`INSERT INTO usage_logs (user_id, api_key_id, model, input_tokens, output_tokens, cache_tokens, cost_vnd, status, ttft_ms)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .run(userId, keyId, model, c.input, c.output, c.cached, c.costVnd, status, ttft || 0);
    return c;
  });
}

function demoAnswer(model, messages, temperature) {
  const last = [...messages].reverse().find((m) => m.role === "user");
  const q = String(last?.content || "").slice(0, 180);
  return `[DEMO · ${model}]\n\nBạn vừa hỏi: "${q}"\n\n` +
    `Đây là phản hồi mô phỏng của gateway Neon Whale (DEMO_MODE=1). ` +
    `Khi bạn đặt MEOAI_API_KEY thật trong .env và DEMO_MODE=0, gateway sẽ tráo key ` +
    `aigiare_sk_... -> MEOAI_API_KEY và stream kết quả thật từ upstream (${CFG.MEOAI_BASE_URL}). ` +
    `Tham số: temperature=${temperature}, hệ số lời x${CFG.MARKUP}.`;
}
function roughTokens(text) { return Math.max(1, Math.ceil(String(text).length / 4)); }

app.post("/v1/chat/completions", async (req, res) => {
  const t0 = Date.now();
  const startedAt = t0;
  // --- 1. Xác thực key khách ---
  const userKey = getBearer(req);
  if (!userKey) return res.status(401).json({ error: { message: "Thiếu API key (Authorization: Bearer aigiare_sk_...)", type: "auth_error" } });

  const row = db.prepare(`
    SELECT k.id key_id, k.user_id, k.status kstatus, u.status ustatus, u.balance_vnd
    FROM api_keys k JOIN users u ON u.id = k.user_id WHERE k.key_value = ?`).get(userKey);
  if (!row) return res.status(401).json({ error: { message: "API key không hợp lệ", type: "auth_error" } });
  if (row.kstatus !== "active") return res.status(403).json({ error: { message: "API key đã bị tắt", type: "auth_error" } });
  if (row.ustatus !== "active") return res.status(403).json({ error: { message: "Tài khoản bị khóa", type: "auth_error" } });
  if (row.balance_vnd < CFG.MIN_BALANCE_VND) {
    return res.status(402).json({ error: { message: `Số dư không đủ (tối thiểu ${CFG.MIN_BALANCE_VND}đ). Nạp thêm để tiếp tục.`, type: "insufficient_balance", code: "insufficient_balance" } });
  }

  const body = { ...(req.body || {}) };
  const model = String(body.model || "deepseek-v4.1-flash-1214");
  if (!body.messages || !Array.isArray(body.messages)) {
    return res.status(400).json({ error: { message: "Body phải có mảng messages", type: "invalid_request" } });
  }
  const wantStream = body.stream === true;

  // ============================================================
  // Mô phỏng upstream + usage, vẫn trừ ví & log thật
  // ============================================================
  if (CFG.DEMO_MODE) {
    const promptText = body.messages.map((m) => (typeof m.content === "string" ? m.content : JSON.stringify(m.content))).join("\n");
    const answer = demoAnswer(model, body.messages, body.temperature ?? 1);
    const usage = {
      prompt_tokens: roughTokens(promptText) + 40,
      completion_tokens: roughTokens(answer),
      prompt_tokens_details: { cached_tokens: Math.floor(roughTokens(promptText) * 0.35) },
    };
    if (wantStream) {
      res.setHeader("Content-Type", "text/event-stream; charset=utf-8");
      res.setHeader("Cache-Control", "no-cache, no-transform");
      res.setHeader("Connection", "keep-alive");
      res.setHeader("X-Accel-Buffering", "no");
      res.flushHeaders?.();
      const id = "chatcmpl-" + crypto.randomBytes(8).toString("hex");
      const chunks = answer.match(/.{1,24}/gs) || [answer];
      let sent = false;
      res.write(`data: ${JSON.stringify({ id, object: "chat.completion.chunk", created: Math.floor(Date.now() / 1000), model, choices: [{ index: 0, delta: { role: "assistant", content: "" }, finish_reason: null }] })}\n\n`);
      let i = 0;
      const tick = () => {
        if (res.writableEnded) return;
        if (i >= chunks.length) {
          if (!sent) {
            sent = true;
            res.write(`data: ${JSON.stringify({ id, object: "chat.completion.chunk", created: Math.floor(Date.now() / 1000), model, choices: [{ index: 0, delta: {}, finish_reason: "stop" }], usage })}\n\n`);
            res.write("data: [DONE]\n\n");
            res.end();
            const ttft = 120 + Math.floor(Math.random() * 60);
            try { deductTx(row.user_id, row.key_id, model, usage, 200, ttft); } catch (e) { console.error("deduct err", e); }
          }
          return;
        }
        const piece = chunks[i++];
        res.write(`data: ${JSON.stringify({ id, object: "chat.completion.chunk", created: Math.floor(Date.now() / 1000), model, choices: [{ index: 0, delta: { content: piece }, finish_reason: null }] })}\n\n`);
        setTimeout(tick, 18);
      };
      setTimeout(tick, 80);
      return;
    }
    const out = {
      id: "chatcmpl-" + crypto.randomBytes(8).toString("hex"),
      object: "chat.completion", created: Math.floor(Date.now() / 1000), model,
      choices: [{ index: 0, message: { role: "assistant", content: answer }, finish_reason: "stop" }],
      usage,
    };
    let c = null;
    try { c = deductTx(row.user_id, row.key_id, model, usage, 200, Date.now() - startedAt); } catch (e) { console.error(e); }
    out.usage.cost_vnd = c ? c.costVnd : 0;
    return res.json(out);
  }

  // ============================================================
  // THẬT: TRÁO KEY sang MEOAI_API_KEY và proxy sang upstream
  // ============================================================
  // Bắt buộc chèn stream_options để nhận usage ở chunk cuối
  if (wantStream) body.stream_options = { ...(body.stream_options || {}), include_usage: true };
  const upstreamUrl = `${CFG.MEOAI_BASE_URL}/chat/completions`;
  let upRes;
  try {
    upRes = await fetch(upstreamUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${CFG.MEOAI_API_KEY}`, // <-- TRÁO KEY GỐC Ở ĐÂY
        Accept: wantStream ? "text/event-stream" : "application/json",
      },
      body: JSON.stringify(body),
    });
  } catch (err) {
    return res.status(502).json({ error: { message: "Upstream không phản hồi: " + err.message, type: "upstream_error" } });
  }

  if (!upRes.ok && !wantStream) {
    const text = await upRes.text().catch(() => "");
    try { deductTx(row.user_id, row.key_id, model, { prompt_tokens: 0, completion_tokens: 0 }, upRes.status, 0); } catch {}
    return res.status(upRes.status).status(upRes.status).send(text);
  }

  if (wantStream) {
    res.setHeader("Content-Type", "text/event-stream; charset=utf-8");
    res.setHeader("Cache-Control", "no-cache, no-transform");
    res.setHeader("Connection", "keep-alive");
    res.setHeader("X-Accel-Buffering", "no");
    res.flushHeaders?.();
    const reader = upRes.body.getReader();
    const decoder = new TextDecoder();
    let buf = "";
    let usage = null, ttft = 0, firstToken = false;
    const pump = async () => {
      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          if (!firstToken) { firstToken = true; ttft = Date.now() - startedAt; }
          const chunk = decoder.decode(value, { stream: true });
          buf += chunk;
          // bóc usage từ SSE
          let nl;
          while ((nl = buf.indexOf("\n")) >= 0) {
            const line = buf.slice(0, nl).trim();
            buf = buf.slice(nl + 1);
            if (line.startsWith("data:")) {
              const payload = line.slice(5).trim();
              if (payload && payload !== "[DONE]") {
                try { const j = JSON.parse(payload); if (j.usage) usage = j.usage; } catch {}
              }
            }
          }
          res.write(chunk);
        }
      } catch (e) { /* stream aborted */ }
      res.end();
      const finalUsage = usage || { prompt_tokens: 0, completion_tokens: 0 };
      try { deductTx(row.user_id, row.key_id, model, finalUsage, upRes.status, ttft); } catch (e) { console.error("deduct err", e); }
    };
    pump();
    return;
  }

  // Non-stream: đọc JSON, lấy usage, trừ ví, trả về nguyên vẹn
  let json;
  try { json = await upRes.json(); } catch { return res.status(502).json({ error: { message: "Upstream trả dữ liệu không hợp lệ", type: "upstream_error" } }); }
  const usage = json.usage || { prompt_tokens: 0, completion_tokens: 0 };
  let c = null;
  try { c = deductTx(row.user_id, row.key_id, model, usage, upRes.status, Date.now() - startedAt); } catch (e) { console.error(e); }
  res.status(upRes.status).json(json);
});

// ============================================================
// 5) WEBHOOK NẠP TIỀN (SePay/Casso) — chống cộng lặp bằng tx_ref UNIQUE
// ============================================================
function extractUserId(desc) {
  const s = String(desc || "");
  // "NAP aigiare_123" hoặc "NAP 123" hoặc "NAP #123"
  const m = s.match(/(?:NAP|nap)\s*[#_-]?\s*(?:aigiare_|nghia_)?(\d{1,9})/i) || s.match(/(\d{3,9})/);
  return m ? Number(m[1]) : null;
}

app.post("/api/webhook/sepay", (req, res) => {
  // Xác thực: header Authorization: Apikey <WEBHOOK_SECRET> hoặc ?secret=
  const secret = req.headers.authorization?.replace(/^(Apikey|Bearer)\s+/i, "") || req.query.secret || "";
  if (CFG.WEBHOOK_SECRET && secret !== CFG.WEBHOOK_SECRET) return res.status(401).json({ error: "Invalid webhook secret" });

  const b = req.body || {};
  // SePay: { id, gateway, content, transferAmount, referenceCode, ... }
  const txRef = String(b.referenceCode || b.tx_ref || b.id || b.reference || `auto_${Date.now()}_${crypto.randomBytes(4).toString("hex")}`);
  const amount = Number(b.transferAmount ?? b.amount ?? b.amount_vnd ?? 0);
  const desc = String(b.content ?? b.description ?? "");
  if (!amount || amount <= 0) return res.status(400).json({ error: "Số tiền không hợp lệ" });
  const userId = extractUserId(desc);
  if (!userId) return res.status(400).json({ error: "Không tìm thấy user_id trong nội dung chuyển khoản" });
  const user = db.prepare("SELECT id FROM users WHERE id = ?").get(userId);
  if (!user) return res.status(404).json({ error: "Không tìm thấy user" });

  const tx = db.transaction(() => {
    const exists = db.prepare("SELECT id FROM transactions WHERE tx_ref = ?").get(txRef);
    if (exists) return { duplicate: true };
    db.prepare("INSERT INTO transactions (tx_ref, user_id, amount_vnd, description) VALUES (?, ?, ?, ?)").run(txRef, userId, amount, desc);
    db.prepare("UPDATE users SET balance_vnd = balance_vnd + ? WHERE id = ?").run(amount, userId);
    return { duplicate: false };
  });
  const r = tx();
  res.json({ ok: true, ...r, tx_ref: txRef, user_id: userId, amount_vnd: amount });
});

// ============================================================
// 6) DASHBOARD API
// ============================================================
app.get("/api/overview", requireAuth, (req, res) => {
  const uid = req.user.id;
  const total = db.prepare("SELECT COUNT(*) c, COALESCE(SUM(input_tokens),0) inp, COALESCE(SUM(output_tokens),0) outp, COALESCE(SUM(cache_tokens),0) ca, COALESCE(SUM(cost_vnd),0) cost FROM usage_logs WHERE user_id = ?").get(uid);
  const hit = total.inp > 0 ? Math.round((total.ca / total.inp) * 1000) / 10 : 0;
  // Series 14 ngày
  const series = db.prepare(`
    SELECT date(created_at) d, COUNT(*) reqs, COALESCE(SUM(input_tokens+output_tokens),0) tokens, COALESCE(SUM(cost_vnd),0) cost
    FROM usage_logs WHERE user_id = ? AND date(created_at) >= date('now','-14 days')
    GROUP BY date(created_at) ORDER BY d`).all(uid);
  const byModel = db.prepare(`
    SELECT model, COUNT(*) reqs, COALESCE(SUM(input_tokens+output_tokens),0) tokens, COALESCE(SUM(cost_vnd),0) cost
    FROM usage_logs WHERE user_id = ? GROUP BY model ORDER BY cost DESC LIMIT 6`).all(uid);
  const recent = db.prepare(`
    SELECT l.id, l.model, l.input_tokens, l.output_tokens, l.cache_tokens, l.cost_vnd, l.status, l.created_at, k.name key_name
    FROM usage_logs l LEFT JOIN api_keys k ON k.id = l.api_key_id
    WHERE l.user_id = ? ORDER BY l.id DESC LIMIT 8`).all(uid);
  const keys = db.prepare("SELECT id, name, key_value, status, created_at FROM api_keys WHERE user_id = ? ORDER BY id DESC").all(uid);
  res.json({
    user: { id: uid, name: req.user.name || req.user.email.split("@")[0], email: req.user.email, balance_vnd: req.user.balance_vnd, balance_usd: +(req.user.balance_vnd / CFG.USD_RATE).toFixed(2), role: req.user.role },
    kpi: { requests: total.c, input_tokens: total.inp, output_tokens: total.outp, cache_tokens: total.ca, cache_hit_rate: hit, total_cost_vnd: +total.cost.toFixed(2) },
    series, byModel, recent, keys,
  });
});

app.get("/api/requests", requireAuth, (req, res) => {
  const page = Math.max(1, Number(req.query.page || 1));
  const limit = Math.min(100, Math.max(1, Number(req.query.limit || 20)));
  const off = (page - 1) * limit;
  const model = req.query.model ? String(req.query.model) : null;
  const keyId = req.query.key_id ? Number(req.query.key_id) : null;
  let where = "WHERE l.user_id = ?";
  const args = [req.user.id];
  if (model) { where += " AND l.model LIKE ?"; args.push(`%${model}%`); }
  if (keyId) { where += " AND l.api_key_id = ?"; args.push(keyId); }
  const rows = db.prepare(`
    SELECT l.*, k.name key_name, k.key_value key_value FROM usage_logs l
    LEFT JOIN api_keys k ON k.id = l.api_key_id ${where} ORDER BY l.id DESC LIMIT ? OFFSET ?`).all(...args, limit, off);
  const total = db.prepare(`SELECT COUNT(*) c FROM usage_logs l ${where}`).get(...args).c;
  res.json({ rows, total, page, limit });
});

app.get("/api/chats", requireAuth, (req, res) => {
  const rows = db.prepare("SELECT id, title, created_at, updated_at FROM chats WHERE user_id = ? ORDER BY updated_at DESC LIMIT 30").all(req.user.id);
  res.json({ chats: rows });
});
app.post("/api/chats", requireAuth, (req, res) => {
  const title = String(req.body?.title || "Cuộc trò chuyện mới").slice(0, 80);
  const info = db.prepare("INSERT INTO chats (user_id, title, messages) VALUES (?, ?, ?)").run(req.user.id, title, "[]");
  res.json({ ok: true, id: info.lastInsertRowid });
});
app.get("/api/chats/:id", requireAuth, (req, res) => {
  const row = db.prepare("SELECT * FROM chats WHERE id = ? AND user_id = ?").get(req.params.id, req.user.id);
  if (!row) return res.status(404).json({ error: "Không tìm thấy chat" });
  res.json({ chat: { ...row, messages: JSON.parse(row.messages || "[]") } });
});
app.put("/api/chats/:id", requireAuth, (req, res) => {
  const row = db.prepare("SELECT * FROM chats WHERE id = ? AND user_id = ?").get(req.params.id, req.user.id);
  if (!row) return res.status(404).json({ error: "Không tìm thấy chat" });
  const messages = JSON.stringify(req.body?.messages || []);
  const title = String(req.body?.title || row.title).slice(0, 80);
  db.prepare("UPDATE chats SET messages = ?, title = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?").run(messages, title, row.id);
  res.json({ ok: true });
});
app.delete("/api/chats/:id", requireAuth, (req, res) => {
  db.prepare("DELETE FROM chats WHERE id = ? AND user_id = ?").run(req.params.id, req.user.id);
  res.json({ ok: true });
});

// Playground server-side: call our own gateway logic with user's first active key
app.post("/api/playground", requireAuth, async (req, res) => {
  const { model, messages, temperature, max_tokens, stream } = req.body || {};
  const key = db.prepare("SELECT key_value FROM api_keys WHERE user_id = ? AND status='active' ORDER BY id ASC LIMIT 1").get(req.user.id);
  if (!key) return res.status(400).json({ error: "Bạn chưa có API Key đang hoạt động. Tạo key trong tab API Keys trước." });
  const r = await fetch(`http://127.0.0.1:${CFG.PORT}/v1/chat/completions`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${key.key_value}` },
    body: JSON.stringify({ model, messages, temperature, max_tokens, stream: false }),
  });
  const text = await r.text();
  res.status(r.status).type(r.headers.get("content-type") || "application/json").send(text);
});

app.get("/api/billing/info", (req, res) => {
  res.json({
    bank_id: CFG.BANK_ID, bank_account: CFG.BANK_ACCOUNT, bank_name: CFG.BANK_NAME,
    account_name: CFG.ACCOUNT_NAME, usd_rate: CFG.USD_RATE, markup: CFG.MARKUP,
    min_balance_vnd: CFG.MIN_BALANCE_VND, min_topup_vnd: 20000,
  });
});

app.get("/api/billing/invoices", requireAuth, (req, res) => {
  const rows = db.prepare("SELECT id, tx_ref, amount_vnd, description, created_at FROM transactions WHERE user_id = ? ORDER BY id DESC LIMIT 50").all(req.user.id);
  res.json({ invoices: rows });
});

// Tạo QR VietQR (img.vietqr.io)
app.get("/api/billing/qr", requireAuth, (req, res) => {
  const amount = Math.max(20000, Number(req.query.amount || 20000));
  const memo = `NAP ${req.user.id}`;
  const qr = `https://img.vietqr.io/image/${CFG.BANK_ID}-${CFG.BANK_ACCOUNT}-compact2.png?amount=${amount}&addInfo=${encodeURIComponent(memo)}&accountName=${encodeURIComponent(CFG.ACCOUNT_NAME)}`;
  res.json({ qr, memo, amount, bank: CFG.BANK_NAME, account: CFG.BANK_ACCOUNT, account_name: CFG.ACCOUNT_NAME });
});

// Gift code redeem (dùng bảng giftcodes + chống dùng lại)
function redeemGiftCode(userId, rawCode) {
  const code = String(rawCode || "").trim().toUpperCase();
  if (!code) return { error: "Vui lòng nhập gift code", status: 400 };
  const gc = db.prepare("SELECT * FROM giftcodes WHERE code = ?").get(code);
  if (!gc || !gc.active) return { error: "Gift code không hợp lệ hoặc đã hết hạn", status: 400 };
  if (gc.used_count >= gc.max_uses) return { error: "Gift code đã hết lượt sử dụng", status: 409 };
  const used = db.prepare("SELECT id FROM giftcode_redemptions WHERE code = ? AND user_id = ?").get(code, userId);
  if (used) return { error: "Bạn đã sử dụng gift code này rồi", status: 409 };
  db.prepare("INSERT INTO giftcode_redemptions (code, user_id, amount_vnd) VALUES (?, ?, ?)").run(code, userId, gc.amount_vnd);
  db.prepare("UPDATE giftcodes SET used_count = used_count + 1 WHERE id = ?").run(gc.id);
  db.prepare("INSERT INTO transactions (tx_ref, user_id, amount_vnd, description) VALUES (?, ?, ?, ?)")
    .run(`GIFT_${code}_${userId}_${Date.now()}`, userId, gc.amount_vnd, `Gift code ${code}`);
  db.prepare("UPDATE users SET balance_vnd = balance_vnd + ? WHERE id = ?").run(gc.amount_vnd, userId);
  return { ok: true, amount_vnd: gc.amount_vnd, code };
}
app.post("/api/giftcodes/redeem", requireAuth, (req, res) => {
  const r = redeemGiftCode(req.user.id, req.body?.code);
  if (r.error) return res.status(r.status).json({ error: r.error });
  res.json(r);
});
app.get("/api/giftcodes/history", requireAuth, (req, res) => {
  const rows = db.prepare("SELECT code, amount_vnd, created_at FROM giftcode_redemptions WHERE user_id = ? ORDER BY id DESC LIMIT 30").all(req.user.id);
  res.json({ history: rows });
});

// ============================================================
// 7) ADMIN API (role = admin)
// ============================================================
app.get("/api/admin/stats", requireAdmin, (req, res) => {
  const users = db.prepare("SELECT COUNT(*) c, COALESCE(SUM(balance_vnd),0) bal FROM users").get();
  const keys = db.prepare("SELECT COUNT(*) c, SUM(CASE WHEN status='active' THEN 1 ELSE 0 END) active FROM api_keys").get();
  const usage = db.prepare("SELECT COUNT(*) reqs, COALESCE(SUM(input_tokens),0) inp, COALESCE(SUM(output_tokens),0) outp, COALESCE(SUM(cache_tokens),0) ca, COALESCE(SUM(cost_vnd),0) cost FROM usage_logs").get();
  const topup = db.prepare("SELECT COALESCE(SUM(amount_vnd),0) s, COUNT(*) c FROM transactions").get();
  const series = db.prepare(`
    SELECT date(created_at) d, COUNT(*) reqs, COALESCE(SUM(cost_vnd),0) cost
    FROM usage_logs WHERE date(created_at) >= date('now','-14 days')
    GROUP BY date(created_at) ORDER BY d`).all();
  const topUsers = db.prepare(`
    SELECT u.id, u.email, u.name, u.balance_vnd,
      (SELECT COUNT(*) FROM usage_logs l WHERE l.user_id = u.id) reqs,
      (SELECT COALESCE(SUM(cost_vnd),0) FROM usage_logs l WHERE l.user_id = u.id) spent
    FROM users u ORDER BY spent DESC LIMIT 8`).all();
  res.json({
    users: { total: users.c, total_balance_vnd: +users.bal.toFixed(2) },
    keys: { total: keys.c || 0, active: keys.active || 0 },
    usage: { requests: usage.reqs, input_tokens: usage.inp, output_tokens: usage.outp, cache_tokens: usage.ca, cost_vnd: +usage.cost.toFixed(2) },
    topup: { total_vnd: +topup.s.toFixed(2), count: topup.c },
    series, topUsers,
  });
});

app.get("/api/admin/users", requireAdmin, (req, res) => {
  const q = String(req.query.q || "").trim().toLowerCase();
  let rows = db.prepare(`
    SELECT u.id, u.email, u.name, u.balance_vnd, u.role, u.status, u.created_at,
      (SELECT COUNT(*) FROM api_keys k WHERE k.user_id = u.id) keys_count,
      (SELECT COUNT(*) FROM usage_logs l WHERE l.user_id = u.id) reqs,
      (SELECT COALESCE(SUM(cost_vnd),0) FROM usage_logs l WHERE l.user_id = u.id) spent
    FROM users u ORDER BY u.id DESC LIMIT 200`).all();
  if (q) rows = rows.filter((u) => u.email.toLowerCase().includes(q) || String(u.name || "").toLowerCase().includes(q) || String(u.id) === q);
  res.json({ users: rows });
});
app.patch("/api/admin/users/:id", requireAdmin, (req, res) => {
  const row = db.prepare("SELECT * FROM users WHERE id = ?").get(req.params.id);
  if (!row) return res.status(404).json({ error: "Không tìm thấy user" });
  const b = req.body || {};
  if (b.status && ["active", "suspended"].includes(b.status)) db.prepare("UPDATE users SET status = ? WHERE id = ?").run(b.status, row.id);
  if (b.role && ["user", "admin"].includes(b.role)) db.prepare("UPDATE users SET role = ? WHERE id = ?").run(b.role, row.id);
  res.json({ ok: true });
});
app.post("/api/admin/users/:id/balance", requireAdmin, (req, res) => {
  const row = db.prepare("SELECT * FROM users WHERE id = ?").get(req.params.id);
  if (!row) return res.status(404).json({ error: "Không tìm thấy user" });
  const amount = Number(req.body?.amount_vnd || 0);
  if (!amount) return res.status(400).json({ error: "Số tiền không hợp lệ" });
  db.prepare("UPDATE users SET balance_vnd = MAX(0, balance_vnd + ?) WHERE id = ?").run(amount, row.id);
  db.prepare("INSERT INTO transactions (tx_ref, user_id, amount_vnd, description) VALUES (?, ?, ?, ?)")
    .run(`ADMIN_${Date.now()}_${row.id}`, row.id, amount, `Admin ${amount > 0 ? "cộng" : "trừ"} số dư`);
  const u = db.prepare("SELECT balance_vnd FROM users WHERE id = ?").get(row.id);
  res.json({ ok: true, balance_vnd: u.balance_vnd });
});

app.get("/api/admin/keys", requireAdmin, (req, res) => {
  const rows = db.prepare(`
    SELECT k.id, k.name, k.key_value, k.status, k.created_at, k.user_id, u.email
    FROM api_keys k JOIN users u ON u.id = k.user_id ORDER BY k.id DESC LIMIT 300`).all();
  res.json({ keys: rows });
});
app.delete("/api/admin/keys/:id", requireAdmin, (req, res) => {
  db.prepare("DELETE FROM api_keys WHERE id = ?").run(req.params.id);
  res.json({ ok: true });
});

app.get("/api/admin/usage", requireAdmin, (req, res) => {
  const page = Math.max(1, Number(req.query.page || 1));
  const limit = Math.min(100, Number(req.query.limit || 25));
  const off = (page - 1) * limit;
  const rows = db.prepare(`
    SELECT l.*, u.email, k.name key_name FROM usage_logs l
    LEFT JOIN users u ON u.id = l.user_id LEFT JOIN api_keys k ON k.id = l.api_key_id
    ORDER BY l.id DESC LIMIT ? OFFSET ?`).all(limit, off);
  const total = db.prepare("SELECT COUNT(*) c FROM usage_logs").get().c;
  res.json({ rows, total, page, limit });
});

app.get("/api/admin/transactions", requireAdmin, (req, res) => {
  const rows = db.prepare(`
    SELECT t.*, u.email FROM transactions t LEFT JOIN users u ON u.id = t.user_id
    ORDER BY t.id DESC LIMIT 200`).all();
  res.json({ transactions: rows });
});

app.get("/api/admin/giftcodes", requireAdmin, (req, res) => {
  const rows = db.prepare("SELECT * FROM giftcodes ORDER BY id DESC LIMIT 200").all();
  res.json({ giftcodes: rows });
});
app.post("/api/admin/giftcodes", requireAdmin, (req, res) => {
  const b = req.body || {};
  const code = String(b.code || "").trim().toUpperCase();
  const amount = Number(b.amount_vnd || 0);
  const maxUses = Math.max(1, Number(b.max_uses || 1));
  if (!code) return res.status(400).json({ error: "Thiếu mã code" });
  if (!amount || amount <= 0) return res.status(400).json({ error: "Số tiền không hợp lệ" });
  if (db.prepare("SELECT id FROM giftcodes WHERE code = ?").get(code)) return res.status(409).json({ error: "Mã đã tồn tại" });
  db.prepare("INSERT INTO giftcodes (code, amount_vnd, max_uses) VALUES (?, ?, ?)").run(code, amount, maxUses);
  res.json({ ok: true, code, amount_vnd: amount, max_uses: maxUses });
});
app.patch("/api/admin/giftcodes/:id", requireAdmin, (req, res) => {
  const row = db.prepare("SELECT * FROM giftcodes WHERE id = ?").get(req.params.id);
  if (!row) return res.status(404).json({ error: "Không tìm thấy mã" });
  db.prepare("UPDATE giftcodes SET active = ? WHERE id = ?").run(req.body?.active ? 1 : 0, row.id);
  res.json({ ok: true });
});
app.delete("/api/admin/giftcodes/:id", requireAdmin, (req, res) => {
  db.prepare("DELETE FROM giftcodes WHERE id = ?").run(req.params.id);
  res.json({ ok: true });
});

app.get("/api/admin/models", requireAdmin, (req, res) => {
  const rows = db.prepare("SELECT * FROM models ORDER BY sort_order ASC, id ASC").all();
  res.json({ models: rows });
});
app.patch("/api/admin/models/:id", requireAdmin, (req, res) => {
  const enc = decodeURIComponent(req.params.id);
  const row = db.prepare("SELECT * FROM models WHERE id = ?").get(enc);
  if (!row) return res.status(404).json({ error: "Không tìm thấy model" });
  const b = req.body || {};
  if (typeof b.active !== "undefined") db.prepare("UPDATE models SET active = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?").run(b.active ? 1 : 0, enc);
  if (typeof b.input_cost_usd === "number") db.prepare("UPDATE models SET input_cost_usd = ? WHERE id = ?").run(b.input_cost_usd, enc);
  if (typeof b.output_cost_usd === "number") db.prepare("UPDATE models SET output_cost_usd = ? WHERE id = ?").run(b.output_cost_usd, enc);
  if (typeof b.cache_cost_usd === "number") db.prepare("UPDATE models SET cache_cost_usd = ? WHERE id = ?").run(b.cache_cost_usd, enc);
  if (typeof b.description === "string") db.prepare("UPDATE models SET description = ? WHERE id = ?").run(b.description.slice(0, 500), enc);
  modelsCache = { at: 0, data: null };
  res.json({ ok: true });
});
app.post("/api/admin/models", requireAdmin, (req, res) => {
  const b = req.body || {};
  const id = String(b.id || "").trim();
  if (!id) return res.status(400).json({ error: "Thiếu model ID" });
  if (db.prepare("SELECT id FROM models WHERE id = ?").get(id)) return res.status(409).json({ error: "Model đã tồn tại" });
  db.prepare(`INSERT INTO models (id, name, variant, tag, description, input_cost_usd, output_cost_usd, cache_cost_usd, context_window, max_out, provider, sort_order, active)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .run(id, String(b.name || id), String(b.variant || "Bản gốc"), String(b.tag || ""), String(b.description || ""),
         Number(b.input_cost_usd || 0), Number(b.output_cost_usd || 0), Number(b.cache_cost_usd || 0),
         String(b.context_window || "1M"), String(b.max_out || "64K"), String(b.provider || ""), Number(b.sort_order || 99), 1);
  modelsCache = { at: 0, data: null };
  res.json({ ok: true, id });
});

app.get("/health", (req, res) => res.json({ ok: true, service: "neonwhale", uptime: Math.round(process.uptime()), ts: Date.now() }));

// ============================================================
// STATIC FILES — đặt sau API
app.use(express.static(path.join(__dirname), { extensions: ["html"] }));
app.get("/guide", (req, res) => res.sendFile(path.join(__dirname, "guide.html")));
app.get("/contact", (req, res) => res.sendFile(path.join(__dirname, "contact.html")));
app.get("/login", (req, res) => res.sendFile(path.join(__dirname, "login.html")));
app.get("/register", (req, res) => res.sendFile(path.join(__dirname, "register.html")));
app.get("/dashboard", (req, res) => res.sendFile(path.join(__dirname, "dashboard.html")));
app.get("/admin", (req, res) => res.sendFile(path.join(__dirname, "admin.html")));
app.get("*", (req, res) => res.status(404).json({ error: "Not found" }));

dbReady.then((dbi) => {
  db = dbi;
  initDeductTx();
  // Seed tài khoản demo nếu DB trống
  try {
    const c = db.prepare("SELECT COUNT(*) AS c FROM users").get().c;
    if (!c) {
      const info = db.prepare("INSERT INTO users (email, name, password_hash, balance_vnd, role) VALUES (?, ?, ?, ?, ?)")
        .run("demo@neonwhale.dev", "Demo User", hashPassword("demo1234"), 200000, "admin");
      db.prepare("INSERT INTO api_keys (user_id, name, key_value) VALUES (?, ?, ?)")
        .run(info.lastInsertRowid, "Key demo", CFG.KEY_PREFIX + crypto.randomBytes(16).toString("hex"));
      console.log("[NeonWhale] Đã seed tài khoản demo: demo@neonwhale.dev / demo1234 (số dư 200.000đ)");
      const k = db.prepare("SELECT key_value FROM api_keys ORDER BY id DESC LIMIT 1").get();
      console.log("[NeonWhale] API Key demo:", k.key_value);
    }
    // Seed giftcode mặc định nếu chưa có
    const gcc = db.prepare("SELECT COUNT(*) AS c FROM giftcodes").get().c;
    if (!gcc) {
      db.prepare("INSERT INTO giftcodes (code, amount_vnd, max_uses) VALUES (?, ?, ?)").run("NEONWELCOME", 10000, 999);
      db.prepare("INSERT INTO giftcodes (code, amount_vnd, max_uses) VALUES (?, ?, ?)").run("NEON50", 50000, 50);
    }
    // Seed bảng `models` từ models_seed.json (6 model meoai.top)
    try {
      // Migration: thêm cột provider nếu DB cũ thiếu
      try {
        const cols = db.prepare("PRAGMA table_info(models)").all();
        if (cols.length && !cols.some((c) => c.name === "provider")) {
          db.exec("ALTER TABLE models ADD COLUMN provider TEXT NOT NULL DEFAULT ''");
        }
      } catch {}
      const mc = db.prepare("SELECT COUNT(*) AS c FROM models").get().c;
      if (!mc) {
        const seedPath = path.join(__dirname, "models_seed.json");
        if (require("fs").existsSync(seedPath)) {
          const arr = JSON.parse(require("fs").readFileSync(seedPath, "utf8").replace(/^\uFEFF/, ""));
          for (const m of arr) {
            db.prepare(`INSERT INTO models (id, name, variant, tag, description, input_cost_usd, output_cost_usd, cache_cost_usd, context_window, max_out, provider, sort_order)
                        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
              .run(m.id, m.name, m.variant || "Bản gốc", m.tag || "", m.description || "", m.input_cost_usd || 0,
                   m.output_cost_usd || 0, m.cache_cost_usd || 0, m.context_window || "1M", m.max_out || "64K",
                   m.provider || "", m.sort_order || 0);
          }
          console.log(`[NeonWhale] Đã seed ${arr.length} model từ meoai.top: ${arr.map((x) => x.name).join(", ")}`);
        }
      }
    } catch (e) { console.error("seed models err", e.message); }
  } catch (e) { console.error("seed err", e.message); }

  app.listen(CFG.PORT, () => {
    console.log(`[NeonWhale] http://localhost:${CFG.PORT} · DEMO_MODE=${CFG.DEMO_MODE} · upstream=${CFG.MEOAI_BASE_URL} · markup=x${CFG.MARKUP}`);
  });
});
