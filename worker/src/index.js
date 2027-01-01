// ============================================================
// worker/src/index.js — NeonWhale trên Cloudflare Workers + D1
// 100% free · không bao giờ ngủ · không cần ping
// Dùng Web Crypto (HMAC JWT, PBKDF2 password) + D1 (SQLite)
// ============================================================

// ---------- Helpers ----------
const enc = new TextEncoder();
const dec = new TextDecoder();

function json(data, status = 200, extra = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", ...extra },
  });
}
function getCookie(req, name) {
  const c = req.headers.get("Cookie") || "";
  for (const part of c.split(";")) {
    const [k, ...v] = part.trim().split("=");
    if (k === name) return decodeURIComponent(v.join("="));
  }
  return null;
}
function getBearer(req) {
  const a = req.headers.get("Authorization") || "";
  return a.startsWith("Bearer ") ? a.slice(7).trim() : "";
}
function b64url(buf) {
  const bytes = new Uint8Array(buf);
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
function b64urlDecode(str) {
  str = str.replace(/-/g, "+").replace(/_/g, "/");
  while (str.length % 4) str += "=";
  const bin = atob(str);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

// ---------- JWT (HS256) bằng Web Crypto ----------
async function hmacKey(secret) {
  return crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]);
}
async function signJwt(payload, secret, expSec = 60 * 60 * 24 * 30) {
  const header = b64url(enc.encode(JSON.stringify({ alg: "HS256", typ: "JWT" })));
  const body = b64url(enc.encode(JSON.stringify({ ...payload, exp: Math.floor(Date.now() / 1000) + expSec })));
  const key = await hmacKey(secret);
  const sig = await crypto.subtle.sign("HMAC", key, enc.encode(`${header}.${body}`));
  return `${header}.${body}.${b64url(sig)}`;
}
async function verifyJwt(token, secret) {
  try {
    const [h, b, s] = token.split(".");
    const key = await hmacKey(secret);
    const ok = await crypto.subtle.verify("HMAC", key, b64urlDecode(s), enc.encode(`${h}.${b}`));
    if (!ok) return null;
    const payload = JSON.parse(dec.decode(b64urlDecode(b)));
    if (payload.exp && payload.exp < Math.floor(Date.now() / 1000)) return null;
    return payload;
  } catch {
    return null;
  }
}

// ---------- Password (PBKDF2-SHA256) ----------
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
    const calc = await hashPassword(pw, saltHex);
    const [, , calcHex] = calc.split("$");
    if (calcHex.length !== hashHex.length) return false;
    let diff = 0;
    for (let i = 0; i < calcHex.length; i++) diff |= calcHex.charCodeAt(i) ^ hashHex.charCodeAt(i);
    return diff === 0;
  } catch {
    return false;
  }
}
function bytesToHex(b) { return [...b].map((x) => x.toString(16).padStart(2, "0")).join(""); }
function hexToBytes(h) { const a = new Uint8Array(h.length / 2); for (let i = 0; i < a.length; i++) a[i] = parseInt(h.substr(i * 2, 2), 16); return a; }
function randHex(n = 16) { return bytesToHex(crypto.getRandomValues(new Uint8Array(n))); }

// ---------- Config từ env ----------
function cfg(env) {
  return {
    MEOAI_API_KEY: env.MEOAI_API_KEY || "",
    MEOAI_BASE_URL: (env.MEOAI_BASE_URL || "https://api.meoai.top/v1").replace(/\/+$/, ""),
    MARKUP: Number(env.MARKUP_MULTIPLIER || 2.0),
    MIN_BALANCE_VND: Number(env.MIN_BALANCE_VND || 500),
    WEBHOOK_SECRET: env.WEBHOOK_SECRET || "",
    JWT_SECRET: env.JWT_SECRET || "dev_secret",
    KEY_PREFIX: env.KEY_PREFIX || "aigiare_sk_",
    USD_RATE: Number(env.USD_RATE || 26000),
    BANK_ID: env.BANK_ID || "970416",
    BANK_ACCOUNT: env.BANK_ACCOUNT || "21616047",
    BANK_NAME: env.BANK_NAME || "ACB",
    ACCOUNT_NAME: env.ACCOUNT_NAME || "NEON WHALE API",
    DEMO_MODE: String(env.DEMO_MODE ?? "1") !== "0",
    MIN_REQ_USD: Number(env.MIN_REQ_USD || 0.0001),
    GOOGLE_CLIENT_ID: env.GOOGLE_CLIENT_ID || "",
    GOOGLE_CLIENT_SECRET: env.GOOGLE_CLIENT_SECRET || "",
    GOOGLE_REDIRECT_URI: env.GOOGLE_REDIRECT_URI || "",
    PUBLIC_BASE_URL: env.PUBLIC_BASE_URL || "",
    GMAIL_ONLY: env.GMAIL_ONLY === "1",
    ADMIN_EMAIL: env.ADMIN_EMAIL || "demo@neonwhale.dev",
  };
}

// ---------- D1 helpers ----------
async function dbGet(env, sql, ...args) {
  const st = env.DB.prepare(sql);
  return await st.bind(...args.map(v => v === undefined ? null : v)).first();
}
async function dbAll(env, sql, ...args) {
  const r = await env.DB.prepare(sql).bind(...args.map(v => v === undefined ? null : v)).all();
  return r.results || [];
}
async function dbRun(env, sql, ...args) {
  return await env.DB.prepare(sql).bind(...args.map(v => v === undefined ? null : v)).run();
}

// ---------- Models pricing: đọc từ D1 ----------
async function loadPricing(env) {
  const rows = await dbAll(env, "SELECT * FROM models ORDER BY sort_order ASC, id ASC");
  const map = {};
  for (const r of rows) map[r.id] = { ...r, in: r.input_cost_usd, out: r.output_cost_usd, cache: r.cache_cost_usd };
  return map;
}
async function getPricing(env, modelId) {
  const map = await loadPricing(env);
  return map[modelId] || map[Object.keys(map)[0]] || { in: 0.0037, out: 0.013, cache: 0.00015, variant: "Bản gốc", tag: "", name: modelId, ctx: "1M", maxOut: "64K" };
}
async function calcCostVnd(env, usage, model) {
  const C = cfg(env);
  const p = await getPricing(env, model);
  const input = Math.max(0, Number(usage.prompt_tokens || 0));
  const output = Math.max(0, Number(usage.completion_tokens || 0));
  const cached = Math.max(0, Number(usage.prompt_tokens_details?.cached_tokens ?? usage.prompt_cache_hit_tokens ?? 0));
  const billableIn = Math.max(0, input - cached);
  const costUsd = (billableIn * p.in + cached * p.cache + output * p.out) / 1_000_000;
  const billedUsd = Math.max(costUsd, C.MIN_REQ_USD) * C.MARKUP;
  return { costUsd, billedUsd, costVnd: +(billedUsd * C.USD_RATE).toFixed(2), input, output, cached };
}

// ============================================================
// Auth
// ============================================================
function sessionCookie(token, days = 30) {
  return `nw_session=${encodeURIComponent(token)}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${60 * 60 * 24 * days}`;
}
async function getUser(req, env) {
  const token = getBearer(req) || getCookie(req, "nw_session");
  if (!token) return null;
  const p = await verifyJwt(token, cfg(env).JWT_SECRET);
  if (!p?.uid) return null;
  return await dbGet(env, "SELECT id, email, name, balance_vnd, role, default_model, status, created_at FROM users WHERE id = ?", p.uid);
}
async function createSession(env, userId, remember = true) {
  const days = remember ? 30 : 1;
  const token = await signJwt({ uid: userId, jti: randHex(12) }, cfg(env).JWT_SECRET, 60 * 60 * 24 * days);
  await dbRun(env, "INSERT INTO sessions (user_id, jti, user_agent, ip, expires_at) VALUES (?, ?, ?, ?, ?)", userId, randHex(8), "", "", new Date(Date.now() + days * 86400000).toISOString());
  return { token, days };
}

// ============================================================
// Router
// ============================================================
async function main(req, env) {
  const url = new URL(req.url);
  const path = url.pathname;
  const method = req.method;
  const C = cfg(env);

  // ---- /health ----
  if (path === "/health") return json({ ok: true, service: "neonwhale", edge: true, ts: Date.now() });

  // ---- Static assets (Workers Assets) ----
  if (!path.startsWith("/api") && !path.startsWith("/v1")) {
    return env.ASSETS ? env.ASSETS.fetch(req) : new Response("Not found", { status: 404 });
  }

  // ---- /v1/models ----
  if (path === "/v1/models") {
    const key = getBearer(req);
    if (!key) return json({ error: { message: "Missing API key", type: "auth_error" } }, 401);
    const row = await dbGet(env, "SELECT k.*, u.status us FROM api_keys k JOIN users u ON u.id = k.user_id WHERE k.key_value = ?", key);
    if (!row) return json({ error: { message: "Invalid API key", type: "auth_error" } }, 401);
    if (row.status !== "active" || row.us !== "active") return json({ error: { message: "API key disabled", type: "auth_error" } }, 403);
    const data = await dbAll(env, "SELECT id, name FROM models WHERE active = 1 ORDER BY sort_order ASC, id ASC");
    return json({ object: "list", data: data.map((m) => ({ id: m.id, object: "model", owned_by: "neonwhale" })) });
  }

  // ---- /v1/chat/completions ----
  if (path === "/v1/chat/completions" && method === "POST") {
    return await chatCompletions(req, env, url);
  }

  // ---- API routes ----
  return await apiRoutes(req, env, url, path, method, C);
}

// ============================================================
// Chat completions — TRÁO KEY + TÍNH TIỀN
// ============================================================
async function chatCompletions(req, env, url) {
  const C = cfg(env);
  const t0 = Date.now();
  const userKey = getBearer(req);
  if (!userKey) return json({ error: { message: "Thiếu API key", type: "auth_error" } }, 401);
  const row = await dbGet(env, `SELECT k.id key_id, k.user_id, k.status kstatus, u.status ustatus, u.balance_vnd
    FROM api_keys k JOIN users u ON u.id = k.user_id WHERE k.key_value = ?`, userKey);
  if (!row) return json({ error: { message: "API key không hợp lệ", type: "auth_error" } }, 401);
  if (row.kstatus !== "active") return json({ error: { message: "API key đã bị tắt", type: "auth_error" } }, 403);
  if (row.ustatus !== "active") return json({ error: { message: "Tài khoản bị khóa", type: "auth_error" } }, 403);
  if (row.balance_vnd < C.MIN_BALANCE_VND) return json({ error: { message: "Số dư không đủ", type: "insufficient_balance", code: "insufficient_balance" } }, 402);

  const body = await req.json().catch(() => null);
  if (!body || !Array.isArray(body.messages)) return json({ error: { message: "Body phải có messages" } }, 400);
  const model = String(body.model || "deepseek/deepseek-v4.1-flash-1214");
  const wantStream = body.stream === true;

  // DEMO MODE
  if (C.DEMO_MODE) {
    const promptText = body.messages.map((m) => (typeof m.content === "string" ? m.content : JSON.stringify(m.content))).join("\n");
    const last = [...body.messages].reverse().find((m) => m.role === "user");
    const q = String(last?.content || "").slice(0, 180);
    const answer = `[DEMO · ${model}]\n\nBạn vừa hỏi: "${q}"\n\nĐây là phản hồi mô phỏng trên Cloudflare Workers (DEMO_MODE=1). Đặt MEOAI_API_KEY thật + DEMO_MODE=0 để gọi upstream.`;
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
              // deduct
              env.ctx.waitUntil((async () => {
                const c = await calcCostVnd(env, usage, model);
                await dbRun(env, "UPDATE users SET balance_vnd = balance_vnd - ? WHERE id = ?", c.costVnd, row.user_id);
                await dbRun(env, `INSERT INTO usage_logs (user_id, api_key_id, model, input_tokens, output_tokens, cache_tokens, cost_vnd, status, ttft_ms)
                  VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`, row.user_id, row.key_id, model, c.input, c.output, c.cached, c.costVnd, 200, 140);
              })().catch(() => {}));
              return;
            }
            const piece = chunks[i++];
            send({ id, object: "chat.completion.chunk", created: Math.floor(Date.now() / 1000), model, choices: [{ index: 0, delta: { content: piece }, finish_reason: null }] });
            setTimeout(tick, 15);
          };
          setTimeout(tick, 60);
        },
      });
      return new Response(stream, { headers: { "Content-Type": "text/event-stream; charset=utf-8", "Cache-Control": "no-cache, no-transform", "X-Accel-Buffering": "no" } });
    }
    const c = await calcCostVnd(env, usage, model);
    await dbRun(env, "UPDATE users SET balance_vnd = balance_vnd - ? WHERE id = ?", c.costVnd, row.user_id);
    await dbRun(env, `INSERT INTO usage_logs (user_id, api_key_id, model, input_tokens, output_tokens, cache_tokens, cost_vnd, status, ttft_ms)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`, row.user_id, row.key_id, model, c.input, c.output, c.cached, c.costVnd, 200, Date.now() - t0);
    return json({
      id: "chatcmpl-" + randHex(8), object: "chat.completion", created: Math.floor(Date.now() / 1000), model,
      choices: [{ index: 0, message: { role: "assistant", content: answer }, finish_reason: "stop" }],
      usage: { ...usage, cost_vnd: c.costVnd },
    });
  }

  // THẬT: tráo key → meoai
  if (wantStream) body.stream_options = { ...(body.stream_options || {}), include_usage: true };
  let up;
  try {
    up = await fetch(`${C.MEOAI_BASE_URL}/chat/completions`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${C.MEOAI_API_KEY}`, Accept: wantStream ? "text/event-stream" : "application/json" },
      body: JSON.stringify(body),
    });
  } catch (e) {
    return json({ error: { message: "Upstream không phản hồi: " + e.message, type: "upstream_error" } }, 502);
  }

  if (wantStream && up.ok) {
    // Proxy stream + bắt usage
    const reader = up.body.getReader();
    const stream = new ReadableStream({
      async start(controller) {
        let buf = "", usage = null, firstToken = 0;
        try {
          while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            if (!firstToken) firstToken = Date.now() - t0;
            const chunk = dec.decode(value, { stream: true });
            buf += chunk;
            let nl;
            while ((nl = buf.indexOf("\n")) >= 0) {
              const line = buf.slice(0, nl).trim();
              buf = buf.slice(nl + 1);
              if (line.startsWith("data:")) {
                const payload = line.slice(5).trim();
                if (payload && payload !== "[DONE]") { try { const j = JSON.parse(payload); if (j.usage) usage = j.usage; } catch {} }
              }
            }
            controller.enqueue(value);
          }
        } catch {}
        controller.close();
        env.ctx.waitUntil((async () => {
          const c = await calcCostVnd(env, usage || { prompt_tokens: 0, completion_tokens: 0 }, model);
          await dbRun(env, "UPDATE users SET balance_vnd = balance_vnd - ? WHERE id = ?", c.costVnd, row.user_id);
          await dbRun(env, `INSERT INTO usage_logs (user_id, api_key_id, model, input_tokens, output_tokens, cache_tokens, cost_vnd, status, ttft_ms)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`, row.user_id, row.key_id, model, c.input, c.output, c.cached, c.costVnd, up.status, firstToken);
        })().catch(() => {}));
      },
    });
    return new Response(stream, { headers: { "Content-Type": "text/event-stream; charset=utf-8", "Cache-Control": "no-cache, no-transform", "X-Accel-Buffering": "no" } });
  }

  const text = await up.text();
  let data;
  try { data = JSON.parse(text); } catch { return new Response(text, { status: up.status, headers: { "Content-Type": "application/json" } }); }
  if (up.ok) {
    const usage = data.usage || { prompt_tokens: 0, completion_tokens: 0 };
    const c = await calcCostVnd(env, usage, model);
    await dbRun(env, "UPDATE users SET balance_vnd = balance_vnd - ? WHERE id = ?", c.costVnd, row.user_id);
    await dbRun(env, `INSERT INTO usage_logs (user_id, api_key_id, model, input_tokens, output_tokens, cache_tokens, cost_vnd, status, ttft_ms)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`, row.user_id, row.key_id, model, c.input, c.output, c.cached, c.costVnd, up.status, Date.now() - t0);
  }
  return json(data, up.status);
}

// ============================================================
// API routes (auth / keys / overview / topup / admin / chats)
// ============================================================
async function apiRoutes(req, env, url, path, method, C) {
  const p = path;

  // ---- AUTH ----
  if (p === "/api/auth/register" && method === "POST") {
    const { email, password, name } = await req.json().catch(() => ({}));
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return json({ error: "Email không hợp lệ" }, 400);
    if (C.GMAIL_ONLY && !/@gmail\.com$/i.test(email)) return json({ error: "Chỉ cho phép @gmail.com" }, 400);
    if (!password || String(password).length < 6) return json({ error: "Mật khẩu tối thiểu 6 ký tự" }, 400);
    const ex = await dbGet(env, "SELECT id FROM users WHERE email = ?", email.toLowerCase());
    if (ex) return json({ error: "Email đã được đăng ký" }, 409);
    const info = await dbRun(env, "INSERT INTO users (email, name, password_hash) VALUES (?, ?, ?)", email.toLowerCase(), String(name || "").trim(), await hashPassword(password));
    const uid = info.meta.last_row_id;
    const { token, days } = await createSession(env, uid);
    const user = await dbGet(env, "SELECT id, email, name, balance_vnd, role FROM users WHERE id = ?", uid);
    return json({ ok: true, user, token }, 200, { "Set-Cookie": sessionCookie(token, days) });
  }
  if (p === "/api/auth/login" && method === "POST") {
    const { email, password, remember } = await req.json().catch(() => ({}));
    if (C.GMAIL_ONLY && email && !/@gmail\.com$/i.test(email)) return json({ error: "Chỉ cho phép @gmail.com" }, 400);
    const row = await dbGet(env, "SELECT * FROM users WHERE email = ?", String(email || "").toLowerCase());
    if (!row || !(await verifyPassword(password || "", row.password_hash))) return json({ error: "Sai email hoặc mật khẩu" }, 401);
    if (row.status !== "active") return json({ error: "Tài khoản đã bị khóa" }, 403);
    const { token, days } = await createSession(env, row.id, remember !== false);
    const user = { id: row.id, email: row.email, name: row.name, balance_vnd: row.balance_vnd, role: row.role, default_model: row.default_model };
    return json({ ok: true, user, token }, 200, { "Set-Cookie": sessionCookie(token, days) });
  }
  if (p === "/api/auth/logout" && method === "POST") {
    return json({ ok: true }, 200, { "Set-Cookie": "nw_session=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0" });
  }
  if (p === "/api/auth/session") {
    const u = await getUser(req, env);
    if (!u) return json({ authenticated: false });
    return json({ authenticated: true, user: { id: u.id, name: u.name || u.email.split("@")[0], email: u.email, balance_usd: +(u.balance_vnd / C.USD_RATE).toFixed(2), balance_vnd: u.balance_vnd, role: u.role } });
  }
  if (p === "/api/auth/google/status") return json({ configured: !!C.GOOGLE_CLIENT_ID, demo: !C.GOOGLE_CLIENT_ID });
  if (p === "/api/auth/google") {
    const state = randHex(16);
    if (C.GOOGLE_CLIENT_ID) {
      const params = new URLSearchParams({ client_id: C.GOOGLE_CLIENT_ID, redirect_uri: C.GOOGLE_REDIRECT_URI, response_type: "code", scope: "openid email profile", state, access_type: "online", prompt: "select_account" });
      return Response.redirect(`https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`, 302);
    }
    return Response.redirect(`${C.PUBLIC_BASE_URL}/api/auth/google/callback?demo=1&state=${state}`, 302);
  }
  if (p === "/api/auth/google/callback") {
    const u = await getUser(req, env);
    return Response.redirect(`${C.PUBLIC_BASE_URL}/dashboard`, 302);
  }

  // ---- Auth required ----
  const user = await getUser(req, env);
  if (p === "/api/me" && user) return json({ user });
  if (p === "/api/me" && method === "PATCH" && user) {
    const b = await req.json().catch(() => ({}));
    if (b.default_model) await dbRun(env, "UPDATE users SET default_model = ? WHERE id = ?", String(b.default_model), user.id);
    if (typeof b.name === "string" && b.name.trim()) await dbRun(env, "UPDATE users SET name = ? WHERE id = ?", b.name.trim().slice(0, 60), user.id);
    return json({ ok: true });
  }
  if (p === "/api/me/profile" && user) {
    const keys = (await dbGet(env, "SELECT COUNT(*) c FROM api_keys WHERE user_id = ? AND status='active'", user.id)).c;
    const txs = await dbGet(env, "SELECT COALESCE(SUM(amount_vnd),0) s, COUNT(*) c FROM transactions WHERE user_id = ?", user.id);
    const reqs = (await dbGet(env, "SELECT COUNT(*) c FROM usage_logs WHERE user_id = ?", user.id)).c;
    return json({ user: { ...user, balance_usd: +(user.balance_vnd / C.USD_RATE).toFixed(2) }, stats: { active_keys: keys, total_topup_vnd: txs.s, total_topup_count: txs.c, total_requests: reqs } });
  }
  if (p === "/api/me/password" && method === "POST" && user) {
    const { current_password, new_password } = await req.json().catch(() => ({}));
    if (!new_password || String(new_password).length < 6) return json({ error: "Mật khẩu mới tối thiểu 6 ký tự" }, 400);
    const row = await dbGet(env, "SELECT password_hash FROM users WHERE id = ?", user.id);
    if (!(await verifyPassword(current_password || "", row.password_hash))) return json({ error: "Mật khẩu hiện tại không đúng" }, 400);
    await dbRun(env, "UPDATE users SET password_hash = ? WHERE id = ?", await hashPassword(new_password), user.id);
    return json({ ok: true });
  }
  if (p === "/api/me/sessions" && user) {
    const rows = await dbAll(env, "SELECT id, user_agent, ip, created_at, expires_at FROM sessions WHERE user_id = ? ORDER BY id DESC LIMIT 20", user.id);
    return json({ sessions: rows });
  }
  if (p.startsWith("/api/me/sessions/") && method === "DELETE" && user) {
    await dbRun(env, "DELETE FROM sessions WHERE id = ? AND user_id = ?", Number(p.split("/").pop()), user.id);
    return json({ ok: true });
  }

  // ---- MODELS ----
  if (p === "/api/models") {
    const map = await loadPricing(env);
    const list = Object.entries(map).filter(([, v]) => v.active !== 0).map(([id, m]) => ({
      id, object: "model", name: m.name || id,
      input_per_1m: +(m.in * C.MARKUP).toFixed(4), output_per_1m: +(m.out * C.MARKUP).toFixed(4), cache_per_1m: +(m.cache * C.MARKUP).toFixed(4),
      context_window: m.ctx || "1M", max_out: m.maxOut || "64K", variant: m.variant || "Bản gốc", tag: m.tag || "",
      description: m.description || "", input_cost_usd: m.in, output_cost_usd: m.out, cache_cost_usd: m.cache, provider: m.provider || "",
    }));
    return json({ models: list, markup: C.MARKUP, usd_rate: C.USD_RATE });
  }

  // ---- KEYS ----
  if (p === "/api/keys" && user) {
    const keys = await dbAll(env, "SELECT id, name, key_value, status, created_at FROM api_keys WHERE user_id = ? ORDER BY id DESC", user.id);
    return json({ keys });
  }
  if (p === "/api/keys/create" && method === "POST" && user) {
    const b = await req.json().catch(() => ({}));
    const name = String(b.name || "Key mới").trim() || "Key mới";
    const cnt = (await dbGet(env, "SELECT COUNT(*) c FROM api_keys WHERE user_id = ?", user.id)).c;
    if (cnt >= 20) return json({ error: "Tối đa 20 key mỗi tài khoản" }, 400);
    const key_value = C.KEY_PREFIX + randHex(16);
    const info = await dbRun(env, "INSERT INTO api_keys (user_id, name, key_value) VALUES (?, ?, ?)", user.id, name, key_value);
    const row = await dbGet(env, "SELECT id, name, key_value, status, created_at FROM api_keys WHERE id = ?", info.meta.last_row_id);
    return json({ ok: true, key: row });
  }
  if (p.startsWith("/api/keys/") && method === "PATCH" && user) {
    const id = Number(p.split("/").pop());
    const next = (await req.json().catch(() => ({}))).status === "active" ? "active" : "disabled";
    await dbRun(env, "UPDATE api_keys SET status = ? WHERE id = ? AND user_id = ?", next, id, user.id);
    return json({ ok: true, status: next });
  }
  if (p.startsWith("/api/keys/") && method === "DELETE" && user) {
    await dbRun(env, "DELETE FROM api_keys WHERE id = ? AND user_id = ?", Number(p.split("/").pop()), user.id);
    return json({ ok: true });
  }

  // ---- OVERVIEW ----
  if (p === "/api/overview" && user) {
    const total = await dbGet(env, "SELECT COUNT(*) c, COALESCE(SUM(input_tokens),0) inp, COALESCE(SUM(output_tokens),0) outp, COALESCE(SUM(cache_tokens),0) ca, COALESCE(SUM(cost_vnd),0) cost FROM usage_logs WHERE user_id = ?", user.id);
    const hit = total.inp > 0 ? Math.round((total.ca / total.inp) * 1000) / 10 : 0;
    const series = await dbAll(env, `SELECT date(created_at) d, COUNT(*) reqs, COALESCE(SUM(input_tokens+output_tokens),0) tokens, COALESCE(SUM(cost_vnd),0) cost FROM usage_logs WHERE user_id = ? AND date(created_at) >= date('now','-14 days') GROUP BY date(created_at) ORDER BY d`, user.id);
    const byModel = await dbAll(env, "SELECT model, COUNT(*) reqs, COALESCE(SUM(input_tokens+output_tokens),0) tokens, COALESCE(SUM(cost_vnd),0) cost FROM usage_logs WHERE user_id = ? GROUP BY model ORDER BY cost DESC LIMIT 6", user.id);
    const recent = await dbAll(env, `SELECT l.id, l.model, l.input_tokens, l.output_tokens, l.cache_tokens, l.cost_vnd, l.status, l.created_at, k.name key_name
      FROM usage_logs l LEFT JOIN api_keys k ON k.id = l.api_key_id WHERE l.user_id = ? ORDER BY l.id DESC LIMIT 8`, user.id);
    const keys = await dbAll(env, "SELECT id, name, key_value, status, created_at FROM api_keys WHERE user_id = ? ORDER BY id DESC", user.id);
    return json({
      user: { id: user.id, name: user.name || user.email.split("@")[0], email: user.email, balance_vnd: user.balance_vnd, balance_usd: +(user.balance_vnd / C.USD_RATE).toFixed(2), role: user.role },
      kpi: { requests: total.c, input_tokens: total.inp, output_tokens: total.outp, cache_tokens: total.ca, cache_hit_rate: hit, total_cost_vnd: +Number(total.cost).toFixed(2) },
      series, byModel, recent, keys,
    });
  }

  // ---- REQUESTS LOG ----
  if (p === "/api/requests" && user) {
    const page = Math.max(1, Number(url.searchParams.get("page") || 1));
    const limit = Math.min(100, Math.max(1, Number(url.searchParams.get("limit") || 20)));
    const off = (page - 1) * limit;
    const model = url.searchParams.get("model");
    let where = "WHERE l.user_id = ?", args = [user.id];
    if (model) { where += " AND l.model LIKE ?"; args.push(`%${model}%`); }
    const rows = await dbAll(env, `SELECT l.*, k.name key_name FROM usage_logs l LEFT JOIN api_keys k ON k.id = l.api_key_id ${where} ORDER BY l.id DESC LIMIT ? OFFSET ?`, ...args, limit, off);
    const total = (await dbGet(env, `SELECT COUNT(*) c FROM usage_logs l ${where}`, ...args)).c;
    return json({ rows, total, page, limit });
  }

  // ---- CHATS ----
  if (p === "/api/chats" && user) {
    if (method === "GET") return json({ chats: await dbAll(env, "SELECT id, title, created_at, updated_at FROM chats WHERE user_id = ? ORDER BY updated_at DESC LIMIT 30", user.id) });
    if (method === "POST") {
      const b = await req.json().catch(() => ({}));
      const info = await dbRun(env, "INSERT INTO chats (user_id, title, messages) VALUES (?, ?, ?)", user.id, String(b.title || "Cuộc trò chuyện mới").slice(0, 80), "[]");
      return json({ ok: true, id: info.meta.last_row_id });
    }
  }
  if (p.startsWith("/api/chats/") && user) {
    const id = Number(p.split("/").pop());
    if (method === "GET") {
      const row = await dbGet(env, "SELECT * FROM chats WHERE id = ? AND user_id = ?", id, user.id);
      if (!row) return json({ error: "Không tìm thấy chat" }, 404);
      return json({ chat: { ...row, messages: JSON.parse(row.messages || "[]") } });
    }
    if (method === "PUT") {
      const b = await req.json().catch(() => ({}));
      await dbRun(env, "UPDATE chats SET messages = ?, title = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND user_id = ?", JSON.stringify(b.messages || []), String(b.title || "Chat").slice(0, 80), id, user.id);
      return json({ ok: true });
    }
    if (method === "DELETE") { await dbRun(env, "DELETE FROM chats WHERE id = ? AND user_id = ?", id, user.id); return json({ ok: true }); }
  }

  // ---- PLAYGROUND ----
  if (p === "/api/playground" && method === "POST" && user) {
    const b = await req.json().catch(() => ({}));
    const key = await dbGet(env, "SELECT key_value FROM api_keys WHERE user_id = ? AND status='active' ORDER BY id ASC LIMIT 1", user.id);
    if (!key) return json({ error: "Bạn chưa có API Key đang hoạt động." }, 400);
    const fakeReq = new Request(url.origin + "/v1/chat/completions", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${key.key_value}` },
      body: JSON.stringify({ model: b.model, messages: b.messages, temperature: b.temperature, max_tokens: b.max_tokens, stream: false }),
    });
    const res = await chatCompletions(fakeReq, env, url);
    return res;
  }

  // ---- BILLING ----
  if (p === "/api/billing/info") return json({ bank_id: C.BANK_ID, bank_account: C.BANK_ACCOUNT, bank_name: C.BANK_NAME, account_name: C.ACCOUNT_NAME, usd_rate: C.USD_RATE, markup: C.MARKUP, min_balance_vnd: C.MIN_BALANCE_VND, min_topup_vnd: 20000 });
  if (p === "/api/billing/invoices" && user) {
    const rows = await dbAll(env, "SELECT id, tx_ref, amount_vnd, description, created_at FROM transactions WHERE user_id = ? ORDER BY id DESC LIMIT 50", user.id);
    return json({ invoices: rows });
  }
  if (p === "/api/billing/qr" && user) {
    const amount = Math.max(20000, Number(url.searchParams.get("amount") || 20000));
    const memo = `NAP ${user.id}`;
    const qr = `https://img.vietqr.io/image/${C.BANK_ID}-${C.BANK_ACCOUNT}-compact2.png?amount=${amount}&addInfo=${encodeURIComponent(memo)}&accountName=${encodeURIComponent(C.ACCOUNT_NAME)}`;
    return json({ qr, memo, amount, bank: C.BANK_NAME, account: C.BANK_ACCOUNT, account_name: C.ACCOUNT_NAME });
  }
  if (p === "/api/giftcodes/redeem" && method === "POST" && user) {
    const { code } = await req.json().catch(() => ({}));
    const c2 = String(code || "").trim().toUpperCase();
    const gc = await dbGet(env, "SELECT * FROM giftcodes WHERE code = ?", c2);
    if (!gc || !gc.active) return json({ error: "Gift code không hợp lệ" }, 400);
    if (gc.used_count >= gc.max_uses) return json({ error: "Gift code đã hết lượt" }, 409);
    const used = await dbGet(env, "SELECT id FROM giftcode_redemptions WHERE code = ? AND user_id = ?", c2, user.id);
    if (used) return json({ error: "Bạn đã dùng gift code này" }, 409);
    await dbRun(env, "INSERT INTO giftcode_redemptions (code, user_id, amount_vnd) VALUES (?, ?, ?)", c2, user.id, gc.amount_vnd);
    await dbRun(env, "UPDATE giftcodes SET used_count = used_count + 1 WHERE id = ?", gc.id);
    await dbRun(env, "INSERT INTO transactions (tx_ref, user_id, amount_vnd, description) VALUES (?, ?, ?, ?)", `GIFT_${c2}_${user.id}_${Date.now()}`, user.id, gc.amount_vnd, `Gift code ${c2}`);
    await dbRun(env, "UPDATE users SET balance_vnd = balance_vnd + ? WHERE id = ?", gc.amount_vnd, user.id);
    return json({ ok: true, amount_vnd: gc.amount_vnd, code: c2 });
  }
  if (p === "/api/giftcodes/history" && user) {
    return json({ history: await dbAll(env, "SELECT code, amount_vnd, created_at FROM giftcode_redemptions WHERE user_id = ? ORDER BY id DESC LIMIT 30", user.id) });
  }

  // ---- WEBHOOK SEPAY ----
  if (p === "/api/webhook/sepay" && method === "POST") {
    const secret = (req.headers.get("Authorization") || "").replace(/^(Apikey|Bearer)\s+/i, "") || url.searchParams.get("secret") || "";
    if (C.WEBHOOK_SECRET && secret !== C.WEBHOOK_SECRET) return json({ error: "Invalid webhook secret" }, 401);
    const b = await req.json().catch(() => ({}));
    const txRef = String(b.referenceCode || b.tx_ref || b.id || b.reference || `auto_${Date.now()}_${randHex(4)}`);
    const amount = Number(b.transferAmount ?? b.amount ?? b.amount_vnd ?? 0);
    const desc = String(b.content ?? b.description ?? "");
    if (!amount || amount <= 0) return json({ error: "Số tiền không hợp lệ" }, 400);
    const m = desc.match(/(?:NAP|nap)\s*[#_-]?\s*(?:aigiare_|nghia_)?(\d{1,9})/i) || desc.match(/(\d{3,9})/);
    const uid = m ? Number(m[1]) : null;
    if (!uid) return json({ error: "Không tìm thấy user_id" }, 400);
    const u = await dbGet(env, "SELECT id FROM users WHERE id = ?", uid);
    if (!u) return json({ error: "Không tìm thấy user" }, 404);
    const dup = await dbGet(env, "SELECT id FROM transactions WHERE tx_ref = ?", txRef);
    if (dup) return json({ ok: true, duplicate: true, tx_ref: txRef });
    await dbRun(env, "INSERT INTO transactions (tx_ref, user_id, amount_vnd, description) VALUES (?, ?, ?, ?)", txRef, uid, amount, desc);
    await dbRun(env, "UPDATE users SET balance_vnd = balance_vnd + ? WHERE id = ?", amount, uid);
    return json({ ok: true, duplicate: false, tx_ref: txRef, user_id: uid, amount_vnd: amount });
  }

  // ---- ADMIN ----
  if (p.startsWith("/api/admin/")) {
    if (!user || user.role !== "admin") return json({ error: "Chỉ admin mới có quyền truy cập" }, 403);
    return await adminRoutes(req, env, url, p, method, user, C);
  }

  return json({ error: "Not found" }, 404);
}

// ============================================================
// Admin routes
// ============================================================
async function adminRoutes(req, env, url, p, method, user, C) {
  if (p === "/api/admin/stats") {
    const users = await dbGet(env, "SELECT COUNT(*) c, COALESCE(SUM(balance_vnd),0) bal FROM users");
    const keys = await dbGet(env, "SELECT COUNT(*) c, SUM(CASE WHEN status='active' THEN 1 ELSE 0 END) active FROM api_keys");
    const usage = await dbGet(env, "SELECT COUNT(*) reqs, COALESCE(SUM(input_tokens),0) inp, COALESCE(SUM(output_tokens),0) outp, COALESCE(SUM(cache_tokens),0) ca, COALESCE(SUM(cost_vnd),0) cost FROM usage_logs");
    const topup = await dbGet(env, "SELECT COALESCE(SUM(amount_vnd),0) s, COUNT(*) c FROM transactions");
    const series = await dbAll(env, "SELECT date(created_at) d, COUNT(*) reqs, COALESCE(SUM(cost_vnd),0) cost FROM usage_logs WHERE date(created_at) >= date('now','-14 days') GROUP BY date(created_at) ORDER BY d");
    const topUsers = await dbAll(env, `SELECT u.id, u.email, u.name, u.balance_vnd,
      (SELECT COUNT(*) FROM usage_logs l WHERE l.user_id = u.id) reqs,
      (SELECT COALESCE(SUM(cost_vnd),0) FROM usage_logs l WHERE l.user_id = u.id) spent
      FROM users u ORDER BY spent DESC LIMIT 8`);
    return json({ users: { total: users.c, total_balance_vnd: +Number(users.bal).toFixed(2) }, keys: { total: keys.c || 0, active: keys.active || 0 }, usage: { requests: usage.reqs, input_tokens: usage.inp, output_tokens: usage.outp, cache_tokens: usage.ca, cost_vnd: +Number(usage.cost).toFixed(2) }, topup: { total_vnd: +Number(topup.s).toFixed(2), count: topup.c }, series, topUsers });
  }
  if (p === "/api/admin/users") {
    const q = (url.searchParams.get("q") || "").toLowerCase();
    let rows = await dbAll(env, `SELECT u.id, u.email, u.name, u.balance_vnd, u.role, u.status, u.created_at,
      (SELECT COUNT(*) FROM api_keys k WHERE k.user_id = u.id) keys_count,
      (SELECT COUNT(*) FROM usage_logs l WHERE l.user_id = u.id) reqs,
      (SELECT COALESCE(SUM(cost_vnd),0) FROM usage_logs l WHERE l.user_id = u.id) spent
      FROM users u ORDER BY u.id DESC LIMIT 200`);
    if (q) rows = rows.filter((u) => u.email.toLowerCase().includes(q) || String(u.name || "").toLowerCase().includes(q) || String(u.id) === q);
    return json({ users: rows });
  }
  if (p.startsWith("/api/admin/users/") && p.endsWith("/balance") && method === "POST") {
    const id = Number(p.split("/")[4]);
    const amount = Number((await req.json().catch(() => ({}))).amount_vnd || 0);
    if (!amount) return json({ error: "Số tiền không hợp lệ" }, 400);
    await dbRun(env, "UPDATE users SET balance_vnd = MAX(0, balance_vnd + ?) WHERE id = ?", amount, id);
    await dbRun(env, "INSERT INTO transactions (tx_ref, user_id, amount_vnd, description) VALUES (?, ?, ?, ?)", `ADMIN_${Date.now()}_${id}`, id, amount, `Admin ${amount > 0 ? "cộng" : "trừ"} số dư`);
    return json({ ok: true });
  }
  if (p.startsWith("/api/admin/users/") && method === "PATCH") {
    const id = Number(p.split("/").pop());
    const b = await req.json().catch(() => ({}));
    if (b.status && ["active", "suspended"].includes(b.status)) await dbRun(env, "UPDATE users SET status = ? WHERE id = ?", b.status, id);
    if (b.role && ["user", "admin"].includes(b.role)) await dbRun(env, "UPDATE users SET role = ? WHERE id = ?", b.role, id);
    return json({ ok: true });
  }
  if (p === "/api/admin/keys") return json({ keys: await dbAll(env, "SELECT k.id, k.name, k.key_value, k.status, k.created_at, k.user_id, u.email FROM api_keys k JOIN users u ON u.id = k.user_id ORDER BY k.id DESC LIMIT 300") });
  if (p.startsWith("/api/admin/keys/") && method === "DELETE") { await dbRun(env, "DELETE FROM api_keys WHERE id = ?", Number(p.split("/").pop())); return json({ ok: true }); }
  if (p === "/api/admin/usage") {
    const page = Math.max(1, Number(url.searchParams.get("page") || 1));
    const limit = Math.min(100, Number(url.searchParams.get("limit") || 25));
    const rows = await dbAll(env, "SELECT l.*, u.email, k.name key_name FROM usage_logs l LEFT JOIN users u ON u.id = l.user_id LEFT JOIN api_keys k ON k.id = l.api_key_id ORDER BY l.id DESC LIMIT ? OFFSET ?", limit, (page - 1) * limit);
    return json({ rows, total: (await dbGet(env, "SELECT COUNT(*) c FROM usage_logs")).c, page, limit });
  }
  if (p === "/api/admin/transactions") return json({ transactions: await dbAll(env, "SELECT t.*, u.email FROM transactions t LEFT JOIN users u ON u.id = t.user_id ORDER BY t.id DESC LIMIT 200") });
  if (p === "/api/admin/giftcodes" && method === "GET") return json({ giftcodes: await dbAll(env, "SELECT * FROM giftcodes ORDER BY id DESC LIMIT 200") });
  if (p === "/api/admin/giftcodes" && method === "POST") {
    const b = await req.json().catch(() => ({}));
    const code = String(b.code || "").trim().toUpperCase(), amount = Number(b.amount_vnd || 0), maxUses = Math.max(1, Number(b.max_uses || 1));
    if (!code || !amount) return json({ error: "Thiếu mã hoặc số tiền" }, 400);
    if (await dbGet(env, "SELECT id FROM giftcodes WHERE code = ?", code)) return json({ error: "Mã đã tồn tại" }, 409);
    await dbRun(env, "INSERT INTO giftcodes (code, amount_vnd, max_uses) VALUES (?, ?, ?)", code, amount, maxUses);
    return json({ ok: true, code, amount_vnd: amount, max_uses: maxUses });
  }
  if (p.startsWith("/api/admin/giftcodes/") && method === "PATCH") {
    await dbRun(env, "UPDATE giftcodes SET active = ? WHERE id = ?", (await req.json().catch(() => ({}))).active ? 1 : 0, Number(p.split("/").pop()));
    return json({ ok: true });
  }
  if (p.startsWith("/api/admin/giftcodes/") && method === "DELETE") { await dbRun(env, "DELETE FROM giftcodes WHERE id = ?", Number(p.split("/").pop())); return json({ ok: true }); }
  if (p === "/api/admin/models" && method === "GET") return json({ models: await dbAll(env, "SELECT * FROM models ORDER BY sort_order ASC, id ASC") });
  if (p === "/api/admin/models" && method === "POST") {
    const b = await req.json().catch(() => ({}));
    const id = String(b.id || "").trim();
    if (!id) return json({ error: "Thiếu ID" }, 400);
    if (await dbGet(env, "SELECT id FROM models WHERE id = ?", id)) return json({ error: "Model đã tồn tại" }, 409);
    await dbRun(env, `INSERT INTO models (id, name, variant, tag, description, input_cost_usd, output_cost_usd, cache_cost_usd, context_window, max_out, provider, sort_order, active) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`,
      id, String(b.name || id), String(b.variant || "Bản gốc"), String(b.tag || ""), String(b.description || ""), Number(b.input_cost_usd || 0), Number(b.output_cost_usd || 0), Number(b.cache_cost_usd || 0), String(b.context_window || "1M"), String(b.max_out || "64K"), String(b.provider || ""), Number(b.sort_order || 99));
    return json({ ok: true, id });
  }
  if (p.startsWith("/api/admin/models/") && method === "PATCH") {
    const id = decodeURIComponent(p.split("/").slice(4).join("/"));
    const b = await req.json().catch(() => ({}));
    if (typeof b.active !== "undefined") await dbRun(env, "UPDATE models SET active = ? WHERE id = ?", b.active ? 1 : 0, id);
    if (typeof b.input_cost_usd === "number") await dbRun(env, "UPDATE models SET input_cost_usd = ? WHERE id = ?", b.input_cost_usd, id);
    if (typeof b.output_cost_usd === "number") await dbRun(env, "UPDATE models SET output_cost_usd = ? WHERE id = ?", b.output_cost_usd, id);
    if (typeof b.cache_cost_usd === "number") await dbRun(env, "UPDATE models SET cache_cost_usd = ? WHERE id = ?", b.cache_cost_usd, id);
    return json({ ok: true });
  }
  return json({ error: "Not found" }, 404);
}

// ---------- Worker export ----------
export default {
  async fetch(request, env, ctx) {
    const envWithCtx = Object.assign(Object.create(env), { ctx });
    try {
      return await main(request, envWithCtx);
    } catch (e) {
      return json({ error: "Server error: " + (e.message || e) }, 500);
    }
  },
};
