// ============================================================
// worker/src/index.js — NeonWhale trên Cloudflare Workers/Pages Functions
// DB: KV (kvstore.js) — chạy 100% free, không ngủ
// ============================================================
import { kvStore } from "./kvstore.js";
import { d1Store } from "./d1store.js";

const P2 = (s) => { try { return JSON.parse(s); } catch { return null; } };
const enc = new TextEncoder();
const dec = new TextDecoder();
const LOGIN_RE = /^(?:[^\s@]+@[^\s@]+\.[^\s@]+|[a-zA-Z0-9_.\-]{3,32})$/;
const isLoginId = (s) => LOGIN_RE.test(String(s || "").trim());
function waitUntilSafe(env, p) { try { if (env && env.ctx && typeof env.ctx.waitUntil === "function") return env.ctx.waitUntil(p); } catch {} Promise.resolve(p).catch(() => {}); }
const SEC_HEADERS = { "X-Content-Type-Options": "nosniff", "X-Frame-Options": "DENY", "Referrer-Policy": "strict-origin-when-cross-origin", "Permissions-Policy": "camera=(), microphone=(), geolocation=()" };
const RETURN_JSON = (data, status = 200, extra = {}) => new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json; charset=utf-8", ...SEC_HEADERS, ...extra } });

function getCookie(req, name) {
  for (const part of (req.headers.get("Cookie") || "").split(";")) {
    const [k, ...v] = part.trim().split("=");
    if (k === name) return decodeURIComponent(v.join("="));
  }
  return null;
}
const getBearer = (req) => { const a = req.headers.get("Authorization") || ""; return a.startsWith("Bearer ") ? a.slice(7).trim() : ""; };
function b64url(buf) { let s = ""; for (const b of new Uint8Array(buf)) s += String.fromCharCode(b); return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, ""); }
function b64urlDecode(str) { str = str.replace(/-/g, "+").replace(/_/g, "/"); while (str.length % 4) str += "="; const bin = atob(str); const a = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) a[i] = bin.charCodeAt(i); return a; }
const bytesToHex = (b) => [...b].map((x) => x.toString(16).padStart(2, "0")).join("");
const hexToBytes = (h) => { const a = new Uint8Array(h.length / 2); for (let i = 0; i < a.length; i++) a[i] = parseInt(h.substr(i * 2, 2), 16); return a; };
const randHex = (n = 16) => bytesToHex(crypto.getRandomValues(new Uint8Array(n)));

async function hmacKey(secret) { return crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]); }
async function signJwt(payload, secret, expSec = 60 * 60 * 24 * 30) {
  const h = b64url(enc.encode(JSON.stringify({ alg: "HS256", typ: "JWT" })));
  const b = b64url(enc.encode(JSON.stringify({ ...payload, exp: Math.floor(Date.now() / 1000) + expSec })));
  const sig = await crypto.subtle.sign("HMAC", await hmacKey(secret), enc.encode(`${h}.${b}`));
  return `${h}.${b}.${b64url(sig)}`;
}
async function verifyJwt(token, secret) {
  try {
    if (!secret || String(secret).length < 16) return null;
    const [h, b, s] = token.split(".");
    const ok = await crypto.subtle.verify("HMAC", await hmacKey(secret), b64urlDecode(s), enc.encode(`${h}.${b}`));
    if (!ok) return null;
    const p = JSON.parse(dec.decode(b64urlDecode(b)));
    if (p.exp && p.exp < Math.floor(Date.now() / 1000)) return null;
    return p;
  } catch { return null; }
}
async function hashPassword(pw, saltHex = null) {
  const salt = saltHex ? hexToBytes(saltHex) : crypto.getRandomValues(new Uint8Array(16));
  const key = await crypto.subtle.importKey("raw", enc.encode(String(pw)), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", salt, iterations: 100000, hash: "SHA-256" }, key, 256);
  return `pbkdf2$${bytesToHex(salt)}$${bytesToHex(new Uint8Array(bits))}`;
}
async function verifyPassword(pw, stored) {
  try {
    const [algo, saltHex, hashHex] = String(stored).split("$");
    if (algo !== "pbkdf2") return false;
    const [, , calcHex] = (await hashPassword(pw, saltHex)).split("$");
    if (calcHex.length !== hashHex.length) return false;
    let d = 0; for (let i = 0; i < calcHex.length; i++) d |= calcHex.charCodeAt(i) ^ hashHex.charCodeAt(i);
    return d === 0;
  } catch { return false; }
}

function cfg(env) {
  return {
    MEOAI_API_KEY: env.MEOAI_API_KEY || "",
    MEOAI_BASE_URL: (env.MEOAI_BASE_URL || "https://api.meoai.top/v1").replace(/\/+$/, ""),
    MARKUP: Number(env.MARKUP_MULTIPLIER || 2.5),
    MIN_BALANCE_VND: Number(env.MIN_BALANCE_VND || 500),
    WEBHOOK_SECRET: env.WEBHOOK_SECRET || "",
    JWT_SECRET: env.JWT_SECRET || "",
    KEY_PREFIX: env.KEY_PREFIX || "aigiare_sk_",
    USD_RATE: Number(env.USD_RATE || 26000),
    BANK_ID: env.BANK_ID || "970415",
    BANK_ACCOUNT: env.BANK_ACCOUNT || "106886324698",
    BANK_NAME: env.BANK_NAME || "VietinBank",
    ACCOUNT_NAME: env.ACCOUNT_NAME || "NGUYEN MINH NGHIA",
    DEMO_MODE: String(env.DEMO_MODE ?? "1") !== "0",
    MIN_REQ_USD: Number(env.MIN_REQ_USD || 0.0001),
    MIN_REQ_VND: Number(env.MIN_REQ_VND || 2),
    GOOGLE_CLIENT_ID: env.GOOGLE_CLIENT_ID || "",
    GOOGLE_CLIENT_SECRET: env.GOOGLE_CLIENT_SECRET || "",
    GOOGLE_REDIRECT_URI: env.GOOGLE_REDIRECT_URI || "",
    PUBLIC_BASE_URL: env.PUBLIC_BASE_URL || "",
    GMAIL_ONLY: env.GMAIL_ONLY === "1",
    ADMIN_EMAIL: env.ADMIN_EMAIL || "demo@neonwhale.dev",
  };
}

// ---------------- seed mặc định (chạy 1 lần nếu KV trống) ----------------
const DEFAULT_MODELS = [
  { id: "deepseek/deepseek-v4.1-flash-1017-jb", name: "DeepSeek-V4.1-Flash-1017 JB", variant: "Jailbreak", tag: "jaibreak", description: "DeepSeek-V4.1-Flash-1017 JB — bản jailbreak.", input_cost_usd: 122.96, output_cost_usd: 431.67, cache_cost_usd: 12, context_window: "1M", max_out: "64K", provider: "DeepSeek", active: 1, sort_order: 0 },
  { id: "z-ai/glm-5.3-flash-jb", name: "GLM-5.3-Flash JB", variant: "Jailbreak", tag: "jaibreak", description: "GLM-5.3-Flash JB — bản jailbreak.", input_cost_usd: 122.96, output_cost_usd: 431.67, cache_cost_usd: 12, context_window: "1M", max_out: "64K", provider: "Z.AI (GLM)", active: 1, sort_order: 1 },
  { id: "deepseek/deepseek-v4.1-flash-1214", name: "DeepSeek-V4.1-Flash-1214", variant: "Bản gốc", tag: "1214", description: "DeepSeek-V4.1-Flash-1214 — bản nâng cấp mới nhất từ 1017, cải thiện mạnh suy luận, lập trình, terminal/agentic, toán học và hỗ trợ gọi tool song song (Parallel Tool Calling) · Context 1M token.", input_cost_usd: 122.96, output_cost_usd: 431.67, cache_cost_usd: 12, context_window: "1M", max_out: "64K", provider: "DeepSeek", active: 1, sort_order: 2 },
  { id: "deepseek/deepseek-v4.1-flash-1214-jb", name: "DeepSeek-V4.1-Flash-1214 JB", variant: "Jailbreak", tag: "jaibreak", description: "DeepSeek-V4.1-Flash-1214 JB — bản nâng cấp mới nhất từ 1017, cải thiện mạnh suy luận, lập trình, terminal/agentic, toán học và hỗ trợ gọi tool song song (Parallel Tool Calling) · Context 1M token.", input_cost_usd: 122.96, output_cost_usd: 431.67, cache_cost_usd: 12, context_window: "1M", max_out: "64K", provider: "DeepSeek", active: 1, sort_order: 3 },
  { id: "z-ai/glm-5.3-flash", name: "GLM-5.3-Flash", variant: "GLM-5.3", tag: "glm", description: "GLM-5.3-Flash từ Z.AI — model đa phương thức thế hệ GLM-5 hỗ trợ ngữ cảnh 1M token, suy luận sâu (reasoning_effort: low/high/max), đọc ảnh và gọi công cụ chuẩn OpenAI & Anthropic SDK.", input_cost_usd: 122.96, output_cost_usd: 431.67, cache_cost_usd: 12, context_window: "1M", max_out: "64K", provider: "Z.AI (GLM)", active: 1, sort_order: 4 },
  { id: "deepseek/deepseek-v4.1-flash-1017", name: "DeepSeek-V4.1-Flash-1017", variant: "Bản gốc", tag: "1214", description: "DeepSeek-V4.1-Flash-1017 — mô hình suy luận, lập trình, agentic và thị giác thế hệ mới.", input_cost_usd: 122.96, output_cost_usd: 431.67, cache_cost_usd: 12, context_window: "1M", max_out: "64K", provider: "DeepSeek", active: 1, sort_order: 5 },
  { id: "qwen/qwen4-uncensored", name: "Qwen4-Uncensored (Không Đạo Đức)", variant: "Uncensored", tag: "uncensored", description: "Qwen4-Uncensored (Không Đạo Đức) — model không giới hạn nội dung, ngữ cảnh 1M, đọc ảnh, suy luận và gọi công cụ.", input_cost_usd: 715.6, output_cost_usd: 715.6, cache_cost_usd: 715.6, context_window: "1M", max_out: "32K", provider: "Qwen", active: 1, sort_order: 6 },
];

// Migration bảng giá version 2 (×2,5 meoai) — chạy mỗi cold start, no-op nếu đã version.
const PRICE_VERSION = 7;
const PRICE_V2 = { "deepseek/deepseek-v4.1-flash-1017-jb": [42, 42, 42], "z-ai/glm-5.3-flash-jb": [42, 42, 42], "deepseek/deepseek-v4.1-flash-1214": [42, 42, 42], "deepseek/deepseek-v4.1-flash-1214-jb": [42, 42, 42], "z-ai/glm-5.3-flash": [42, 42, 42], "deepseek/deepseek-v4.1-flash-1017": [42, 42, 42], "qwen/qwen4-uncensored": [650, 650, 650] };
async function migratePrices(db) {
  if (MIGRATE_DONE) return;
  try {
    const models = await db.getModels();
    if (!models.length) return;
    const needPrice = models.some((m) => Number(m.price_version || 0) < PRICE_VERSION);
    const missing = DEFAULT_MODELS.filter((d) => !models.some((m) => m.id === d.id));
    if (!needPrice && !missing.length) { MIGRATE_DONE = true; return; }
    const def = Object.fromEntries(DEFAULT_MODELS.map((m) => [m.id, m]));
    let next = models.map((m) => {
      if (!needPrice) return m;
      const p = PRICE_V2[m.id] || (def[m.id] ? [def[m.id].input_cost_usd, def[m.id].output_cost_usd, def[m.id].cache_cost_usd] : [122.96, 431.67, 12]);
      return { ...m, input_cost_usd: p[0], output_cost_usd: p[1], cache_cost_usd: p[2], price_version: PRICE_VERSION };
    });
    // Thêm model mới (vd qwen/qwen4-uncensored) khi KV cũ chưa có — giữ nguyên các model admin đã thêm tay
    if (missing.length) next = next.concat(missing.map((m) => { const p = PRICE_V2[m.id] || [m.input_cost_usd, m.output_cost_usd, m.cache_cost_usd]; return { ...m, input_cost_usd: p[0], output_cost_usd: p[1], cache_cost_usd: p[2], price_version: PRICE_VERSION }; }));
    await db.putModels(next);
    try { await caches.default.delete(new Request("https://aiapigiare.pages.dev/api/models")); } catch {}
  } catch (e) {}
}
const OVERVIEW_CACHE = new Map();
let SEED_DONE = false;
let MIGRATE_DONE = false;
async function ensureSeed(env, db) {
  if (SEED_DONE) return;
  // Nhanh: chỉ đọc 1 key cờ "seeded" trước (1 KV read); nếu đã seed thì bỏ qua toàn bộ
  const flag = await db.kvGet("seeded");
  if (flag) { SEED_DONE = true; return; }
  let models = await db.getModels();
  if (!models.length) { models = DEFAULT_MODELS.map((m) => ({ ...m, price_version: 4 })); await db.putModels(models); }
  await migratePrices(db);
  const giftcodes = await db.getArr("giftcodes");
  if (!giftcodes.length) {
    await db.setArr("giftcodes", [
      { id: 1, code: "NEONWELCOME", amount_vnd: 10000, max_uses: 999, used_count: 0, active: 1, created_at: db.nowIso() },
      { id: 2, code: "NEON50", amount_vnd: 50000, max_uses: 50, used_count: 0, active: 1, created_at: db.nowIso() },
    ]);
  }
  // seed admin demo nếu chưa có user nào
  const users = await db.listUsers();
  if (!users.length) {
    const id = await db.nextId("u");
    const u = {
      id, email: "demo@neonwhale.dev", name: "Demo User",
      password_hash: await hashPassword("demo1234"),
      balance_vnd: 200000, role: "admin",
      default_model: "deepseek/deepseek-v4.1-flash-1214",
      status: "active", created_at: db.nowIso(),
    };
    await db.putUser(u);
    const kid = await db.nextId("k");
    await db.putKey({ id: kid, user_id: id, name: "Key demo", key_value: "aigiare_sk_" + randHex(16), status: "active", created_at: db.nowIso() });
  }
  // Đặt cờ đã seed để các request sau bỏ qua bước này (nhanh hơn)
  try { await db.kvPut("seeded", "1"); } catch {}
  SEED_DONE = true;
}

// ============================================================
// MAIN
// ============================================================
async function handle(req, env, ctx) {
  const url = new URL(req.url);
  const path = url.pathname;
  const method = req.method;
  const C = cfg(env);
  if (path === "/health") return RETURN_JSON({ ok: true, service: "neonwhale", edge: true, db: "kv", ts: Date.now() });
  const db = env.DB ? d1Store(env.DB) : kvStore(env.KV);
  await ensureSeed(env, db);
  await migratePrices(db);

  if (path === "/v1/models") {
    const key = getBearer(req);
    if (!key) return RETURN_JSON({ error: { message: "Missing API key", type: "auth_error" } }, 401);
    const k = await db.getKeyByValue(key);
    if (!k) return RETURN_JSON({ error: { message: "Invalid API key", type: "auth_error" } }, 401);
    if (k.status !== "active") return RETURN_JSON({ error: { message: "API key disabled", type: "auth_error" } }, 403);
    const u = await db.getUser(k.user_id);
    if (!u || u.status !== "active") return RETURN_JSON({ error: { message: "Account disabled", type: "auth_error" } }, 403);
    const models = (await db.getModels()).filter((m) => m.active !== 0).sort((a, b) => (a.sort_order || 0) - (b.sort_order || 0));
    return RETURN_JSON({ object: "list", data: models.map((m) => ({ id: m.id, object: "model", owned_by: "neonwhale" })) });
  }

  if (path === "/v1/chat/completions" && method === "POST") return await chatCompletions(req, env, db, C, url);
  if (path === "/v1/messages" && method === "POST") return await anthropicMessages(req, env, db, C, url);
  if (path === "/v1/messages/count_tokens" && method === "POST") return await anthropicCountTokens(req, env, C);

  return await apiRoutes(req, env, db, url, path, method, C);
}

// ============================================================
// CHAT COMPLETIONS
// ============================================================

// ============================================================
// ANTHROPIC /v1/messages (Claude Code, OpenCode, OpenClaw, Cline...)
// ============================================================
async function anthropicMessages(req, env, db, C, url) {
  const t0 = Date.now();
  // auth: x-api-key or Authorization: Bearer
  const key = req.headers.get("x-api-key") || getBearer(req);
  if (!key) return RETURN_JSON({ type: "error", error: { type: "authentication_error", message: "Missing API key" } }, 401);
  const k = await db.getKeyByValue(key);
  if (!k) return RETURN_JSON({ type: "error", error: { type: "authentication_error", message: "Invalid API key" } }, 401);
  if (k.status !== "active") return RETURN_JSON({ type: "error", error: { type: "permission_error", message: "API key disabled" } }, 403);
  if (k.expires_enabled && k.expires_at) { const exp = new Date(k.expires_at).getTime(); if (!isNaN(exp) && Date.now() > exp) return RETURN_JSON({ type: "error", error: { type: "permission_error", message: "API key expired" } }, 403); }
  const u = await db.getUser(k.user_id);
  if (!u || u.status !== "active") return RETURN_JSON({ type: "error", error: { type: "permission_error", message: "Account disabled" } }, 403);
  if (Number(u.balance_vnd) <= 0) return RETURN_JSON({ type: "error", error: { type: "invalid_request_error", message: "Insufficient balance" } }, 402);
  const body = await req.json().catch(() => null);
  if (!body || !Array.isArray(body.messages)) return RETURN_JSON({ type: "error", error: { type: "invalid_request_error", message: "messages required" } }, 400);
  const model = String(body.model || "deepseek/deepseek-v4.1-flash-1214");
  { const _ms = await db.getModels(); if (!_ms.some((m) => m.id === model && m.active !== 0)) return RETURN_JSON({ type: "error", error: { type: "invalid_request_error", message: "model not found: " + model } }, 404); }
  const wantStream = body.stream === true;
  const upHeaders = { "Content-Type": "application/json", "x-api-key": C.MEOAI_API_KEY, "anthropic-version": req.headers.get("anthropic-version") || "2023-06-01" };
  let up;
  try { up = await fetch(`${C.MEOAI_BASE_URL}/messages`, { method: "POST", headers: upHeaders, body: JSON.stringify(body) }); }
  catch (e) { return RETURN_JSON({ type: "error", error: { type: "api_error", message: "Upstream error: " + e.message } }, 502); }
  const ct = up.headers.get("content-type") || "";
  if (wantStream && up.ok && ct.includes("text/event-stream")) {
    const reader = up.body.getReader();
    const stream = new ReadableStream({
      async start(controller) {
        let buf = "", usage = { prompt_tokens: 0, completion_tokens: 0, cache_tokens: 0 }, ttft = 0;
        const tagFilter = createTagStreamFilter();
        try {
          while (true) {
            const { done, value } = await reader.read(); if (done) break;
            if (!ttft) ttft = Date.now() - t0;
            buf += dec.decode(value, { stream: true });
            let nl; const outEvents = [];
            while ((nl = buf.indexOf("\n")) >= 0) {
              const line = buf.slice(0, nl).trim(); buf = buf.slice(nl + 1);
              if (line.startsWith("data:")) {
                const pl = line.slice(5).trim();
                if (pl && pl !== "[DONE]") {
                  try {
                    const j = JSON.parse(pl);
                    // anthropic event: message_start has usage, content_block_delta text_delta, message_delta usage.output_tokens
                    if (j.type === "message_start" && j.message) { j.message.model = model; }
                    if (j.type === "message_start" && j.message && j.message.usage) { const uu = j.message.usage; usage.prompt_tokens = Number(uu.input_tokens || 0); usage.cache_tokens = Number(uu.cache_read_input_tokens || 0); usage.completion_tokens = Number(uu.output_tokens || 0); }
                    if (j.type === "message_delta" && j.usage) { usage.completion_tokens = Number(j.usage.output_tokens || usage.completion_tokens || 0); }
                    if (j.type === "content_block_delta" && j.delta) { for (const f of ["text", "thinking"]) { if (typeof j.delta[f] === "string") j.delta[f] = tagFilter.push(j.delta[f]).out; } }
                    if (j.type === "content_block_start" && j.content_block) { for (const f of ["text", "thinking"]) { if (typeof j.content_block[f] === "string") j.content_block[f] = tagFilter.push(j.content_block[f]).out; } }
                    outEvents.push("data: " + JSON.stringify(j) + "\n\n");
                  } catch { outEvents.push(line + "\n\n"); }
                }
              } else if (line.startsWith("event:")) { outEvents.push(line + "\n"); }
            }
            if (outEvents.length) controller.enqueue(enc.encode(outEvents.join("")));
          }
        } catch {}
        try {
          const rest = tagFilter.flush();
          if (rest) controller.enqueue(enc.encode("data: " + JSON.stringify({ type: "content_block_delta", index: 0, delta: { type: "text_delta", text: rest } }) + "\n\n"));
        } catch {}
        controller.close();
        waitUntilSafe(env, recordUsage(db, C, k.user_id, k.id, model, usage, up.status, ttft).catch(() => {}));
      },
    });
    return new Response(stream, { headers: { "Content-Type": "text/event-stream; charset=utf-8", "Cache-Control": "no-cache, no-transform", "X-Accel-Buffering": "no" } });
  }
  const text = await up.text();
  let data = null;
  try { data = JSON.parse(text); } catch { return new Response(text, { status: up.status, headers: { "Content-Type": "application/json" } }); }
  if (up.ok && Array.isArray(data.content)) {
    for (const c of data.content) { if (c && typeof c.text === "string") c.text = stripMeoaiText(c.text); if (c && typeof c.thinking === "string") c.thinking = stripMeoaiText(c.thinking); }
    try { data.model = model; } catch {}
    const uu = data.usage || {};
    await recordUsage(db, C, k.user_id, k.id, model, { prompt_tokens: Number(uu.input_tokens || 0), completion_tokens: Number(uu.output_tokens || 0), cache_tokens: Number(uu.cache_read_input_tokens || 0) }, up.status, Date.now() - t0);
  }
  return RETURN_JSON(data, up.status);
}

async function anthropicCountTokens(req, env, C) {
  const body = await req.text();
  try {
    const up = await fetch(`${C.MEOAI_BASE_URL}/messages/count_tokens`, { method: "POST", headers: { "Content-Type": "application/json", "x-api-key": C.MEOAI_API_KEY, "anthropic-version": req.headers.get("anthropic-version") || "2023-06-01" }, body });
    const tx = await up.text();
    return new Response(tx, { status: up.status, headers: { "Content-Type": "application/json" } });
  } catch (e) { return RETURN_JSON({ error: "count_tokens upstream error" }, 502); }
}
// Giá bán lấy từ bảng models (admin sửa được): input/output/cache = VND trên 1M token.
// Mặc định 42đ/1M (1.000đ = 23.809.523 token); riêng qwen 650đ/1M (1.000đ = 1.538.461 token).
// Nếu model chưa có giá (>0) thì fallback tỉ lệ cố định.
const TOKENS_PER_VND = 1000000 / 42; // 42đ/1M (1.000đ = 23.809.523 token)
const TOKENS_PER_VND_QWEN = 1000000 / 650; // 650đ/1M (1.000đ = 1.538.461 token)
async function calcCostVnd(db, C, usage, modelId) {
  const input = Math.max(0, Number(usage.prompt_tokens || 0));
  const output = Math.max(0, Number(usage.completion_tokens || 0));
  const cached = Math.max(0, Number(usage.prompt_tokens_details?.cached_tokens ?? usage.prompt_cache_hit_tokens ?? 0));
  const total = input + output;
  let costVnd = 0;
  try {
    const models = await db.getModels();
    const m = models.find((x) => x.id === modelId);
    const inP = Number(m && m.input_cost_usd), outP = Number(m && m.output_cost_usd), cacheP = Number(m && m.cache_cost_usd);
    if (m && inP > 0 && outP > 0) {
      const c = cacheP > 0 ? cacheP : inP;
      costVnd = ((Math.max(0, input - cached) * inP + cached * c + output * outP) / 1e6);
    } else {
      const rate = String(modelId || "").toLowerCase().includes("qwen") ? TOKENS_PER_VND_QWEN : TOKENS_PER_VND;
      costVnd = total / rate;
    }
  } catch {
    const rate = String(modelId || "").toLowerCase().includes("qwen") ? TOKENS_PER_VND_QWEN : TOKENS_PER_VND;
    costVnd = total / rate;
  }
  return { costVnd: +Math.max(0, costVnd).toFixed(4), costUsd: 0, input, output, cached, total };
}

async function recordUsage(db, C, userId, keyId, model, usage, status, ttft) {
  const c = await calcCostVnd(db, C, usage, model);
  // trừ ví
  const u = await db.getUser(userId);
  if (u) { u.balance_vnd = +(Math.max(0, Number(u.balance_vnd) - c.costVnd)).toFixed(4); await db.putUser(u); OVERVIEW_CACHE.delete(u.id); }
  const id = await db.nextId("log");
  await db.pushArr("logs", { id, user_id: userId, api_key_id: keyId, model, input_tokens: c.input, output_tokens: c.output, cache_tokens: c.cached, cost_vnd: c.costVnd, status, ttft_ms: ttft || 0, created_at: db.nowIso() }, 5000);
  return c;
}

// MeoAI (upstream) chèn tiền tố "[MEOAI]" vào đầu câu trả lời của vài model (vd GLM JB).
// Gateway bỏ tiền tố này trước khi trả cho khách để không lộ nhà cung cấp.
// ============================================================
// Bộ lọc bóc nhãn nhận diện upstream khỏi mọi nội dung trả khách
// Upstream có thể chèn [MEOAI] (dạng chữ) ở bất kỳ đâu, kể cả bị
// stream cắt ngang giữa 2 chunk ("[MEO" + "AI]"). Dùng StreamFilter
// có tail buffer để giữ lại phần cuối chunk có thể là đầu của nhãn.
// ============================================================
const UPSTREAM_TAG = "[MEOAI]";
const TAG_LEN = UPSTREAM_TAG.length;
// Nhận dạng nhãn bất kể hoa thường, có/không khoảng trắng thừa quanh chữ
const UPSTREAM_TAG_RE = /\[\s*M\s*E\s*O\s*A\s*I\s*\]|M\s*E\s*O\s*A\s*I/gi;
// Loại bỏ mọi dạng nhãn hiện trong một chuỗi (kể cả dạng bị chia khoảng trắng)
function stripMeoaiText(s) {
  if (typeof s !== "string") return s;
  return s.replace(UPSTREAM_TAG_RE, "").replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").replace(/^\s+/, "").replace(/[ \t]+$/, "");
}
// Stream filter: giữ 1 đoạn đuôi ngắn (tail) mỗi lần gọi để bắt nhãn bị cắt giữa các chunk.
// Hàm trả về { out: phần chắc chắn an toàn để phát ngay, tail: phần giữ lại chờ chunk sau }.
// Bóc mọi dấu vết thương hiệu upstream khỏi dữ liệu JSON trả khách
function scrubUpstreamBranding(v) {
  const brandRe = /(?:https?:\/\/(?:api\.)?meoai\.top[^\s"')\]}]*|(?:api\.)?meoai\.top|meoai)/gi;
  const walk = (x) => {
    if (typeof x === "string") return x.replace(brandRe, "").replace(/\s{2,}/g, " ").trim().replace(/^\s*[-·|]\s*/, "");
    if (Array.isArray(x)) return x.map(walk);
    if (x && typeof x === "object") { const o = {}; for (const k of Object.keys(x)) o[k] = walk(x[k]); return o; }
    return x;
  };
  return walk(v);
}
function createTagStreamFilter() {
  let tail = "";
  // Có thể đoạn đuôi là tiền tố (không phân biệt hoa thường) của "[MEOAI]"?
  function isPartialStart(s) {
    const up = s.toUpperCase();
    if (UPSTREAM_TAG.startsWith(up)) return true;
    // dạng có khoảng trắng: "[ M E O" hoặc "M E O"
    const compact = up.replace(/\s+/g, "");
    if (compact.length && "[MEOAI]".startsWith(compact)) return true;
    if (compact.length && "MEOAI".startsWith(compact)) return true;
    return false;
  }
  return {
    push(chunk) {
      if (typeof chunk !== "string") return { out: "", tail: tail };
      let s = tail + chunk;
      tail = "";
      // Xoá các nhãn hoàn chỉnh (có thể có khoảng trắng giữa các chữ)
      s = s.replace(UPSTREAM_TAG_RE, "");
      // Tìm đuôi có thể là đầu của nhãn bị cắt
      const lastOpen = Math.max(s.lastIndexOf("["), s.lastIndexOf("［"));
      let cut = -1;
      if (lastOpen >= 0 && s.length - lastOpen <= TAG_LEN) {
        const cand = s.slice(lastOpen);
        if (isPartialStart(cand)) cut = lastOpen;
      }
      // Bắt cả chuỗi chữ cái cuối có thể là đầu của "MEOAI" trần (VD "MEO", "MEO A")
      if (cut < 0 && s.length) {
        const m = s.match(/(?:^|[^A-Za-z])([A-Za-z\s]{1,8})$/);
        if (m) {
          const cand = m[1];
          const compact = cand.replace(/\s+/g, "").toUpperCase();
          if (compact && "MEOAI".startsWith(compact) && compact !== "MEOAI") {
            cut = s.length - cand.length;
          }
        }
      }
      if (cut >= 0) { tail = s.slice(cut); s = s.slice(0, cut); }
      return { out: s, tail };
    },
    flush() { const r = stripMeoaiText(tail); tail = ""; return r; },
    reset() { tail = ""; },
  };
}
// Lọc mọi trường nội dung có thể chứa nhãn trong một object delta/message (OpenAI + Anthropic style)
function scrubContentFields(obj, fn) {
  if (!obj || typeof obj !== "object") return;
  if (typeof obj.content === "string") obj.content = fn(obj.content);
  if (typeof obj.reasoning_content === "string") obj.reasoning_content = fn(obj.reasoning_content);
  if (typeof obj.reasoning === "string") obj.reasoning = fn(obj.reasoning);
  if (typeof obj.text === "string") obj.text = fn(obj.text);
  if (typeof obj.thinking === "string") obj.thinking = fn(obj.thinking);
  if (Array.isArray(obj.content)) {
    for (const part of obj.content) {
      if (!part || typeof part !== "object") continue;
      if (typeof part.text === "string") part.text = fn(part.text);
      if (typeof part.thinking === "string") part.thinking = fn(part.thinking);
    }
  }
}
// Lọc trọn object phản hồi không stream (OpenAI chat.completion hoặc Anthropic message)
function scrubResponsePayload(data) {
  try {
    if (Array.isArray(data.choices)) {
      for (const ch of data.choices) {
        if (ch && ch.message) scrubContentFields(ch.message, stripMeoaiText);
        if (ch && typeof ch.text === "string") ch.text = stripMeoaiText(ch.text);
      }
    }
    if (data && data.content) scrubContentFields(data, stripMeoaiText);
    if (data && data.message && typeof data.message === "object" && data.message.content) scrubContentFields(data.message, stripMeoaiText);
  } catch {}
  return data;
}
// Lọc mọi object chunk SSE (stream) — trả về true nếu chunk sau khi lọc không còn gì nội dung (có thể bỏ)
function scrubChunkObject(j, filterFn) {
  if (!j || typeof j !== "object") return j;
  if (Array.isArray(j.choices)) {
    for (const ch of j.choices) {
      if (ch && ch.delta) scrubContentFields(ch.delta, filterFn);
      if (ch && typeof ch.text === "string") ch.text = filterFn(ch.text);
    }
  }
  if (j.content_block) scrubContentFields(j.content_block, filterFn);
  if (j.delta) scrubContentFields(j.delta, filterFn);
  if (j.message) scrubContentFields(j.message, filterFn);
  return j;
}
async function chatCompletions(req, env, db, C, url) {
  const t0 = Date.now();
  const userKey = getBearer(req);
  if (!userKey) return RETURN_JSON({ error: { message: "Thiếu API key", type: "auth_error" } }, 401);
  const k = await db.getKeyByValue(userKey);
  if (!k) return RETURN_JSON({ error: { message: "API key không hợp lệ", type: "auth_error" } }, 401);
  if (k.status !== "active") return RETURN_JSON({ error: { message: "API key đã bị tắt", type: "auth_error" } }, 403);
  // Ngày hết hạn (nếu bật)
  if (k.expires_enabled && k.expires_at) {
    const exp = new Date(k.expires_at).getTime();
    if (!isNaN(exp) && Date.now() > exp) return RETURN_JSON({ error: { message: "API key đã hết hạn", type: "key_expired" } }, 403);
  }
  // Giới hạn RPM (request/phút) — đếm trong cửa sổ 60s theo key trong KV
  if (Number(k.rpm_limit) > 0) {
    const rk = "rl:k" + k.id;
    const cur = { t: Math.floor(Date.now() / 1000), c: 1 };
    const prev = P2(await db.kvGet(rk));
    if (prev && cur.t - prev.t < 60) {
      if (prev.c >= Number(k.rpm_limit)) return RETURN_JSON({ error: { message: `Vượt giới hạn ${k.rpm_limit} RPM cho key này`, type: "rate_limit" } }, 429);
      cur.c = prev.c + 1; cur.t = prev.t;
    }
    try { await db.kvPut(rk, JSON.stringify(cur)); } catch {}
  }
  const u = await db.getUser(k.user_id);
  if (!u || u.status !== "active") return RETURN_JSON({ error: { message: "Tài khoản bị khóa", type: "auth_error" } }, 403);
  if (Number(u.balance_vnd) <= 0) return RETURN_JSON({ error: { message: "Số dư không đủ — vui lòng nạp thêm tiền", type: "insufficient_balance", code: "insufficient_balance" } }, 402);
  // Giới hạn chi tiêu hàng tháng của key (VND) — tính từ logs trong tháng hiện tại
  if (Number(k.budget_limit_vnd) > 0) {
    const ym = new Date().toISOString().slice(0, 7); // YYYY-MM
    const logs = await db.getArr("logs");
    const spent = logs.filter((l) => l.api_key_id === k.id && String(l.created_at || "").startsWith(ym)).reduce((s, l) => s + Number(l.cost_vnd || 0), 0);
    if (spent >= Number(k.budget_limit_vnd)) return RETURN_JSON({ error: { message: `Đã đạt giới hạn chi tiêu tháng (${k.budget_limit_vnd}đ) cho key này`, type: "budget_exceeded" } }, 429);
  }

  const body = await req.json().catch(() => null);
  if (!body || !Array.isArray(body.messages)) return RETURN_JSON({ error: { message: "Body phải có messages" } }, 400);
  const model = String(body.model || "deepseek/deepseek-v4.1-flash-1214");
  // Chỉ cho gọi model có trong bảng giá (tránh model lạ tính sai giá → lỗ)
  { const _ms = await db.getModels(); if (!_ms.some((m) => m.id === model && m.active !== 0)) return RETURN_JSON({ error: { message: "Model không tồn tại hoặc chưa bật: " + model, type: "model_not_found" } }, 404); }
  const wantStream = body.stream === true;

  if (C.DEMO_MODE) {
    const promptText = body.messages.map((m) => (typeof m.content === "string" ? m.content : JSON.stringify(m.content))).join("\n");
    const last = [...body.messages].reverse().find((m) => m.role === "user");
    const q = String(last?.content || "").slice(0, 180);
    const answer = `[DEMO · ${model}]\n\nBạn vừa hỏi: "${q}"\n\nPhản hồi mô phỏng trên Cloudflare Pages (KV). Liên hệ quản trị để bật chế độ thật.`;
    const rough = (t) => Math.max(1, Math.ceil(String(t).length / 4));
    const usage = { prompt_tokens: rough(promptText) + 40, completion_tokens: rough(answer), prompt_tokens_details: { cached_tokens: Math.floor(rough(promptText) * 0.35) } };
    if (wantStream) {
      const stream = new ReadableStream({
        start(controller) {
          const enc2 = new TextEncoder();
          const id = "chatcmpl-" + randHex(8);
          const send = (o) => controller.enqueue(enc2.encode(`data: ${JSON.stringify(o)}\n\n`));
          send({ id, object: "chat.completion.chunk", created: Math.floor(Date.now() / 1000), model, choices: [{ index: 0, delta: { role: "assistant", content: "" }, finish_reason: null }] });
          const chunks = answer.match(/.{1,24}/gs) || [answer];
          let i = 0;
          const tick = () => {
            if (i >= chunks.length) {
              send({ id, object: "chat.completion.chunk", created: Math.floor(Date.now() / 1000), model, choices: [{ index: 0, delta: {}, finish_reason: "stop" }], usage });
              controller.enqueue(enc2.encode("data: [DONE]\n\n"));
              controller.close();
              waitUntilSafe(env, recordUsage(db, C, k.user_id, k.id, model, usage, 200, 140).catch(() => {}));
              return;
            }
            send({ id, object: "chat.completion.chunk", created: Math.floor(Date.now() / 1000), model, choices: [{ index: 0, delta: { content: chunks[i++] }, finish_reason: null }] });
            setTimeout(tick, 15);
          };
          setTimeout(tick, 60);
        },
      });
      return new Response(stream, { headers: { "Content-Type": "text/event-stream; charset=utf-8", "Cache-Control": "no-cache, no-transform", "X-Accel-Buffering": "no" } });
    }
    const c = await recordUsage(db, C, k.user_id, k.id, model, usage, 200, Date.now() - t0);
    return RETURN_JSON({ id: "chatcmpl-" + randHex(8), object: "chat.completion", created: Math.floor(Date.now() / 1000), model, choices: [{ index: 0, message: { role: "assistant", content: answer }, finish_reason: "stop" }], usage: { ...usage, cost_vnd: c.costVnd } });
  }

  // THẬT: tráo key
  if (wantStream) body.stream_options = { ...(body.stream_options || {}), include_usage: true };
  let up;
  try {
    up = await fetch(`${C.MEOAI_BASE_URL}/chat/completions`, { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${C.MEOAI_API_KEY}`, Accept: wantStream ? "text/event-stream" : "application/json" }, body: JSON.stringify(body) });
  } catch (e) { return RETURN_JSON({ error: { message: "Upstream không phản hồi: " + e.message, type: "upstream_error" } }, 502); }

  if (wantStream && up.ok) {
    const reader = up.body.getReader();
    const stream = new ReadableStream({
      async start(controller) {
        let buf = "", usage = null, ttft = 0;
        const tagFilter = createTagStreamFilter();
        try {
          while (true) {
            const { done, value } = await reader.read(); if (done) break;
            if (!ttft) ttft = Date.now() - t0;
            buf += dec.decode(value, { stream: true });
            let nl;
            const outEvents = [];
            while ((nl = buf.indexOf("\n")) >= 0) {
              const line = buf.slice(0, nl).trim(); buf = buf.slice(nl + 1);
              if (line.startsWith("data:")) {
                const pl = line.slice(5).trim();
                if (pl && pl !== "[DONE]") {
                  try {
                    const j = JSON.parse(pl);
                    j.model = model;
                    if (j.usage) usage = j.usage;
                    // Lọc mọi trường nội dung qua filter có tail buffer (bắt nhãn bị cắt chunk)
                    if (Array.isArray(j.choices)) {
                      for (const ch of j.choices) {
                        if (!ch || !ch.delta) continue;
                        for (const field of ["content", "reasoning_content", "reasoning", "thinking"]) {
                          if (typeof ch.delta[field] === "string") {
                            const r = tagFilter.push(ch.delta[field]);
                            ch.delta[field] = r.out;
                          }
                        }
                      }
                    }
                    outEvents.push("data: " + JSON.stringify(j) + "\n\n");
                  } catch { outEvents.push(line + "\n\n"); }
                } else { outEvents.push("data: [DONE]\n\n"); }
              }
            }
            if (outEvents.length) controller.enqueue(enc.encode(outEvents.join("")));
          }
          // flush phần tail còn lại (nếu có) thành 1 event trước khi đóng
          const rest = tagFilter.flush();
          if (rest) {
            try {
              const finalEvt = { choices: [{ index: 0, delta: { content: rest }, finish_reason: null }] };
              controller.enqueue(enc.encode("data: " + JSON.stringify(finalEvt) + "\n\n"));
            } catch {}
          }
        } catch {}
        controller.close();
        waitUntilSafe(env, recordUsage(db, C, k.user_id, k.id, model, usage || { prompt_tokens: 0, completion_tokens: 0 }, up.status, ttft).catch(() => {}));
      },
    });
    return new Response(stream, { headers: { "Content-Type": "text/event-stream; charset=utf-8", "Cache-Control": "no-cache, no-transform", "X-Accel-Buffering": "no" } });
  }

  const text = await up.text();
  let data; try { data = JSON.parse(text); } catch { return new Response(text, { status: up.status, headers: { "Content-Type": "application/json" } }); }
  if (up.ok) await recordUsage(db, C, k.user_id, k.id, model, data.usage || { prompt_tokens: 0, completion_tokens: 0 }, up.status, Date.now() - t0);
  // Bóc mọi nhãn nhận diện upstream khỏi mọi trường nội dung trước khi trả khách
  scrubResponsePayload(data);
  try { if (data && typeof data === "object") data.model = model; } catch {}
  return RETURN_JSON(data, up.status);
}

// ============================================================
// AUTH SESSION
// ============================================================
function sessionCookie(token, days = 30) { return `nw_session=${encodeURIComponent(token)}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${60 * 60 * 24 * days}`; }
async function getUser(req, env, db, C) {
  const token = getBearer(req) || getCookie(req, "nw_session");
  if (!token) return null;
  const p = await verifyJwt(token, C.JWT_SECRET);
  if (!p?.uid) return null;
  const u = await db.getUser(p.uid);
  return u || null;
}
async function createSession(db, env, C, userId, remember = true) {
  if (!C.JWT_SECRET || String(C.JWT_SECRET).length < 16) throw new Error("JWT_SECRET chưa cấu hình");
  const days = remember ? 30 : 1;
  const token = await signJwt({ uid: userId, jti: randHex(12) }, C.JWT_SECRET, 60 * 60 * 24 * days);
  const sid = await db.nextId("sess");
  await db.pushArr("sessions", { id: sid, user_id: userId, jti: randHex(8), user_agent: "", ip: "", created_at: db.nowIso(), expires_at: new Date(Date.now() + days * 86400000).toISOString() }, 1000);
  return { token, days };
}

// ============================================================
// API ROUTES
// ============================================================
async function apiRoutes(req, env, db, url, path, method, C) {
  const p = path.startsWith("/api/upstream/") ? "/api/meoai/" + path.slice("/api/upstream/".length) : path;
  const safeJson = async () => (await req.json().catch(() => ({}))) || {};

  // ---- MEOAI PUBLIC INSIGHTS (proxy, public + cache 60s) ----
  // 3 tính năng học theo meoai.top: xếp hạng model, trạng thái model, catalog model.
  if (p === "/api/meoai/leaderboard" && method === "GET") {
    let cached = null;
    try { cached = await caches.default.match(new Request(url.origin + "/api/meoai/leaderboard?period=" + (url.searchParams.get("period") || "24h"))); } catch {}
    if (cached) return cached;
    const period = (url.searchParams.get("period") || "24h").toLowerCase();
    const allowed = ["1h", "24h", "7d", "30d", "all"];
    const per = allowed.includes(period) ? period : "24h";
    const sort = url.searchParams.get("sort") || "requests";
    const mode = url.searchParams.get("mode") || "models";
    const up = "https://meoai.top/api/public/model-leaderboard?period=" + encodeURIComponent(per) + "&sort=" + encodeURIComponent(sort) + "&mode=" + encodeURIComponent(mode);
    try {
      const r = await fetch(up, { headers: { "accept": "application/json", "user-agent": "aiapigiare-gateway" } });
      if (!r.ok) return RETURN_JSON({ error: "Không lấy được dữ liệu xếp hạng (upstream " + r.status + ")" }, 502);
      const data = scrubUpstreamBranding(await r.json());
      const resp = RETURN_JSON(data, 200, { "Cache-Control": "public, max-age=60, s-maxage=60" });
      try { await caches.default.put(new Request(url.origin + "/api/upstream/leaderboard?period=" + per), resp.clone()); } catch {}
      return resp;
    } catch (e) { return RETURN_JSON({ error: "Không lấy được dữ liệu xếp hạng" }, 502); }
  }
  if (p === "/api/meoai/status" && method === "GET") {
    let cached = null;
    try { cached = await caches.default.match(new Request(url.origin + "/api/upstream/status")); } catch {}
    if (cached) return cached;
    try {
      const r = await fetch("https://api.meoai.top/v1/models/status", { headers: { "accept": "application/json", "user-agent": "aiapigiare-gateway" } });
      if (!r.ok) return RETURN_JSON({ error: "Không lấy được dữ liệu trạng thái (upstream " + r.status + ")" }, 502);
      const data = scrubUpstreamBranding(await r.json());
      const resp = RETURN_JSON(data, 200, { "Cache-Control": "public, max-age=20, s-maxage=20" });
      try { await caches.default.put(new Request(url.origin + "/api/upstream/status"), resp.clone()); } catch {}
      return resp;
    } catch (e) { return RETURN_JSON({ error: "Không lấy được dữ liệu trạng thái" }, 502); }
  }
  if ((p === "/api/meoai/models" || p === "/api/meoai/catalog") && method === "GET") {
    let cached = null;
    try { cached = await caches.default.match(new Request(url.origin + "/api/upstream/models")); } catch {}
    if (cached) return cached;
    try {
      const r = await fetch("https://meoai.top/api/public/models", { headers: { "accept": "application/json", "user-agent": "aiapigiare-gateway" } });
      if (!r.ok) return RETURN_JSON({ error: "Không lấy được catalog model (upstream " + r.status + ")" }, 502);
      const data = await r.json();
      const list = (data.models || []).map((m) => ({
        id: m.id, name: m.name, provider: m.providerName || m.providerId || "", provider_slug: m.providerSlug || m.providerId || "",
        context_tokens: m.contextTokens || 0, context_label: m.contextLabel || "", max_output_tokens: m.maxOutputTokens || 0, max_output_label: m.maxOutputLabel || "",
        input_per_1m: Number(m.inputVndPer1M || 0), output_per_1m: Number(m.outputVndPer1M || 0), cache_per_1m: Number(m.cacheReadVndPer1M || 0),
        is_free: !!m.isFree, vision: !!m.vision, reasoning: !!m.reasoning, tools: !!m.tools, jailbreak: m.isJailbreak === true || /-jb$/.test(m.id),
        best_for: m.bestFor || [], description: m.description || "", icon_url: m.iconUrl || null, enabled: m.enabled !== false,
      }));
      const resp = RETURN_JSON(scrubUpstreamBranding({ models: list, generated_at: new Date().toISOString(), currency: "VND" }), 200, { "Cache-Control": "public, max-age=60, s-maxage=60" });
      try { await caches.default.put(new Request(url.origin + "/api/upstream/models"), resp.clone()); } catch {}
      return resp;
    } catch (e) { return RETURN_JSON({ error: "Không lấy được catalog model" }, 502); }
  }

  // ---- AUTH ----
  if (p === "/api/auth/register" && method === "POST") {
    const b = await safeJson();
    const email = String(b.email || "").trim().toLowerCase();
    if (!isLoginId(email)) return RETURN_JSON({ error: "Email hoặc tên đăng nhập không hợp lệ" }, 400);
    if (C.GMAIL_ONLY && !/@gmail\.com$/i.test(email)) return RETURN_JSON({ error: "Chỉ cho phép @gmail.com" }, 400);
    if (!b.password || String(b.password).length < 6) return RETURN_JSON({ error: "Mật khẩu tối thiểu 6 ký tự" }, 400);
    if (await db.getUserByEmail(email)) return RETURN_JSON({ error: "Email đã được đăng ký" }, 409);
    const id = await db.nextId("u");
    const user = { id, email, name: String(b.name || "").trim(), password_hash: await hashPassword(b.password), balance_vnd: 0, role: "user", default_model: "deepseek/deepseek-v4.1-flash-1214", status: "active", created_at: db.nowIso() };
    await db.putUser(user);
    const { token, days } = await createSession(db, env, C, id);
    return RETURN_JSON({ ok: true, user: { id, email, name: user.name, balance_vnd: 0, role: "user" }, token }, 200, { "Set-Cookie": sessionCookie(token, days) });
  }
  if (p === "/api/auth/login" && method === "POST") {
    const b = await safeJson();
    const email = String(b.email || "").trim().toLowerCase();
    if (C.GMAIL_ONLY && email && !/@gmail\.com$/i.test(email)) return RETURN_JSON({ error: "Chỉ cho phép @gmail.com" }, 400);
    const ip = req.headers.get("CF-Connecting-IP") || "0";
    const rlKey = "rl:login:" + email;
    { const prev = P2(await db.kvGet(rlKey));
      if (prev && prev.n >= 10 && Date.now() - prev.t < 600000) return RETURN_JSON({ error: "Quá nhiều lần đăng nhập sai, thử lại sau 10 phút" }, 429); }
    const user = await db.getUserByEmail(email);
    if (!user || !(await verifyPassword(b.password || "", user.password_hash))) {
      try { const prev = P2(await db.kvGet(rlKey)) || { n: 0, t: Date.now() }; if (Date.now() - prev.t > 600000) { prev.n = 0; prev.t = Date.now(); } prev.n++; await db.kvPut(rlKey, JSON.stringify(prev)); } catch {}
      return RETURN_JSON({ error: "Sai email hoặc mật khẩu" }, 401);
    }
    if (user.status !== "active") return RETURN_JSON({ error: "Tài khoản đã bị khóa" }, 403);
    try { await db.kvDel(rlKey); } catch {}
    const { token, days } = await createSession(db, env, C, user.id, b.remember !== false);
    return RETURN_JSON({ ok: true, user: { id: user.id, email: user.email, name: user.name, balance_vnd: user.balance_vnd, role: user.role, default_model: user.default_model }, token }, 200, { "Set-Cookie": sessionCookie(token, days) });
  }
  if (p === "/api/auth/logout" && method === "POST") return RETURN_JSON({ ok: true }, 200, { "Set-Cookie": "nw_session=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0" });
  if (p === "/api/auth/session") {
    const u = await getUser(req, env, db, C);
    if (!u) return RETURN_JSON({ authenticated: false });
    return RETURN_JSON({ authenticated: true, user: { id: u.id, name: u.name || u.email.split("@")[0], email: u.email, balance_usd: +(Number(u.balance_vnd) / C.USD_RATE).toFixed(2), balance_vnd: u.balance_vnd, balance_tokens: Math.max(0, Math.round(Number(u.balance_vnd || 0) * (1000000 / 42))), role: u.role } });
  }
  if (p === "/api/auth/google/status") return RETURN_JSON({ configured: !!C.GOOGLE_CLIENT_ID, demo: !C.GOOGLE_CLIENT_ID });
  if (p === "/api/auth/google") {
    const state = randHex(16);
    if (C.GOOGLE_CLIENT_ID) {
      const params = new URLSearchParams({ client_id: C.GOOGLE_CLIENT_ID, redirect_uri: C.GOOGLE_REDIRECT_URI, response_type: "code", scope: "openid email profile", state, access_type: "online", prompt: "select_account" });
      return Response.redirect(`https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`, 302);
    }
    // Chưa cấu hình Google OAuth -> báo lỗi, không tự tạo user giả
    return Response.redirect(`${C.PUBLIC_BASE_URL}/login?error=google_not_configured`, 302);
  }
  if (p === "/api/auth/google/callback") {
    const u = new URL(req.url);
    const state = u.searchParams.get("state") || "";
    const code = u.searchParams.get("code") || "";
    const demo = u.searchParams.get("demo") === "1";
    const fail = (msg) => Response.redirect(`${C.PUBLIC_BASE_URL}/login?error=${encodeURIComponent(msg)}`, 302);

    let email = "", name = "", picture = "";
    if (demo || !C.GOOGLE_CLIENT_ID) {
      const n = Math.floor(1000 + Math.random() * 9000);
      email = `google.user${n}@gmail.com`;
      name = `Google User ${n}`;
    } else {
      if (!code) return fail("google_cancelled");
      try {
        const tr = await fetch("https://oauth2.googleapis.com/token", {
          method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
          body: new URLSearchParams({ code, client_id: C.GOOGLE_CLIENT_ID, client_secret: C.GOOGLE_CLIENT_SECRET, redirect_uri: C.GOOGLE_REDIRECT_URI, grant_type: "authorization_code" }),
        });
        if (!tr.ok) return fail("google_token_failed");
        const tj = await tr.json();
        const ur = await fetch("https://www.googleapis.com/oauth2/v3/userinfo", { headers: { Authorization: `Bearer ${tj.access_token}` } });
        if (!ur.ok) return fail("google_profile_failed");
        const ui = await ur.json();
        if (!ui.email) return fail("google_profile_failed");
        if (ui.email_verified === false) return fail("email_unverified");
        email = String(ui.email).toLowerCase();
        name = ui.name || email.split("@")[0];
        picture = ui.picture || "";
      } catch (e) { return fail("google_token_failed"); }
    }
    if (C.GMAIL_ONLY && !/@gmail\.com$/i.test(email)) return fail("gmail_only");

    // Tạo hoặc đăng nhập user
    let user = await db.getUserByEmail(email);
    if (!user) {
      const id = await db.nextId("u");
      user = { id, email, name, password_hash: await hashPassword(randHex(24)), balance_vnd: 0, role: email === String(C.ADMIN_EMAIL).toLowerCase() ? "admin" : "user", default_model: "deepseek/deepseek-v4.1-flash-1214", status: "active", created_at: db.nowIso(), avatar: picture };
      await db.putUser(user);
      // tạo sẵn 1 API key mặc định cho user mới (để gọi ngay)
      const kid = await db.nextId("k");
      await db.putKey({ id: kid, user_id: id, name: "Key mặc định", key_value: C.KEY_PREFIX + randHex(16), status: "active", created_at: db.nowIso() });
    } else if (user.status !== "active") return fail("account_suspended");

    const { token, days } = await createSession(db, env, C, user.id, true);
    return new Response(null, { status: 302, headers: { Location: `${C.PUBLIC_BASE_URL}/dashboard`, "Set-Cookie": sessionCookie(token, days) } });
  }

  const user = await getUser(req, env, db, C);
  if (user && user.status !== "active") return RETURN_JSON({ error: "Tài khoản đã bị khóa" }, 403);

  // ---- ME ----
  if (p === "/api/me" && user) {
    if (method === "GET") return RETURN_JSON({ user: { id: user.id, email: user.email, name: user.name, balance_vnd: user.balance_vnd, balance_tokens: Math.max(0, Math.round(Number(user.balance_vnd || 0) * (1000000 / 42))), role: user.role, default_model: user.default_model, status: user.status, created_at: user.created_at } });
    if (method === "PATCH") {
      const b = await safeJson();
      let dirty = false;
      if (b.default_model) { user.default_model = String(b.default_model); dirty = true; }
      if (typeof b.name === "string" && b.name.trim()) { user.name = b.name.trim().slice(0, 60); dirty = true; }
      if (dirty) await db.putUser(user);
      return RETURN_JSON({ ok: true });
    }
  }
  if (p === "/api/me/profile" && user) {
    const keys = (await db.listKeys()).filter((k) => k.user_id === user.id && k.status === "active").length;
    const txs = (await db.getArr("txs")).filter((t) => t.user_id === user.id);
    const logs = (await db.getArr("logs")).filter((l) => l.user_id === user.id);
    return RETURN_JSON({ user: { id: user.id, email: user.email, name: user.name, balance_vnd: user.balance_vnd, role: user.role, status: user.status, created_at: user.created_at, balance_usd: +(Number(user.balance_vnd) / C.USD_RATE).toFixed(2) }, stats: { active_keys: keys, total_topup_vnd: txs.reduce((s, t) => s + Number(t.amount_vnd || 0), 0), total_topup_count: txs.length, total_requests: logs.length } });
  }
  if (p === "/api/me/password" && method === "POST" && user) {
    const b = await safeJson();
    if (!b.new_password || String(b.new_password).length < 6) return RETURN_JSON({ error: "Mật khẩu mới tối thiểu 6 ký tự" }, 400);
    if (!(await verifyPassword(b.current_password || "", user.password_hash))) return RETURN_JSON({ error: "Mật khẩu hiện tại không đúng" }, 400);
    user.password_hash = await hashPassword(b.new_password);
    await db.putUser(user);
    return RETURN_JSON({ ok: true });
  }
  if (p === "/api/me/sessions" && user) {
    const s = (await db.getArr("sessions")).filter((x) => x.user_id === user.id).slice(-20).reverse();
    return RETURN_JSON({ sessions: s });
  }
  if (p.startsWith("/api/me/sessions/") && method === "DELETE" && user) {
    const id = Number(p.split("/").pop());
    const arr = await db.getArr("sessions");
    await db.setArr("sessions", arr.filter((x) => !(x.id === id && x.user_id === user.id)));
    return RETURN_JSON({ ok: true });
  }

  // ---- MODELS ----
  if (p === "/api/models") {
    // Cache 60s ở edge để trang chủ load nhanh (chỉ 1 KV read thay vì mỗi lần)
    let cached = null;
    try { cached = await caches.default.match(new Request(url.origin + "/api/models")); } catch {}
    if (cached) return cached;
    const models = (await db.getModels()).filter((m) => m.active !== 0).sort((a, b) => (a.sort_order || 0) - (b.sort_order || 0));
    const list = models.map((m) => ({
      id: m.id, object: "model", name: m.name || m.id,
      // GIÁ CỐ ĐỊNH: mọi model 42đ/1M (1.000đ = 23.809.523 token); riêng qwen 650đ/1M (1.000đ = 1.538.461 token)
      input_per_1m: +(Number(m.input_cost_usd) || 42).toFixed(2),
      output_per_1m: +(Number(m.output_cost_usd) || 42).toFixed(2),
      cache_per_1m: +(Number(m.cache_cost_usd) || 42).toFixed(2),
      currency: "VND",
      rate_tokens_per_vnd: Math.round(1e6 / (Number(m.input_cost_usd) || 42)),
      rate_vnd_per_1m: +(Number(m.input_cost_usd) || 42).toFixed(2),
      context_window: m.context_window || "1M", max_out: m.max_out || "64K", variant: m.variant || "Bản gốc", tag: m.tag || "",
      description: m.description || "", provider: m.provider || "",
      coding_avg_per_1m: +(Number(m.input_cost_usd) || 42).toFixed(2),
    }));
    const resp = RETURN_JSON({ models: list, currency: "VND", markup: C.MARKUP, usd_rate: C.USD_RATE, rate_tokens_per_vnd: 23810, rate_label: "1.000đ = 23.809.523 token (42đ/1M)" }, 200, { "Cache-Control": "public, max-age=60, s-maxage=60" });
    try { await caches.default.put(new Request(url.origin + "/api/models"), resp.clone()); } catch {}
    return resp;
  }

  // ---- KEYS ----
  if (p === "/api/keys" && user) {
    const keys = (await db.listKeys()).filter((k) => k.user_id === user.id).sort((a, b) => b.id - a.id);
    return RETURN_JSON({ keys });
  }
  if (p === "/api/keys/create" && method === "POST" && user) {
    const b = await safeJson();
    const mine = (await db.listKeys()).filter((k) => k.user_id === user.id);
    if (mine.length >= 20) return RETURN_JSON({ error: "Tối đa 20 key mỗi tài khoản" }, 400);
    const id = await db.nextId("k");
    // Fields mới: rpm_limit (request/phút), budget_limit_vnd (giới hạn chi tiêu tháng, 0 = không giới hạn), expires_at (ISO date, null = không hết hạn), expires_enabled (bật/tắt hạn)
    const rpm = Math.max(0, Number(b.rpm_limit || 0));
    const budget = Math.max(0, Number(b.budget_limit_vnd || 0));
    const expiresEnabled = b.expires_enabled === true || b.expires_enabled === "true";
    const expiresAt = expiresEnabled && b.expires_at ? String(b.expires_at) : null;
    const key = {
      id, user_id: user.id, name: String(b.name || "Key mới").trim() || "Key mới",
      key_value: C.KEY_PREFIX + randHex(16), status: "active",
      rpm_limit: rpm, budget_limit_vnd: budget, expires_enabled: expiresEnabled, expires_at: expiresAt,
      created_at: db.nowIso(),
    };
    await db.putKey(key);
    return RETURN_JSON({ ok: true, key });
  }
  if (p.startsWith("/api/keys/") && method === "PATCH" && user) {
    const id = Number(p.split("/").pop());
    const k = await db.getKey(id);
    if (!k || k.user_id !== user.id) return RETURN_JSON({ error: "Không tìm thấy key" }, 404);
    const b = await safeJson();
    // Đổi tên key
    if (typeof b.name === "string" && b.name.trim()) k.name = b.name.trim().slice(0, 60);
    // Bật/tắt trạng thái
    if (typeof b.status === "string") k.status = b.status === "active" ? "active" : "disabled";
    // Giới hạn RPM
    if (typeof b.rpm_limit !== "undefined") k.rpm_limit = Math.max(0, Number(b.rpm_limit || 0));
    // Giới hạn chi tiêu tháng (VND)
    if (typeof b.budget_limit_vnd !== "undefined") k.budget_limit_vnd = Math.max(0, Number(b.budget_limit_vnd || 0));
    // Bật/tắt hạn sử dụng + ngày hết hạn
    if (typeof b.expires_enabled !== "undefined") k.expires_enabled = b.expires_enabled === true || b.expires_enabled === "true";
    if (typeof b.expires_at !== "undefined") k.expires_at = b.expires_at || null;
    await db.putKey(k);
    return RETURN_JSON({ ok: true, key: k });
  }
  if (p.startsWith("/api/keys/") && method === "DELETE" && user) {
    const id = Number(p.split("/").pop());
    const k = await db.getKey(id);
    if (!k || k.user_id !== user.id) return RETURN_JSON({ error: "Không tìm thấy key" }, 404);
    await db.delKey(k);
    return RETURN_JSON({ ok: true });
  }

  // ---- OVERVIEW ----
  if (p === "/api/overview" && user) {
    { const c = OVERVIEW_CACHE.get(user.id); if (c && Date.now() - c.t < 5000) return RETURN_JSON({ ...c.d, user: { ...c.d.user, balance_vnd: user.balance_vnd, balance_tokens: Math.max(0, Math.round(Number(user.balance_vnd || 0) * (1000000 / 42))), balance_usd: +(Number(user.balance_vnd) / C.USD_RATE).toFixed(2) } }); }
    const logs = (await db.getArr("logs")).filter((l) => l.user_id === user.id);
    const tok = (l) => Number(l.input_tokens || 0) + Number(l.output_tokens || 0);
    const agg = (arr) => ({ reqs: arr.length, input_tokens: arr.reduce((s, l) => s + Number(l.input_tokens || 0), 0), output_tokens: arr.reduce((s, l) => s + Number(l.output_tokens || 0), 0), cache_tokens: arr.reduce((s, l) => s + Number(l.cache_tokens || 0), 0), tokens: arr.reduce((s, l) => s + tok(l), 0), cost: +arr.reduce((s, l) => s + Number(l.cost_vnd || 0), 0).toFixed(4) });
    const now = new Date();
    const todayStr = now.toISOString().slice(0, 10);
    const monthStr = now.toISOString().slice(0, 7);
    const yearStr = now.toISOString().slice(0, 4);
    const all = agg(logs);
    const today = agg(logs.filter((l) => String(l.created_at || "").slice(0, 10) === todayStr));
    const month = agg(logs.filter((l) => String(l.created_at || "").slice(0, 7) === monthStr));
    const year = agg(logs.filter((l) => String(l.created_at || "").slice(0, 4) === yearStr));
    // series 30 ngày gần nhất + 12 tháng gần nhất
    const days = [];
    for (let i = 29; i >= 0; i--) {
      const d = new Date(Date.now() - i * 86400000).toISOString().slice(0, 10);
      const dl = logs.filter((l) => String(l.created_at || "").slice(0, 10) === d);
      days.push({ d, reqs: dl.length, tokens: dl.reduce((s, l) => s + tok(l), 0), cost: +dl.reduce((s, l) => s + Number(l.cost_vnd || 0), 0).toFixed(2) });
    }
    const months = [];
    for (let i = 11; i >= 0; i--) {
      const dt = new Date(now.getFullYear(), now.getMonth() - i, 1);
      const ym = dt.toISOString().slice(0, 7);
      const dl = logs.filter((l) => String(l.created_at || "").slice(0, 7) === ym);
      months.push({ ym, reqs: dl.length, tokens: dl.reduce((s, l) => s + tok(l), 0), cost: +dl.reduce((s, l) => s + Number(l.cost_vnd || 0), 0).toFixed(2) });
    }
    const years = [];
    const yset = new Set(logs.map((l) => String(l.created_at || "").slice(0, 4)).filter(Boolean));
    yset.add(yearStr);
    [...yset].sort().forEach((y) => { const dl = logs.filter((l) => String(l.created_at || "").slice(0, 4) === y); years.push({ y, ...agg(dl) }); });
    const byModelMap = {};
    for (const l of logs) { const m = l.model; byModelMap[m] = byModelMap[m] || { model: m, reqs: 0, tokens: 0, cost: 0 }; byModelMap[m].reqs++; byModelMap[m].tokens += tok(l); byModelMap[m].cost += Number(l.cost_vnd || 0); }
    const byModel = Object.values(byModelMap).map((x) => ({ ...x, cost: +x.cost.toFixed(2) })).sort((a, b) => b.cost - a.cost).slice(0, 8);
    const keys = (await db.listKeys()).filter((k) => k.user_id === user.id).sort((a, b) => b.id - a.id);
    // Thống kê theo API key (tất cả thời gian + tháng này + hôm nay)
    const byKeyMap = {};
    for (const l of logs) {
      const kid = l.api_key_id;
      if (!byKeyMap[kid]) byKeyMap[kid] = { api_key_id: kid, reqs: 0, tokens: 0, cost: 0, today_reqs: 0, today_tokens: 0, today_cost: 0, month_reqs: 0, month_tokens: 0, month_cost: 0 };
      const x = byKeyMap[kid]; x.reqs++; x.tokens += tok(l); x.cost += Number(l.cost_vnd || 0);
      const ds = String(l.created_at || "");
      if (ds.slice(0, 10) === todayStr) { x.today_reqs++; x.today_tokens += tok(l); x.today_cost += Number(l.cost_vnd || 0); }
      if (ds.slice(0, 7) === monthStr) { x.month_reqs++; x.month_tokens += tok(l); x.month_cost += Number(l.cost_vnd || 0); }
    }
    const byKey = keys.map((k) => {
      const x = byKeyMap[k.id] || { reqs: 0, tokens: 0, cost: 0, today_reqs: 0, today_tokens: 0, today_cost: 0, month_reqs: 0, month_tokens: 0, month_cost: 0 };
      return { ...k, reqs: x.reqs, tokens: x.tokens, cost: +x.cost.toFixed(2), today_reqs: x.today_reqs, today_tokens: x.today_tokens, today_cost: +x.today_cost.toFixed(2), month_reqs: x.month_reqs, month_tokens: x.month_tokens, month_cost: +x.month_cost.toFixed(2), spent_month_vnd: +x.month_cost.toFixed(2) };
    });
    const recent = logs.slice(-10).reverse();
    const __ov = {
      user: { id: user.id, name: user.name || user.email.split("@")[0], email: user.email, balance_vnd: user.balance_vnd, balance_tokens: Math.max(0, Math.round(Number(user.balance_vnd || 0) * (1000000 / 42))), balance_usd: +(Number(user.balance_vnd) / C.USD_RATE).toFixed(2), role: user.role, last_request: (logs.length ? logs[logs.length - 1].created_at : null) },
      kpi: { requests: all.reqs, input_tokens: all.input_tokens, output_tokens: all.output_tokens, cache_tokens: all.cache_tokens, cache_hit_rate: all.input_tokens > 0 ? Math.round((all.cache_tokens / all.input_tokens) * 1000) / 10 : 0, total_cost_vnd: all.cost, total_tokens: all.tokens },
      today, month, year, all,
      series: days, months, years, byModel, byKey, recent, keys: byKey.map((k) => ({ ...k })),
    };
    OVERVIEW_CACHE.set(user.id, { t: Date.now(), d: __ov });
    return RETURN_JSON(__ov);
  }

  // ---- REQUESTS LOG ----
  if (p === "/api/requests" && user) {
    const page = Math.max(1, Number(url.searchParams.get("page") || 1));
    const limit = Math.min(100, Math.max(1, Number(url.searchParams.get("limit") || 20)));
    const model = url.searchParams.get("model");
    const keys = (await db.listKeys()).reduce((m, k) => (m[k.id] = k, m), {});
    let rows = (await db.getArr("logs")).filter((l) => l.user_id === user.id);
    if (model) rows = rows.filter((l) => String(l.model).includes(model));
    rows = rows.sort((a, b) => b.id - a.id);
    const total = rows.length;
    const sliced = rows.slice((page - 1) * limit, page * limit).map((l) => ({ ...l, key_name: keys[l.api_key_id]?.name || "—" }));
    return RETURN_JSON({ rows: sliced, total, page, limit });
  }

  // ---- CHATS ----
  if (p === "/api/chats" && user) {
    if (method === "GET") {
      const chats = (await db.listChats()).filter((c) => c.user_id === user.id).sort((a, b) => String(b.updated_at).localeCompare(String(a.updated_at))).slice(0, 30).map((c) => ({ id: c.id, title: c.title, created_at: c.created_at, updated_at: c.updated_at }));
      return RETURN_JSON({ chats });
    }
    if (method === "POST") {
      const b = await safeJson();
      const id = await db.nextId("c");
      const c = { id, user_id: user.id, title: String(b.title || "Cuộc trò chuyện mới").slice(0, 80), messages: "[]", created_at: db.nowIso(), updated_at: db.nowIso() };
      await db.putChat(c);
      return RETURN_JSON({ ok: true, id });
    }
  }
  if (p.startsWith("/api/chats/") && user) {
    const id = Number(p.split("/").pop());
    const c = await db.getChat(id);
    if (!c || c.user_id !== user.id) return RETURN_JSON({ error: "Không tìm thấy chat" }, 404);
    if (method === "GET") return RETURN_JSON({ chat: { ...c, messages: JSON.parse(c.messages || "[]") } });
    if (method === "PUT") {
      const b = await safeJson();
      c.messages = JSON.stringify(b.messages || []);
      if (b.title) c.title = String(b.title).slice(0, 80);
      c.updated_at = db.nowIso();
      await db.putChat(c);
      return RETURN_JSON({ ok: true });
    }
    if (method === "DELETE") { await db.delChat(id); return RETURN_JSON({ ok: true }); }
  }

  // ---- PLAYGROUND ----
  if (p === "/api/playground" && method === "POST" && user) {
    const b = await safeJson();
    const k = (await db.listKeys()).filter((x) => x.user_id === user.id && x.status === "active").sort((a, b2) => a.id - b2.id)[0];
    if (!k) return RETURN_JSON({ error: "Bạn chưa có API Key đang hoạt động." }, 400);
    const fakeReq = new Request(url.origin + "/v1/chat/completions", { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${k.key_value}` }, body: JSON.stringify({ model: b.model, messages: b.messages, temperature: b.temperature, max_tokens: b.max_tokens, stream: false }) });
    return await chatCompletions(fakeReq, env, db, C, url);
  }

  // ---- BILLING ----
  if (p === "/api/billing/info") return RETURN_JSON({ bank_id: C.BANK_ID, bank_account: C.BANK_ACCOUNT, bank_name: C.BANK_NAME, account_name: C.ACCOUNT_NAME, usd_rate: C.USD_RATE, markup: C.MARKUP, min_balance_vnd: C.MIN_BALANCE_VND, min_topup_vnd: 20000, rate_tokens_per_vnd: 23810, rate_label: "1.000đ = 23.809.523 token (42đ/1M)" });
  if (p === "/api/billing/invoices" && user) return RETURN_JSON({ invoices: (await db.getArr("txs")).filter((t) => t.user_id === user.id).sort((a, b) => b.id - a.id).slice(0, 50) });
  if (p === "/api/billing/qr" && user) {
    const amount = Math.max(20000, Number(url.searchParams.get("amount") || 20000));
    const memo = `SEVQR NAP ${user.id}`;
    return RETURN_JSON({ qr: `https://img.vietqr.io/image/${C.BANK_ID}-${C.BANK_ACCOUNT}-compact2.png?amount=${amount}&addInfo=${encodeURIComponent(memo)}&accountName=${encodeURIComponent(C.ACCOUNT_NAME)}`, memo, amount, bank: C.BANK_NAME, account: C.BANK_ACCOUNT, account_name: C.ACCOUNT_NAME });
  }
    if (p === "/api/billing/check" && user) {
    const since = Number(url.searchParams.get("since") || 0);
    const txs = (await db.getArr("txs")).filter((x) => x.user_id === user.id);
    const fresh = txs.filter((x) => Number(x.id) > since).sort((a, b) => a.id - b.id);
    const u2 = await db.getUser(user.id);
    return RETURN_JSON({ balance_vnd: u2 ? u2.balance_vnd : user.balance_vnd, tx_count: txs.length, new_txs: fresh, latest_id: txs.reduce((mx, x) => Math.max(mx, Number(x.id) || 0), 0), server_time: db.nowIso() });
  }
  if (p === "/api/giftcodes/redeem" && method === "POST" && user) {
    const { code } = await safeJson();
    const c2 = String(code || "").trim().toUpperCase();
    const gcs = await db.getArr("giftcodes");
    const gc = gcs.find((g) => g.code === c2);
    if (!gc || !gc.active) return RETURN_JSON({ error: "Gift code không hợp lệ" }, 400);
    if (gc.used_count >= gc.max_uses) return RETURN_JSON({ error: "Gift code đã hết lượt" }, 409);
    const redemptions = await db.getArr("redemptions");
    if (redemptions.some((r) => r.code === c2 && r.user_id === user.id)) return RETURN_JSON({ error: "Bạn đã dùng gift code này" }, 409);
    gc.used_count++;
    await db.setArr("giftcodes", gcs);
    const txId = await db.nextId("tx");
    await db.pushArr("txs", { id: txId, tx_ref: `GIFT_${c2}_${user.id}_${Date.now()}`, user_id: user.id, amount_vnd: gc.amount_vnd, description: `Gift code ${c2}`, created_at: db.nowIso() });
    await db.pushArr("redemptions", { code: c2, user_id: user.id, amount_vnd: gc.amount_vnd, created_at: db.nowIso() });
    user.balance_vnd = Number(user.balance_vnd || 0) + Number(gc.amount_vnd);
    await db.putUser(user);
    return RETURN_JSON({ ok: true, amount_vnd: gc.amount_vnd, code: c2 });
  }
  if (p === "/api/giftcodes/history" && user) {
    return RETURN_JSON({ history: (await db.getArr("redemptions")).filter((r) => r.user_id === user.id).reverse() });
  }

  // ---- WEBHOOK ----
  if (p === "/api/webhook/sepay" && method === "POST") {
    const secret = (req.headers.get("Authorization") || "").replace(/^(Apikey|Bearer)\s+/i, "") || url.searchParams.get("secret") || "";
    if (C.WEBHOOK_SECRET && secret !== C.WEBHOOK_SECRET) return RETURN_JSON({ error: "Invalid webhook secret" }, 401);
    const b = await safeJson();
    const txRef = String(b.referenceCode || b.tx_ref || b.id || b.reference || b.transactionId || `auto_${Date.now()}_${randHex(4)}`);
    const amount = Number(b.transferAmount ?? b.amount ?? b.amount_vnd ?? 0);
    const desc = String(b.content ?? b.description ?? "");
    const txType = String(b.transferType ?? b.type ?? "in").toLowerCase();
    if (!amount || amount <= 0) return RETURN_JSON({ error: "Số tiền không hợp lệ" }, 400);
    if (txType === "out" || txType === "debit") return RETURN_JSON({ ok: true, ignored: "outgoing" });
    const m = desc.match(/(?:NAP|nap)\s*[#_:-]?\s*(?:aigiare_|nghia_)?(\d{1,9})/i);
    const uid = m ? Number(m[1]) : null;
    if (!uid) return RETURN_JSON({ error: "Không tìm thấy user_id trong nội dung" }, 400);
    const target = await db.getUser(uid);
    if (!target) return RETURN_JSON({ error: "Không tìm thấy user" }, 404);
    const txs = await db.getArr("txs");
    if (txs.some((t) => t.tx_ref === txRef)) return RETURN_JSON({ ok: true, duplicate: true, tx_ref: txRef });
    const txId = await db.nextId("tx");
    await db.pushArr("txs", { id: txId, tx_ref: txRef, user_id: uid, amount_vnd: amount, description: desc, created_at: db.nowIso(), source: "sepay" });
    const fresh = await db.getUser(uid);
    fresh.balance_vnd = Number(fresh ? fresh.balance_vnd : target.balance_vnd || 0) + amount;
    OVERVIEW_CACHE.delete(uid);
    await db.putUser(fresh || target);
    return RETURN_JSON({ ok: true, duplicate: false, tx_ref: txRef, user_id: uid, amount_vnd: amount });
  }

  // ---- ADMIN ----
  if (p.startsWith("/api/admin/")) {
    if (!user || user.role !== "admin" || String(user.email).toLowerCase() !== "minhnghia3011") return RETURN_JSON({ error: "Chỉ admin mới có quyền truy cập" }, 403);
    return await adminRoutes(req, env, db, url, p, method, user, C, safeJson);
  }

  return RETURN_JSON({ error: "Not found" }, 404);
}

// ============================================================
// ADMIN
// ============================================================
async function adminRoutes(req, env, db, url, p, method, user, C, safeJson) {
  if (p === "/api/admin/stats") {
    const users = await db.listUsers();
    const keys = await db.listKeys();
    const logs = await db.getArr("logs");
    const txs = await db.getArr("txs");
    const series = [];
    for (let i = 13; i >= 0; i--) {
      const d = new Date(Date.now() - i * 86400000).toISOString().slice(0, 10);
      const dl = logs.filter((l) => String(l.created_at || "").slice(0, 10) === d);
      series.push({ d, reqs: dl.length, cost: +dl.reduce((s, l) => s + Number(l.cost_vnd || 0), 0).toFixed(2) });
    }
    const topMap = {};
    for (const l of logs) { topMap[l.user_id] = topMap[l.user_id] || { reqs: 0, spent: 0 }; topMap[l.user_id].reqs++; topMap[l.user_id].spent += Number(l.cost_vnd || 0); }
    const userMap = users.reduce((m, u) => (m[u.id] = u, m), {});
    const topUsers = Object.entries(topMap).map(([uid, v]) => ({ id: Number(uid), email: userMap[uid]?.email || "—", name: userMap[uid]?.name || "", balance_vnd: userMap[uid]?.balance_vnd || 0, reqs: v.reqs, spent: +v.spent.toFixed(2) })).sort((a, b) => b.spent - a.spent).slice(0, 8);
    return RETURN_JSON({
      users: { total: users.length, total_balance_vnd: +users.reduce((s, u) => s + Number(u.balance_vnd || 0), 0).toFixed(2) },
      keys: { total: keys.length, active: keys.filter((k) => k.status === "active").length },
      usage: { requests: logs.length, input_tokens: logs.reduce((s, l) => s + Number(l.input_tokens || 0), 0), output_tokens: logs.reduce((s, l) => s + Number(l.output_tokens || 0), 0), cache_tokens: logs.reduce((s, l) => s + Number(l.cache_tokens || 0), 0), cost_vnd: +logs.reduce((s, l) => s + Number(l.cost_vnd || 0), 0).toFixed(2) },
      topup: { total_vnd: +txs.reduce((s, t) => s + Number(t.amount_vnd || 0), 0).toFixed(2), count: txs.length },
      series, topUsers,
    });
  }
  // ---- PROFIT: doanh thu web - chi phi meoai (lay bang gia /v1/models cua meoai) ----
  if (p === "/api/admin/profit" && method === "GET") {
    // Lấy bảng giá gốc meoai (public /v1/models có field pricing) — cache 10 phút bằng Cache API
    let meoPrices = null;
    try {
      const cacheKey = new Request("https://aiapigiare.pages.dev/__cache/meoai_models_pricing");
      const cached = await caches.default.match(cacheKey);
      if (cached) meoPrices = await cached.json();
      else {
        const mr = await fetch(C.MEOAI_BASE_URL + "/models", { headers: { Authorization: `Bearer ${C.MEOAI_API_KEY}` } });
        if (mr.ok) {
          const mj = await mr.json();
          meoPrices = {};
          for (const m of (mj.data || [])) { if (m && m.id && m.pricing) meoPrices[m.id] = m.pricing; }
          const resp = new Response(JSON.stringify(meoPrices), { headers: { "Content-Type": "application/json", "Cache-Control": "public, max-age=600" } });
          try { await caches.default.put(cacheKey, resp.clone()); } catch {}
        }
      }
    } catch {}
    const logs = await db.getArr("logs");
    const users = await db.listUsers();
    const um = users.reduce((m, u) => (m[u.id] = u, m), {});
    const calc = (l) => {
      const inp = Number(l.input_tokens || 0), out = Number(l.output_tokens || 0), cache = Number(l.cache_tokens || 0);
      const p = meoPrices && meoPrices[l.model];
      let cost = null;
      if (p) {
        const unc = Math.max(0, inp - cache);
        cost = (unc * Number(p.input_per_1m_vnd || 0) + cache * Number(p.cache_read_per_1m_vnd || p.input_per_1m_vnd || 0) + out * Number(p.output_per_1m_vnd || 0)) / 1e6;
        const minC = Number(p.min_request_cost_vnd || 0); if (minC > 0 && cost < minC) cost = minC;
      }
      const rev = Number(l.cost_vnd || 0);
      return { rev, cost, profit: cost == null ? null : rev - cost };
    };
    const now = new Date();
    const todayStr = now.toISOString().slice(0, 10);
    const monthStr = now.toISOString().slice(0, 7);
    const agg = (arr) => {
      let rev = 0, cost = 0, miss = 0;
      for (const l of arr) { const c = calc(l); rev += c.rev; if (c.cost == null) miss++; else cost += c.cost; }
      return { reqs: arr.length, revenue_vnd: +rev.toFixed(2), cost_vnd: +cost.toFixed(2), profit_vnd: +(rev - cost).toFixed(2), margin_pct: rev > 0 ? +(((rev - cost) / rev) * 100).toFixed(1) : 0, unpriced_reqs: miss };
    };
    const days = [];
    for (let i = 29; i >= 0; i--) { const ds = new Date(Date.now() - i * 86400000).toISOString().slice(0, 10); days.push({ d: ds, ...agg(logs.filter((l) => String(l.created_at || "").slice(0, 10) === ds)) }); }
    const byModelMap = {};
    for (const l of logs) { const k = l.model || "?"; if (!byModelMap[k]) byModelMap[k] = []; byModelMap[k].push(l); }
    const byModel = Object.entries(byModelMap).map(([m, arr]) => ({ model: m, ...agg(arr), upstream_price: meoPrices && meoPrices[m] ? { input: meoPrices[m].input_per_1m_vnd, output: meoPrices[m].output_per_1m_vnd, cache: meoPrices[m].cache_read_per_1m_vnd } : null })).sort((a, b) => b.revenue_vnd - a.revenue_vnd);
    const byUserMap = {};
    for (const l of logs) { const k = l.user_id; if (!byUserMap[k]) byUserMap[k] = []; byUserMap[k].push(l); }
    const byUser = Object.entries(byUserMap).map(([uid, arr]) => ({ user_id: Number(uid), email: um[uid]?.email || "—", name: um[uid]?.name || "", ...agg(arr) })).sort((a, b) => b.revenue_vnd - a.revenue_vnd).slice(0, 15);
    const all = agg(logs);
    return RETURN_JSON({
      upstream_prices_loaded: !!meoPrices, upstream_model_count: meoPrices ? Object.keys(meoPrices).length : 0,
      all, today: agg(logs.filter((l) => String(l.created_at || "").slice(0, 10) === todayStr)), month: agg(logs.filter((l) => String(l.created_at || "").slice(0, 7) === monthStr)),
      days: days.slice(-14), byModel, byUser,
    });
  }
  if (p === "/api/admin/users" && method === "POST") {
    const b = await safeJson();
    const loginId = String(b.email || b.username || "").trim().toLowerCase();
    if (!isLoginId(loginId)) return RETURN_JSON({ error: "Email hoặc tên đăng nhập không hợp lệ" }, 400);
    if (!b.password || String(b.password).length < 6) return RETURN_JSON({ error: "Mật khẩu tối thiểu 6 ký tự" }, 400);
    if (await db.getUserByEmail(loginId)) return RETURN_JSON({ error: "Tài khoản đã tồn tại" }, 409);
    const id = await db.nextId("u");
    const role = b.role === "admin" ? "admin" : "user";
    const user = { id, email: loginId, name: String(b.name || "").trim() || loginId, password_hash: await hashPassword(b.password), balance_vnd: Number(b.balance_vnd || 0), role, default_model: "deepseek/deepseek-v4.1-flash-1214", status: "active", created_at: db.nowIso() };
    await db.putUser(user);
    return RETURN_JSON({ ok: true, user: { id, email: loginId, name: user.name, role, balance_vnd: user.balance_vnd } });
  }
  if (p === "/api/admin/users") {
    const q = (url.searchParams.get("q") || "").toLowerCase();
    const users = await db.listUsers();
    const keys = await db.listKeys();
    const logs = await db.getArr("logs");
    let rows = users.map((u) => {
      const ulogs = logs.filter((l) => l.user_id === u.id);
      const spent = +ulogs.reduce((s, l) => s + Number(l.cost_vnd || 0), 0).toFixed(2);
      const tokUsed = ulogs.reduce((s, l) => s + Number(l.input_tokens || 0) + Number(l.output_tokens || 0), 0);
      const lastReq = ulogs.length ? ulogs[ulogs.length - 1].created_at : null;
      return { id: u.id, email: u.email, name: u.name, balance_vnd: u.balance_vnd, balance_tokens: Math.max(0, Math.round(Number(u.balance_vnd || 0) * (1000000 / 42))), role: u.role, status: u.status, created_at: u.created_at, keys_count: keys.filter((k) => k.user_id === u.id).length, reqs: ulogs.length, spent, spent_tokens: Math.round(spent * (1000000 / 42)), tokens_used: tokUsed, last_request: lastReq };
    }).sort((a, b) => b.id - a.id).slice(0, 200);
    if (q) rows = rows.filter((u) => u.email.toLowerCase().includes(q) || String(u.name || "").toLowerCase().includes(q) || String(u.id) === q);
    return RETURN_JSON({ users: rows });
  }
  if (p.startsWith("/api/admin/users/") && p.endsWith("/balance") && method === "POST") {
    const id = Number(p.split("/")[4]);
    const amount = Number((await safeJson()).amount_vnd || 0);
    if (!amount) return RETURN_JSON({ error: "Số tiền không hợp lệ" }, 400);
    const u = await db.getUser(id);
    if (!u) return RETURN_JSON({ error: "Không tìm thấy user" }, 404);
    u.balance_vnd = Math.max(0, Number(u.balance_vnd || 0) + amount);
    await db.putUser(u);
    OVERVIEW_CACHE.delete(id);
    const txId = await db.nextId("tx");
    await db.pushArr("txs", { id: txId, tx_ref: `ADMIN_${Date.now()}_${id}`, user_id: id, amount_vnd: amount, description: `Admin ${amount > 0 ? "cộng" : "trừ"} số dư`, created_at: db.nowIso() });
    return RETURN_JSON({ ok: true, balance_vnd: u.balance_vnd });
  }
  // Admin tạo API key cho user (khi cần cấp lại key)
  if (p.startsWith("/api/admin/users/") && p.endsWith("/create-key") && method === "POST") {
    const id = Number(p.split("/")[4]);
    const u = await db.getUser(id);
    if (!u) return RETURN_JSON({ error: "Không tìm thấy user" }, 404);
    const b = await safeJson();
    const kid = await db.nextId("k");
    const key = {
      id: kid, user_id: id, name: String(b.name || "Key mặc định").slice(0, 60),
      key_value: C.KEY_PREFIX + randHex(16), status: "active",
      rpm_limit: Math.max(0, Number(b.rpm_limit || 0)), budget_limit_vnd: Math.max(0, Number(b.budget_limit_vnd || 0)),
      expires_enabled: false, expires_at: null, created_at: db.nowIso(),
    };
    await db.putKey(key);
    return RETURN_JSON({ ok: true, key });
  }
  if (p.startsWith("/api/admin/users/") && method === "PATCH") {
    const id = Number(p.split("/").pop());
    const u = await db.getUser(id);
    if (!u) return RETURN_JSON({ error: "Không tìm thấy user" }, 404);
    const b = await safeJson();
    if (b.status && ["active", "suspended"].includes(b.status)) u.status = b.status;
    if (b.role && ["user", "admin"].includes(b.role)) u.role = b.role;
    if (typeof b.name === "string") u.name = b.name.trim().slice(0, 80);
    if (typeof b.email === "string" && b.email.trim()) {
      const ne = b.email.trim().toLowerCase();
      if (!isLoginId(ne)) return RETURN_JSON({ error: "Email hoặc tên đăng nhập không hợp lệ" }, 400);
      const ex = await db.getUserByEmail(ne);
      if (ex && ex.id !== u.id) return RETURN_JSON({ error: "Email đã được dùng bởi user khác" }, 409);
      if (u.email && u.email.toLowerCase() !== ne) { try { ; } catch {} }
      u.email = ne;
    }
    if (typeof b.password === "string" && b.password) {
      if (b.password.length < 6) return RETURN_JSON({ error: "Mật khẩu tối thiểu 6 ký tự" }, 400);
      u.password_hash = await hashPassword(b.password);
    }
    await db.putUser(u);
    return RETURN_JSON({ ok: true });
  }
  // DELETE user (admin): xoá user + keys + sessions + chats của user đó
  if (p.startsWith("/api/admin/users/") && method === "DELETE") {
    const id = Number(p.split("/").pop());
    const u = await db.getUser(id);
    if (!u) return RETURN_JSON({ error: "Không tìm thấy user" }, 404);
    await db.delUser(id);
    ;
    const keys = (await db.listKeys()).filter((k) => k.user_id === id);
    for (const k of keys) await db.delKey(k);
    const chats = (await db.listChats()).filter((c) => c.user_id === id);
    for (const c of chats) await db.delChat(c.id);
    const sessions = (await db.getArr("sessions")).filter((s) => s.user_id !== id);
    await db.setArr("sessions", sessions);
    return RETURN_JSON({ ok: true, deleted: id });
  }
  if (p === "/api/admin/keys") {
    const users = (await db.listUsers()).reduce((m, u) => (m[u.id] = u, m), {});
    const keys = (await db.listKeys()).sort((a, b) => b.id - a.id).slice(0, 300).map((k) => ({ ...k, email: users[k.user_id]?.email || "—" }));
    return RETURN_JSON({ keys });
  }
  if (p.startsWith("/api/admin/keys/") && method === "DELETE") {
    const id = Number(p.split("/").pop());
    const k = await db.getKey(id);
    if (k) await db.delKey(k);
    return RETURN_JSON({ ok: true });
  }
  if (p === "/api/admin/usage") {
    const page = Math.max(1, Number(url.searchParams.get("page") || 1));
    const limit = Math.min(100, Number(url.searchParams.get("limit") || 25));
    const users = (await db.listUsers()).reduce((m, u) => (m[u.id] = u, m), {});
    const keys = (await db.listKeys()).reduce((m, k) => (m[k.id] = k, m), {});
    const logs = (await db.getArr("logs")).sort((a, b) => b.id - a.id);
    const rows = logs.slice((page - 1) * limit, page * limit).map((l) => ({ ...l, email: users[l.user_id]?.email || "—", key_name: keys[l.api_key_id]?.name || "—" }));
    return RETURN_JSON({ rows, total: logs.length, page, limit });
  }
  if (p === "/api/admin/transactions") {
    const users = (await db.listUsers()).reduce((m, u) => (m[u.id] = u, m), {});
    const txs = (await db.getArr("txs")).sort((a, b) => b.id - a.id).slice(0, 200).map((t) => ({ ...t, email: users[t.user_id]?.email || "—" }));
    return RETURN_JSON({ transactions: txs });
  }
  if (p === "/api/admin/giftcodes" && method === "GET") return RETURN_JSON({ giftcodes: (await db.getArr("giftcodes")).slice().reverse() });
  if (p === "/api/admin/giftcodes" && method === "POST") {
    const b = await safeJson();
    const code = String(b.code || "").trim().toUpperCase(), amount = Number(b.amount_vnd || 0), maxUses = Math.max(1, Number(b.max_uses || 1));
    if (!code || !amount) return RETURN_JSON({ error: "Thiếu mã hoặc số tiền" }, 400);
    const gcs = await db.getArr("giftcodes");
    if (gcs.some((g) => g.code === code)) return RETURN_JSON({ error: "Mã đã tồn tại" }, 409);
    gcs.push({ id: (gcs.reduce((m, g) => Math.max(m, g.id || 0), 0) + 1), code, amount_vnd: amount, max_uses: maxUses, used_count: 0, active: 1, created_at: db.nowIso() });
    await db.setArr("giftcodes", gcs);
    return RETURN_JSON({ ok: true, code, amount_vnd: amount, max_uses: maxUses });
  }
  if (p.startsWith("/api/admin/giftcodes/") && method === "PATCH") {
    const id = Number(p.split("/").pop());
    const gcs = await db.getArr("giftcodes");
    const g = gcs.find((x) => x.id === id);
    if (g) { g.active = (await safeJson()).active ? 1 : 0; await db.setArr("giftcodes", gcs); }
    return RETURN_JSON({ ok: true });
  }
  if (p.startsWith("/api/admin/giftcodes/") && method === "DELETE") {
    const id = Number(p.split("/").pop());
    await db.setArr("giftcodes", (await db.getArr("giftcodes")).filter((g) => g.id !== id));
    return RETURN_JSON({ ok: true });
  }
  if (p === "/api/admin/models/reset" && method === "POST") {
    const models = await db.getModels();
    const def = Object.fromEntries(DEFAULT_MODELS.map((m) => [m.id, m]));
    let next = models.map((m) => {
      const p = PRICE_V2[m.id] || (def[m.id] ? [def[m.id].input_cost_usd, def[m.id].output_cost_usd, def[m.id].cache_cost_usd] : [122.96, 431.67, 12]);
      return { ...m, input_cost_usd: p[0], output_cost_usd: p[1], cache_cost_usd: p[2], price_version: PRICE_VERSION };
    });
    const missing = DEFAULT_MODELS.filter((d) => !next.some((m) => m.id === d.id));
    if (missing.length) next = next.concat(missing.map((m) => { const p = PRICE_V2[m.id] || [m.input_cost_usd, m.output_cost_usd, m.cache_cost_usd]; return { ...m, input_cost_usd: p[0], output_cost_usd: p[1], cache_cost_usd: p[2], price_version: PRICE_VERSION }; }));
    await db.putModels(next);
    try { await caches.default.delete(new Request("https://aiapigiare.pages.dev/api/models")); } catch {}
    return RETURN_JSON({ ok: true, count: next.length });
  }
  if (p === "/api/admin/models" && method === "GET") return RETURN_JSON({ models: (await db.getModels()).sort((a, b) => (a.sort_order || 0) - (b.sort_order || 0)) });
  if (p === "/api/admin/models" && method === "POST") {
    const b = await safeJson();
    const id = String(b.id || "").trim();
    if (!id) return RETURN_JSON({ error: "Thiếu ID" }, 400);
    const models = await db.getModels();
    if (models.some((m) => m.id === id)) return RETURN_JSON({ error: "Model đã tồn tại" }, 409);
    models.push({ id, name: String(b.name || id), variant: String(b.variant || "Bản gốc"), tag: String(b.tag || ""), description: String(b.description || ""), input_cost_usd: Number(b.input_cost_usd || 0), output_cost_usd: Number(b.output_cost_usd || 0), cache_cost_usd: Number(b.cache_cost_usd || 0), context_window: String(b.context_window || "1M"), max_out: String(b.max_out || "64K"), provider: String(b.provider || ""), sort_order: Number(b.sort_order || 99), active: 1, price_version: 4 });
    await db.putModels(models);
    return RETURN_JSON({ ok: true, id });
  }
  if (p.startsWith("/api/admin/models/") && method === "PATCH") {
    const id = decodeURIComponent(p.split("/").slice(4).join("/"));
    const models = await db.getModels();
    const m = models.find((x) => x.id === id);
    if (!m) return RETURN_JSON({ error: "Không tìm thấy model" }, 404);
    const b = await safeJson();
    if (typeof b.active !== "undefined") m.active = b.active ? 1 : 0;
    if (typeof b.input_cost_usd === "number") m.input_cost_usd = b.input_cost_usd;
    if (typeof b.output_cost_usd === "number") m.output_cost_usd = b.output_cost_usd;
    if (typeof b.cache_cost_usd === "number") m.cache_cost_usd = b.cache_cost_usd;
    if (typeof b.description === "string") m.description = b.description.slice(0, 500);
    await db.putModels(models);
    try { await caches.default.delete(new Request(url.origin + "/api/models")); } catch {}
    return RETURN_JSON({ ok: true });
  }
  return RETURN_JSON({ error: "Not found" }, 404);
}

// ---------- export ----------
export default {
  async fetch(request, env, ctx) {
    try { if (ctx && !env.ctx) env.ctx = ctx; return await handle(request, env, ctx); }
    catch (e) { return RETURN_JSON({ error: "Server error: " + (e.message || e) }, 500); }
  },
};





