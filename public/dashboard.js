// ============================================================
// dashboard.js — AIApiGiare console (6 tab)
// ============================================================
const VIEW_META = {
  overview: { title: "Tổng quan", sub: "Theo dõi mức sử dụng API DeepSeek V4.1 Flash 1214 theo thời gian thực." },
  playground: { title: "AI Chat Playground", sub: "Chat trực tuyến có streaming, hiển thị số tiền tốn sau mỗi tin nhắn." },
  keys: { title: "API Keys", sub: "Quản lý khóa truy cập aigiare_sk_..., bật/tắt hoặc xoá." },
  topup: { title: "Nạp tiền", sub: "Nạp số dư qua VietQR, nội dung tự động NAP <user_id>." },
  logs: { title: "Nhật ký & Thống kê", sub: "Tra cứu request, token, cache hit, chi phí theo từng API Key." },
  models: { title: "Model & Bảng giá", sub: "Thông số, giới hạn context và đơn giá token (đã gồm hệ số lời)." },
    profile: { title: "Hồ sơ của tôi", sub: "Quản lý thông tin cá nhân, mật khẩu và phiên đăng nhập." },
  settings: { title: "Cài đặt", sub: "Cấu hình hồ sơ, model mặc định và giao diện." },
  docs: { title: "Tài liệu API", sub: "Hướng dẫn tích hợp chuẩn OpenAI SDK trỏ về gateway." },
  leaderboard: { title: "Xếp hạng Model AI", sub: "Realtime: lượt gọi, thị phần, token, TTFT p50/p90, SLA của từng model." },
  status: { title: "Trạng thái Model", sub: "Tỷ lệ thành công, TTFT và uptime 15 phút gần nhất của các model." },
  catalog: { title: "Danh mục Model", sub: "Toàn bộ model: giá gốc, ngữ cảnh, khả năng (vision, tools, reasoning)." },
};
const state = { user: null, overview: null, models: [], chats: [], activeChatId: null, activeChatMessages: [], logPage: 1, logLimit: 20, logModel: "" };
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
function fmtNum(n) { return Number(n || 0).toLocaleString("vi-VN"); }
function fmtVnd(n) { return Math.round(Number(n || 0)).toLocaleString("vi-VN") + "đ"; }
function fmtTime(iso) {
  if (!iso) return "—";
  const d = new Date(String(iso).replace(" ", "T") + (String(iso).includes("Z") ? "" : "Z"));
  return isNaN(d) ? String(iso) : `${String(d.getDate()).padStart(2, "0")}/${String(d.getMonth() + 1).padStart(2, "0")} ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}
function toast(msg) {
  const el = document.createElement("div"); el.className = "toast"; el.textContent = msg;
  $("toastStack").appendChild(el);
  setTimeout(() => el.remove(), 2600);
}
async function api(path, opts = {}) {
  const res = await fetch(path, { ...opts, headers: { "Content-Type": "application/json", ...(opts.headers || {}) }, credentials: "same-origin" });
  if (res.status === 401) { location.href = "/login"; throw new Error("401"); }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || "Lỗi máy chủ");
  return data;
}

// ---------- Navigation ----------
function switchView(view) {
  if (!VIEW_META[view]) view = "overview";
  document.querySelectorAll(".nav-item").forEach((b) => b.classList.toggle("active", b.dataset.view === view));
  document.querySelectorAll(".view").forEach((v) => v.classList.toggle("active", v.id === `view-${view}`));
  $("pageTitle").textContent = VIEW_META[view].title;
  $("pageSubtitle").textContent = VIEW_META[view].sub;
  if (view === "overview") loadOverview();
  if (view === "models") loadModelsView();
  if (view === "keys") { renderKeysTable(); loadOverview(); }
  if (view === "topup") loadTopup();
  if (view === "logs") loadLogs();
  if (view === "docs") renderDocs();
  if (view === "playground") { loadChatList(); updatePlaygroundModels(); }
  if (view === "profile") loadProfile();
  if (view === "settings") loadSettings();
  if (view === "leaderboard" || view === "status" || view === "catalog") { if (window.Insights) window.Insights.enter(view); }
}
document.querySelectorAll(".nav-item[data-view]").forEach((b) => b.addEventListener("click", () => switchView(b.dataset.view)));
$("adminLink").addEventListener("click", () => (location.href = "/admin-x7k2q9"));
document.querySelectorAll(".nav-item[data-view]").forEach((b) => b.addEventListener("click", () => switchView(b.dataset.view)));
document.querySelectorAll("[data-goto]").forEach((b) => b.addEventListener("click", () => switchView(b.dataset.goto)));
$("backHome").addEventListener("click", () => (location.href = "/"));
$("logoutBtn").addEventListener("click", async () => { await api("/api/auth/logout", { method: "POST" }).catch(() => {}); location.href = "/"; });
$("balanceChip").addEventListener("click", () => switchView("topup"));

// ---------- Boot ----------
(async function boot() {
  // 0) Render ngay từ cache localStorage (stale-while-revalidate) → trang hiện thông tin tức thì
  try {
    const cached = JSON.parse(localStorage.getItem("nw_overview_cache") || "null");
    if (cached && cached.d && cached.d.user && Date.now() - cached.t < 10 * 60 * 1000) {
      state.overview = cached.d; state.user = cached.d.user;
      $("userName").textContent = cached.d.user.name || cached.d.user.email;
      $("userAvatar").textContent = (cached.d.user.name || cached.d.user.email || "U").charAt(0).toUpperCase();
      syncBalance(cached.d.user); renderOverview(); renderKeysTable();
    }
  } catch (ev) {}
  try {
    // 1 request duy nhất: /api/overview đã trả user + kpi + keys → nhanh hơn 2x
    const d = await api("/api/overview");
    state.overview = d;
    state.user = d.user;
    $("userName").textContent = d.user.name || d.user.email;
    $("userAvatar").textContent = (d.user.name || d.user.email || "U").charAt(0).toUpperCase();
    syncBalance(d.user);
    renderOverview();
    renderKeysTable();
    try { localStorage.setItem("nw_overview_cache", JSON.stringify({ t: Date.now(), d })); } catch (ev) {}
    loadModels(); // chạy song song, không chặn render
    const adm = document.getElementById("adminLink");
    if (adm && d.user.role === "admin") adm.style.display = "";
  } catch (e) { toast(e.message); }
})();

// Áp dụng hash ngay khi trang mở và khi hash thay đổi
(function applyHashView() {
  const apply = () => { const v = viewFromHash(); if (v) switchView(v); };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", apply); else setTimeout(apply, 0);
  window.addEventListener("hashchange", apply);
})();

function fmtTokensShort(n) {
  n = Number(n || 0);
  if (n >= 1e9) return (n / 1e9).toFixed(2) + "B";
  if (n >= 1e6) return (n / 1e6).toFixed(2) + "M";
  if (n >= 1e3) return (n / 1e3).toFixed(1) + "K";
  return String(Math.round(n));
}
const TOKENS_PER_VND = 1000000 / 42;
function syncBalance(u) {
  if (!u) return;
  state.user = { ...(state.user || {}), ...u };
  const tok = Math.max(0, Math.round(Number(u.balance_vnd || 0) * TOKENS_PER_VND));
  $("balanceChip").textContent = fmtVnd(u.balance_vnd) + " · " + fmtTokensShort(tok) + " tok";
  $("kpiBalance").textContent = fmtVnd(u.balance_vnd);
  if ($("kpiBalanceTok")) $("kpiBalanceTok").textContent = fmtNum(tok) + " token khả dụng";
  $("kpiBalanceUsd").textContent = `42đ / 1M token · 1.000đ = 23,8M token (Qwen4: 650đ / 1M token)`;
  if ($("memoText")) $("memoText").textContent = `SEVQR NAP ${u.id}`;
  if ($("memoText2")) $("memoText2").textContent = `SEVQR NAP ${u.id}`;
}

// ---------- Copy (mọi nút [data-copy], có fallback execCommand) ----------
function legacyCopy(text) {
  try {
    const ta = document.createElement("textarea");
    ta.value = text; ta.setAttribute("readonly", "");
    ta.style.cssText = "position:fixed;top:0;left:0;opacity:0;pointer-events:none";
    document.body.appendChild(ta); ta.focus(); ta.select(); ta.setSelectionRange(0, ta.value.length);
    const ok = document.execCommand("copy"); ta.remove(); return ok;
  } catch (e) { return false; }
}
function copyText(text) {
  return new Promise((resolve) => {
    try {
      if (navigator.clipboard && window.isSecureContext) {
        navigator.clipboard.writeText(text).then(() => resolve(true)).catch(() => resolve(legacyCopy(text)));
        return;
      }
    } catch (e) {}
    resolve(legacyCopy(text));
  });
}
document.addEventListener("click", async (e) => {
  const el = e.target.closest("[data-copy]"); if (!el) return;
  const text = el.getAttribute("data-copy") || ""; if (!text) return;
  const old = el.textContent;
  const ok = await copyText(text);
  if (!ok) { toast("Không sao chép được — hãy bôi đen và Ctrl+C"); return; }
  el.textContent = "Đã copy ✓";
  setTimeout(() => { el.textContent = old; }, 1600);
});

// ---------- Deep link: /dashboard#keys (từ banner "Lấy API Key") ----------
function viewFromHash() {
  const h = String(location.hash || "").replace(/^#/, "").replace(/^view-/, "");
  return h && typeof VIEW_META !== "undefined" && VIEW_META[h] ? h : null;
}

// ---------- Overview ----------
async function loadOverview() {
  try { const d = await api("/api/overview"); state.overview = d; syncBalance(d.user); renderOverview(); try { localStorage.setItem("nw_overview_cache", JSON.stringify({ t: Date.now(), d })); } catch (ev) {} } catch (e) {}
}
function renderOverview() {
  const d = state.overview; if (!d) return;
  const k = d.kpi || {};
  const today = d.today || { cost: 0, tokens: 0, reqs: 0 };
  const all = d.all || { cost: k.total_cost_vnd || 0, tokens: (k.input_tokens || 0) + (k.output_tokens || 0), reqs: k.requests || 0 };
  if ($("kpiTodayCost")) $("kpiTodayCost").textContent = fmtVnd(today.cost);
  if ($("kpiTodaySub")) $("kpiTodaySub").textContent = `${fmtNum(today.tokens)} token · ${fmtNum(today.reqs)} req · ${fmtTokensShort((today.cost || 0) * TOKENS_PER_VND)} tok`;
  if ($("kpiTotalCost")) $("kpiTotalCost").textContent = fmtVnd(all.cost);
  if ($("kpiTotalSub")) $("kpiTotalSub").textContent = `${fmtNum(all.tokens)} token · ${fmtNum(all.reqs)} req · ${fmtTokensShort((all.cost || 0) * TOKENS_PER_VND)} tok`;
  if ($("kpiTokens")) $("kpiTokens").textContent = fmtNum(all.tokens || ((k.input_tokens || 0) + (k.output_tokens || 0)));
  if ($("kpiTokenSub")) $("kpiTokenSub").textContent = `in ${fmtNum(k.input_tokens)} · out ${fmtNum(k.output_tokens)}`;
  renderStatPeriod();
  renderBreakdown(d.byModel);
  renderByKey(d.byKey || []);
  renderRecent(d.recent);
}
let statPeriod = "day";
function renderStatPeriod() {
  const d = state.overview; if (!d) return;
  const map = { day: d.today || {}, month: d.month || {}, year: d.year || {} };
  const s = map[statPeriod] || {};
  const labels = { day: "hôm nay", month: "tháng này", year: "năm nay" };
  if ($("stPeriodLabel")) $("stPeriodLabel").textContent = labels[statPeriod] || "ngày";
  if ($("stCost")) $("stCost").textContent = fmtVnd(s.cost || 0);
  if ($("stCostSub")) $("stCostSub").textContent = labels[statPeriod];
  if ($("stTokens")) $("stTokens").textContent = fmtNum(s.tokens || 0);
  if ($("stTokensSub")) $("stTokensSub").textContent = `in ${fmtNum(s.input_tokens)} · out ${fmtNum(s.output_tokens)}`;
  if ($("stReqs")) $("stReqs").textContent = fmtNum(s.reqs || 0);
  if ($("stReqsSub")) $("stReqsSub").textContent = "request";
  if ($("stCache")) $("stCache").textContent = `${s.input_tokens > 0 ? Math.round((s.cache_tokens / s.input_tokens) * 1000) / 10 : 0}%`;
  if ($("stCacheSub")) $("stCacheSub").textContent = `${fmtNum(s.cache_tokens || 0)} cache token`;
  renderChart(d, statPeriod);
}
function renderChart(d, period) {
  const svg = $("overviewChart"); if (!svg) return;
  const W = 700, H = 200, P = 24;
  let rows = [];
  if (period === "day") rows = (d.series || []).slice(-14).map((x) => ({ label: String(x.d || "").slice(5), tokens: x.tokens || 0, reqs: x.reqs || 0, cost: x.cost || 0, title: x.d }));
  else if (period === "month") rows = (d.months || []).map((x) => ({ label: String(x.ym || "").slice(2), tokens: x.tokens || 0, reqs: x.reqs || 0, cost: x.cost || 0, title: x.ym }));
  else rows = (d.years || []).map((x) => ({ label: x.y, tokens: x.tokens || 0, reqs: x.reqs || 0, cost: x.cost || 0, title: x.y }));
  if (!rows.length || rows.every((x) => !x.tokens && !x.reqs)) {
    svg.innerHTML = `<text x="350" y="105" text-anchor="middle" fill="#7c8798" font-size="13">Chưa có dữ liệu usage</text>`;
    return;
  }
  const max = Math.max(10, ...rows.map((x) => x.tokens));
  const bw = (W - P * 2) / rows.length;
  let bars = "";
  rows.forEach((x, i) => {
    const h = Math.max(2, (x.tokens / max) * (H - P * 2 - 20));
    const bx = P + i * bw + 4, by = H - P - h, w = Math.max(4, bw - 8);
    bars += `<rect x="${bx}" y="${by}" width="${w}" height="${h}" rx="4" fill="url(#g1)"><title>${x.title}: ${fmtNum(x.tokens)} tokens · ${x.reqs} req · ${fmtVnd(x.cost)}</title></rect>`;
    bars += `<text x="${bx + w / 2}" y="${H - 6}" text-anchor="middle" fill="#7c8798" font-size="9">${x.label}</text>`;
  });
  svg.innerHTML = `<defs><linearGradient id="g1" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffb020"/><stop offset="1" stop-color="#ff8a00" stop-opacity=".35"/></linearGradient></defs>${bars}`;
}
function renderBreakdown(byModel) {
  const box = $("modelBreakdown"); if (!box) return;
  const rows = Array.isArray(byModel) ? byModel : [];
  if (!rows.length) { box.innerHTML = '<span class="muted">Chưa có dữ liệu</span>'; return; }
  const total = rows.reduce((s, r) => s + Number(r.cost || 0), 0) || 1;
  box.innerHTML = rows.map((r) => {
    const pct = Math.max(0, Math.min(100, (Number(r.cost || 0) / total) * 100));
    return `<div class="model-bd-row" style="margin-bottom:8px">` +
      `<div style="display:flex;justify-content:space-between;gap:8px;font-size:12.5px"><span class="mono" style="overflow-wrap:anywhere">${esc(r.model || '?')}</span><span class="mono">${fmtNum(r.reqs)} req · ${fmtVnd(r.cost)}</span></div>` +
      `<div style="height:6px;border-radius:999px;background:rgba(255,255,255,.08);margin-top:4px;overflow:hidden"><div style="height:100%;width:${pct.toFixed(1)}%;background:linear-gradient(90deg,#ffb020,#ff8a00);border-radius:999px"></div></div>` +
    `</div>`;
  }).join("");
}
function renderByKey(byKey) {
  const body = $("byKeyBody"); if (!body) return;
  if ($("byKeyTotal")) $("byKeyTotal").textContent = `${byKey.length} key`;
  if (!byKey.length) { body.innerHTML = '<tr><td colspan="5" class="empty-cell">Chưa có API Key.</td></tr>'; return; }
  body.innerHTML = byKey.map((k) => `<tr>
    <td><strong>${esc(k.name || "Key")}</strong> <span class="muted mono" style="font-size:11px">#${k.id}</span></td>
    <td class="mono">${fmtNum(k.reqs)}</td>
    <td class="mono">${fmtNum(k.tokens)}</td>
    <td class="mono">${fmtVnd(k.cost)}</td>
    <td class="mono">${fmtVnd(k.today_cost)} <span class="muted" style="font-size:11px">· ${fmtNum(k.today_tokens)} tok</span></td>
  </tr>`).join("");
}
function renderRecent(rows) {
  const body = $("recentBody");
  if (!rows || !rows.length) { body.innerHTML = `<tr><td colspan="8" class="empty-cell">Chưa có request nào. Gọi API hoặc chat trong Playground.</td></tr>`; return; }
  body.innerHTML = rows.map((r) => `<tr>
    <td class="mono">${fmtTime(r.created_at)}</td>
    <td class="mono" style="font-size:12px">${esc(r.model)}</td>
    <td>${esc(r.key_name || "—")}</td>
    <td class="mono">${fmtNum(r.input_tokens)}</td><td class="mono">${fmtNum(r.output_tokens)}</td><td class="mono">${fmtNum(r.cache_tokens)}</td>
    <td class="mono">${fmtVnd(r.cost_vnd)}</td>
    <td><span class="status-badge status-${r.status}">${r.status}</span></td>
  </tr>`).join("");
}

// ---------- Models ----------
async function loadModels() {
  try {
    const d = await api("/api/models");
    state.models = d.models;
    state.usd_rate = d.usd_rate;
    fillModelSelect();
    renderDocsModels();
  } catch (e) { toast(e.message); }
}
function fillModelSelect() {
  const sel = $("pgModelSel"); if (!sel) return;
  sel.innerHTML = state.models.map((m) => `<option value="${esc(m.id)}">${esc(m.id)} — ${m.input_per_1m}đ / ${m.output_per_1m}đ (1M tok)</option>`).join("");
  if (state.user?.default_model && state.models.some((m) => m.id === state.user.default_model)) sel.value = state.user.default_model;
}
function renderDocsModels() {
  const body = $("docsModelsBody"); if (!body) return;
  body.innerHTML = state.models.map((m) => `<tr>
    <td class="mono" style="font-size:12px">${esc(m.id)}</td>
    <td><span class="status-badge">${esc(m.variant)}</span></td>
    <td class="mono">${esc(m.context_window)}</td>
    <td class="mono">${m.input_per_1m}đ</td><td class="mono">${m.output_per_1m}đ</td><td class="mono">${m.cache_per_1m}đ</td>
    <td><button class="btn btn-outline btn-xs" data-copy-mid="${esc(m.id)}">Copy</button></td>
  </tr>`).join("");
  body.querySelectorAll("[data-copy-mid]").forEach((b) => b.addEventListener("click", () => { navigator.clipboard.writeText(b.dataset.copyMid).catch(() => {}); toast(`Đã sao chép ${b.dataset.copyMid}`); }));
}

// ---------- Keys ----------
let keySearch = "";
let revealedKeys = new Set(); // id key đang hiện đầy đủ
function maskKey(v) {
  const s = String(v || "");
  if (s.length <= 18) return s;
  return s.slice(0, 12) + "••••••••••" + s.slice(-4);
}
function renderKeysTable() {
  const body = $("keysBody"); if (!body) return;
  let keys = (state.overview?.keys || []).slice().sort((a, b) => b.id - a.id);
  if (keySearch) keys = keys.filter((k) => String(k.name).toLowerCase().includes(keySearch.toLowerCase()) || String(k.key_value).includes(keySearch));
  const cnt = $("keysCountLabel"); if (cnt) cnt.textContent = `(${(state.overview?.keys || []).length})`;
  if (!keys.length) { body.innerHTML = `<tr><td colspan="5" class="empty-cell">Chưa có API Key. Bấm "+ Tạo API Key" bên trên.</td></tr>`; return; }
  body.innerHTML = keys.map((k) => {
    const shown = revealedKeys.has(k.id);
    const rpm = Number(k.rpm_limit || 0);
    const budget = Number(k.budget_limit_vnd || 0);
    const spent = Number(k.spent_month_vnd || 0);
    const expOn = !!k.expires_enabled && !!k.expires_at;
    const pct = budget > 0 ? Math.min(100, Math.round((spent / budget) * 100)) : 0;
    return `<tr>
      <td><strong>${esc(k.name)}</strong></td>
      <td>
        <div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap">
          <code class="mono" style="font-size:12px;color:var(--amber)">${esc(shown ? k.key_value : maskKey(k.key_value))}</code>
          <button class="btn btn-outline btn-xs" data-reveal-key="${k.id}" title="Hiện/ẩn">${shown ? "Ẩn" : "Xem"}</button>
          <button class="btn btn-outline btn-xs" data-copy-key="${esc(k.key_value)}">Copy</button>
        </div>
      </td>
      <td class="mono" style="min-width:160px">
        <div>${fmtVnd(spent)} / ${budget > 0 ? fmtVnd(budget) : "∞"}</div>
        ${budget > 0 ? `<div class="mb-track" style="width:120px;margin-top:4px"><span class="mb-fill" style="width:${pct}%"></span></div>` : ""}
      </td>
      <td class="mono">${rpm > 0 ? rpm + " RPM" : "<span class='muted'>∞</span>"}</td>
      <td class="mono">${expOn ? fmtTime(k.expires_at) : "<span class='muted'>Không hết hạn</span>"}</td>
      <td class="mono">${fmtTime(k.created_at)}</td>
      <td><span class="status-badge status-${k.status === "active" ? "200" : "4xx"}">${k.status === "active" ? "Đang bật" : "Đã tắt"}</span></td>
      <td><div class="row-actions">
        <button class="btn btn-outline btn-xs" data-edit-key="${k.id}">Sửa</button>
        <button class="btn btn-outline btn-xs" data-toggle-key="${k.id}" data-cur="${k.status}">${k.status === "active" ? "Tắt" : "Bật"}</button>
        <button class="btn btn-danger-outline btn-xs" data-del-key="${k.id}">Xoá</button>
      </div></td>
    </tr>`;
  }).join("");
  body.querySelectorAll("[data-reveal-key]").forEach((b) => b.addEventListener("click", () => {
    const id = Number(b.dataset.revealKey);
    if (revealedKeys.has(id)) revealedKeys.delete(id); else revealedKeys.add(id);
    renderKeysTable();
  }));
  body.querySelectorAll("[data-copy-key]").forEach((b) => b.addEventListener("click", async () => {
    try { await navigator.clipboard.writeText(b.dataset.copyKey); toast("Đã sao chép API Key"); } catch { toast("Không sao chép được"); }
  }));
  body.querySelectorAll("[data-edit-key]").forEach((b) => b.addEventListener("click", () => editKey(Number(b.dataset.editKey))));
  body.querySelectorAll("[data-toggle-key]").forEach((b) => b.addEventListener("click", async () => {
    const next = b.dataset.cur === "active" ? "disabled" : "active";
    try { await api(`/api/keys/${b.dataset.toggleKey}`, { method: "PATCH", body: JSON.stringify({ status: next }) }); await loadOverview(); renderKeysTable(); toast(next === "active" ? "Đã bật key" : "Đã tắt key"); } catch (e) { toast(e.message); }
  }));
  body.querySelectorAll("[data-del-key]").forEach((b) => b.addEventListener("click", async () => {
    if (!confirm("Xoá API Key này? Hành động không thể hoàn tác.")) return;
    try { await api(`/api/keys/${b.dataset.delKey}`, { method: "DELETE" }); await loadOverview(); renderKeysTable(); toast("Đã xoá key"); } catch (e) { toast(e.message); }
  }));
}
// Hộp sửa key (name, rpm_limit, budget_limit_vnd, expires)
async function editKey(id) {
  const k = (state.overview?.keys || []).find((x) => x.id === id);
  if (!k) return;
  const name = prompt("Tên key:", k.name || "");
  if (name === null) return;
  const rpm = prompt("Giới hạn tốc độ RPM (0 = không giới hạn):", String(k.rpm_limit || 0));
  if (rpm === null) return;
  const budget = prompt("Giới hạn chi tiêu hàng tháng (đ, 0 = không giới hạn):", String(k.budget_limit_vnd || 0));
  if (budget === null) return;
  const expTxt = prompt("Ngày hết hạn YYYY-MM-DD (để trống = không hết hạn):", k.expires_at ? String(k.expires_at).slice(0, 10) : "");
  if (expTxt === null) return;
  try {
    await api(`/api/keys/${id}`, { method: "PATCH", body: JSON.stringify({
      name: name.trim(), rpm_limit: Number(rpm) || 0, budget_limit_vnd: Number(budget) || 0,
      expires_enabled: !!expTxt.trim(), expires_at: expTxt.trim() || null,
    }) });
    await loadOverview(); renderKeysTable(); toast("Đã cập nhật key");
  } catch (e) { toast(e.message); }
}
const keySearchInput = $("keySearchInput");
if (keySearchInput) keySearchInput.addEventListener("input", (e) => { keySearch = e.target.value.trim(); renderKeysTable(); });

async function createKeyFromForm() {
  const nameEl = $("newKeyName");
  const name = (nameEl?.value || "").trim() || "Key mới";
  const rpm = Number($("newKeyRpm")?.value || 0);
  const budget = Number($("newKeyBudget")?.value || 0);
  const expOn = !!$("newKeyExpiresOn")?.checked;
  const expVal = $("newKeyExpires")?.value || "";
  const btn = $("createKeySubmit");
  if (btn) { btn.disabled = true; btn.textContent = "Đang tạo..."; }
  try {
    const r = await api("/api/keys/create", { method: "POST", body: JSON.stringify({
      name, rpm_limit: rpm > 0 ? rpm : 0, budget_limit_vnd: budget > 0 ? budget : 0,
      expires_enabled: expOn && !!expVal, expires_at: expOn && expVal ? expVal : null,
    }) });
    const keyValue = r.key.key_value;
    // Hiện key vừa tạo ngay trong form (có nút Copy)
    const box = $("keyCreatedBox");
    if (box) { box.style.display = ""; $("newKeyValue").textContent = keyValue; }
    if (nameEl) nameEl.value = "";
    if ($("newKeyRpm")) $("newKeyRpm").value = "";
    if ($("newKeyBudget")) $("newKeyBudget").value = "";
    if ($("newKeyExpiresOn")) { $("newKeyExpiresOn").checked = false; $("newKeyExpires").disabled = true; $("newKeyExpires").value = ""; }
    revealedKeys.add(r.key.id);
    try { await navigator.clipboard.writeText(keyValue); toast("Đã tạo key + tự copy vào clipboard"); }
    catch { toast("Đã tạo key — bấm Copy để lấy key"); }
    await loadOverview(); renderKeysTable();
  } catch (e) { toast(e.message); }
  finally { if (btn) { btn.disabled = false; btn.textContent = "+ Tạo API Key"; } }
}
$("createKeySubmit")?.addEventListener("click", createKeyFromForm);
$("newKeyName")?.addEventListener("keydown", (e) => { if (e.key === "Enter") createKeyFromForm(); });
// Bật/tắt ngày hết hạn trong form
$("newKeyExpiresOn")?.addEventListener("change", (e) => {
  const inp = $("newKeyExpires"); if (inp) { inp.disabled = !e.target.checked; if (!e.target.checked) inp.value = ""; }
});
$("copyNewKey")?.addEventListener("click", async () => {
  const v = $("newKeyValue")?.textContent || "";
  try { await navigator.clipboard.writeText(v); toast("Đã sao chép key"); } catch { toast("Không sao chép được"); }
});

// ---------- Modal tạo key ----------
function openCreateKeyModal() {
  const m = $("createKeyModal"); if (!m) return;
  const box = $("keyCreatedBox"); if (box) box.style.display = "none";
  m.classList.add("open"); m.setAttribute("aria-hidden", "false");
  setTimeout(() => $("newKeyName")?.focus(), 60);
}
function closeCreateKeyModal() {
  const m = $("createKeyModal"); if (!m) return;
  m.classList.remove("open"); m.setAttribute("aria-hidden", "true");
}
$("openCreateKey")?.addEventListener("click", openCreateKeyModal);
$("closeCreateKey")?.addEventListener("click", closeCreateKeyModal);
$("cancelCreateKey")?.addEventListener("click", closeCreateKeyModal);
$("createKeyModal")?.addEventListener("click", (e) => { if (e.target === $("createKeyModal")) closeCreateKeyModal(); });
document.addEventListener("keydown", (e) => { if (e.key === "Escape") closeCreateKeyModal(); });

// ---------- Thống kê theo ngày / tháng / năm ----------
document.querySelectorAll("#stPeriodTabs .seg").forEach((b) => b.addEventListener("click", () => {
  statPeriod = b.dataset.period || "day";
  document.querySelectorAll("#stPeriodTabs .seg").forEach((x) => x.classList.toggle("active", x === b));
  renderStatPeriod();
}));
if (document.querySelector("#stPeriodTabs .seg")) document.querySelector("#stPeriodTabs .seg").classList.add("active");

// ---------- Topup ----------
let topupInfo = null, currentAmount = 50000, topupOrderAmount = 0;
let topupPollTimer = null, topupLastId = 0, topupPollTimer2 = null;
async function loadTopup() {
  try {
    topupInfo = await api("/api/billing/info");
    if ($("bankName")) $("bankName").textContent = topupInfo.bank_name;
    if ($("bankAcc")) $("bankAcc").textContent = topupInfo.bank_account;
    if ($("accName")) $("accName").textContent = topupInfo.account_name;
    const inv = await api("/api/billing/invoices");
    renderInvoices(inv.invoices);
    const chk = await api("/api/billing/check?since=" + topupLastId);
    topupLastId = Math.max(topupLastId, Number(chk.latest_id || 0));
    startTopupPoll();
  } catch (e) { toast(e.message); }
}
function startTopupPoll() {
  if (topupPollTimer) return;
  topupPollTimer = setInterval(async () => {
    try {
      const d = await api("/api/billing/check?since=" + topupLastId);
      const fresh = d.new_txs || [];
      if (fresh.length) {
        const sum = fresh.reduce((s, x) => s + Number(x.amount_vnd || 0), 0);
        topupLastId = Math.max(topupLastId, Number(d.latest_id || 0));
        toast("Đã nhận " + fmtVnd(sum) + " vào ví!");
        syncBalance({ ...(state.user || {}), balance_vnd: d.balance_vnd });
        const inv = await api("/api/billing/invoices"); renderInvoices(inv.invoices);
        loadOverview();
        if (topupOrderAmount) { const el = $("tpStatus"); if (el) { el.className = "ins-pill ok"; el.textContent = "✓ Đã nhận " + fmtVnd(sum) + " — ví đã cộng tiền"; } setTimeout(() => { if (topupOrderAmount) closeTopupModal(); }, 1400); }
      }
    } catch (e) {}
  }, 5000);
}
function openTopupModal(amount) {
  topupOrderAmount = Math.max(20000, Math.round(Number(amount || 20000)));
  currentAmount = topupOrderAmount;
  const m = $("topupModal"); if (!m) return;
  m.classList.add("open"); m.setAttribute("aria-hidden", "false");
  refreshQr();
}
function closeTopupModal() {
  const m = $("topupModal"); if (!m) return;
  m.classList.remove("open"); m.setAttribute("aria-hidden", "true");
  topupOrderAmount = 0;
}
async function refreshQr() {
  const amt = topupOrderAmount || currentAmount;
  try {
    const r = await api(`/api/billing/qr?amount=${amt}`);
    if ($("qrImg")) $("qrImg").src = r.qr;
    if ($("tpAmount")) $("tpAmount").textContent = Number(r.amount).toLocaleString("vi-VN") + "đ = " + Math.round(Number(r.amount) * TOKENS_PER_VND).toLocaleString("vi-VN") + " token";
    if ($("tpBank")) $("tpBank").textContent = r.bank || (topupInfo && topupInfo.bank_name) || "";
    if ($("tpAcc")) $("tpAcc").textContent = r.account || (topupInfo && topupInfo.bank_account) || "";
    if ($("tpName")) $("tpName").textContent = r.account_name || (topupInfo && topupInfo.account_name) || "";
    if ($("tpMemo")) $("tpMemo").textContent = r.memo;
    const el = $("tpStatus"); if (el) { el.className = "ins-pill warn"; el.textContent = "⏳ Đang chờ thanh toán… tự kiểm tra mỗi 5s"; }
  } catch (e) { toast(e.message); }
}
document.querySelectorAll("#amountPresets .seg").forEach((b) => b.addEventListener("click", () => {
  document.querySelectorAll("#amountPresets .seg").forEach((x) => x.classList.remove("active"));
  b.classList.add("active");
  currentAmount = Number(b.dataset.amt);
  if ($("customAmount")) $("customAmount").value = currentAmount;
}));
$("customAmount")?.addEventListener("input", () => {
  const v = Number($("customAmount").value || 0);
  if (v >= 20000) currentAmount = Math.round(v);
  document.querySelectorAll("#amountPresets .seg").forEach((x) => x.classList.toggle("active", Number(x.dataset.amt) === currentAmount));
});
$("openTopupQr")?.addEventListener("click", () => {
  const raw = Number($("customAmount")?.value || currentAmount || 0);
  if (!raw || raw < 20000) { toast("Số tiền nạp tối thiểu 20.000đ"); return; }
  openTopupModal(raw);
});
$("closeTopupModal")?.addEventListener("click", closeTopupModal);
$("topupModal")?.addEventListener("click", (e) => { if (e.target === $("topupModal")) closeTopupModal(); });
$("copyMemo")?.addEventListener("click", () => { const v = ($("tpMemo")?.textContent || "").trim(); if (!v || v === "—") return; navigator.clipboard.writeText(v).catch(() => {}); toast("Đã copy nội dung: " + v); });
$("copyAmount")?.addEventListener("click", () => { const v = String(topupOrderAmount || currentAmount || ""); navigator.clipboard.writeText(v).catch(() => {}); toast("Đã copy số tiền: " + Number(v).toLocaleString("vi-VN") + "đ"); });
$("topupRefreshHistory")?.addEventListener("click", async () => { try { const inv = await api("/api/billing/invoices"); renderInvoices(inv.invoices); toast("Đã làm mới lịch sử"); } catch (e) { toast(e.message); } });
function renderInvoices(rows) {
  const body = $("invoicesBody");
  if (!rows || !rows.length) { body.innerHTML = `<tr><td colspan="4" class="empty-cell">Chưa có giao dịch nạp tiền.</td></tr>`; return; }
  body.innerHTML = rows.map((r) => `<tr><td class="mono" style="font-size:12px">${esc(r.tx_ref)}</td><td class="mono">${fmtVnd(r.amount_vnd)}</td><td>${esc(r.description)}</td><td class="mono">${fmtTime(r.created_at)}</td></tr>`).join("");
}
// ---------- Logs ----------
async function loadLogs() {
  try {
    const q = new URLSearchParams({ page: state.logPage, limit: state.logLimit });
    if (state.logModel) q.set("model", state.logModel);
    const d = await api(`/api/requests?${q.toString()}`);
    const body = $("logsBody");
    if (!d.rows.length) body.innerHTML = `<tr><td colspan="10" class="empty-cell">Không có request nào.</td></tr>`;
    else body.innerHTML = d.rows.map((r) => `<tr>
      <td class="mono">${r.id}</td>
      <td class="mono">${fmtTime(r.created_at)}</td>
      <td class="mono" style="font-size:12px">${esc(r.model)}</td>
      <td>${esc(r.key_name || "—")}</td>
      <td class="mono">${fmtNum(r.input_tokens)}</td><td class="mono">${fmtNum(r.output_tokens)}</td><td class="mono">${fmtNum(r.cache_tokens)}</td>
      <td class="mono">${fmtVnd(r.cost_vnd)}</td><td class="mono">${r.ttft_ms || 0}ms</td>
      <td><span class="status-badge status-${r.status}">${r.status}</span></td>
    </tr>`).join("");
    const totalPages = Math.max(1, Math.ceil(d.total / state.logLimit));
    $("logsPageInfo").textContent = `Trang ${state.logPage} / ${totalPages} · ${d.total} request`;
    $("logsPrev").disabled = state.logPage <= 1;
    $("logsNext").disabled = state.logPage >= totalPages;
    const k = state.overview?.kpi;
    if (k) {
      $("logKpiReq").textContent = fmtNum(k.requests);
      $("logKpiTok").textContent = fmtNum(k.input_tokens + k.output_tokens);
      $("logKpiCache").textContent = `${k.cache_hit_rate}%`;
      $("logKpiCost").textContent = fmtVnd(k.total_cost_vnd);
    }
  } catch (e) { toast(e.message); }
}
$("logReload").addEventListener("click", () => { state.logModel = $("logFilterModel").value.trim(); state.logPage = 1; loadLogs(); });
$("logsPrev").addEventListener("click", () => { if (state.logPage > 1) { state.logPage--; loadLogs(); } });
$("logsNext").addEventListener("click", () => { state.logPage++; loadLogs(); });

// ---------- Docs ----------
let activeDocLang = "curl";
function docsCodeText() {
  const model = $("pgModelSel")?.value || "deepseek-v4.1-flash-1214";
  const base = "https://aiapigiare.pages.dev/v1";
  if (activeDocLang === "curl") return `curl ${base}/chat/completions \\
  -H "Authorization: Bearer aigiare_sk_..." \\
  -H "Content-Type: application/json" \\
  -d '{
    "model": "${model}",
    "messages": [{"role": "user", "content": "Xin chào!"}],
    "stream": true
  }'`;
  if (activeDocLang === "python") return `from openai import OpenAI

client = OpenAI(base_url="${base}", api_key="aigiare_sk_...")
res = client.chat.completions.create(
    model="${model}",
    messages=[{"role": "user", "content": "Xin chào!"}],
    stream=True,
)
for chunk in res:
    print(chunk.choices[0].delta.content or "", end="")`;
  return `import OpenAI from "openai";

const client = new OpenAI({ baseURL: "${base}", apiKey: process.env.AIGIARE_API_KEY });
const stream = await client.chat.completions.create({
  model: "${model}",
  messages: [{ role: "user", content: "Xin chào!" }],
  stream: true,
});
for await (const chunk of stream) process.stdout.write(chunk.choices[0]?.delta?.content || "");`;
}
function renderDocs() { $("docsCode").textContent = docsCodeText(); renderDocsModels(); }
document.querySelectorAll("[data-doc-lang]").forEach((b) => b.addEventListener("click", () => {
  document.querySelectorAll("[data-doc-lang]").forEach((x) => x.classList.remove("active"));
  b.classList.add("active"); activeDocLang = b.dataset.docLang; renderDocs();
}));
$("docsCopy").addEventListener("click", () => { navigator.clipboard.writeText(docsCodeText()).catch(() => {}); toast("Đã sao chép đoạn code"); });

// ---------- Playground chat ----------
function updatePlaygroundModels() { if (!state.models.length) loadModels(); else fillModelSelect(); }
$("pgTemp").addEventListener("input", () => ($("pgTempVal").textContent = $("pgTemp").value));
$("pgMax").addEventListener("input", () => ($("pgMaxVal").textContent = $("pgMax").value));

async function loadChatList() {
  try {
    const d = await api("/api/chats"); state.chats = d.chats; renderChatList();
  } catch {}
  if (!state.activeChatId) startNewChat(false);
}
function renderChatList() {
  const box = $("pgChatList");
  if (!state.chats.length) { box.innerHTML = `<span class="muted" style="font-size:12px">Chưa có lịch sử</span>`; return; }
  box.innerHTML = state.chats.map((c) => `<div class="chat-item" data-chat="${c.id}"><span>${esc(c.title)}</span><span class="muted mono" style="font-size:10.5px">${fmtTime(c.updated_at)}</span></div>`).join("");
  box.querySelectorAll("[data-chat]").forEach((el) => el.addEventListener("click", () => openChat(Number(el.dataset.chat))));
}
async function openChat(id) {
  try {
    const d = await api(`/api/chats/${id}`);
    state.activeChatId = id; state.activeChatMessages = d.chat.messages || [];
    renderChatMessages();
  } catch (e) { toast(e.message); }
}
function startNewChat(showToast = true) {
  state.activeChatId = null; state.activeChatMessages = []; renderChatMessages();
  if (showToast) toast("Đã bắt đầu chat mới");
}
$("pgNewChat").addEventListener("click", () => startNewChat());
function renderChatMessages() {
  const box = $("pgChatBox");
  if (!state.activeChatMessages.length) { box.innerHTML = `<div class="muted" style="font-size:12.5px;padding:14px 0">Gửi tin nhắn để bắt đầu. Số tiền tốn sẽ hiện dưới mỗi tin ai.</div>`; return; }
  box.innerHTML = state.activeChatMessages.map((m) => `<div class="chat-bubble ${m.role}">${esc(m.content)}${m.cost_vnd != null ? `<div class="mono muted" style="font-size:10.5px;margin-top:6px">−${fmtVnd(m.cost_vnd)}</div>` : ""}</div>`).join("");
  box.scrollTop = box.scrollHeight;
}
$("pgSend").addEventListener("click", sendChat);
$("pgInput").addEventListener("keydown", (e) => { if ((e.ctrlKey || e.metaKey) && e.key === "Enter") sendChat(); });

async function sendChat() {
  const text = $("pgInput").value.trim(); if (!text) return;
  const model = $("pgModelSel").value;
  const sys = $("pgSystem").value.trim();
  const messages = [];
  if (sys) messages.push({ role: "system", content: sys });
  state.activeChatMessages.forEach((m) => messages.push({ role: m.role, content: m.content }));
  messages.push({ role: "user", content: text });
  state.activeChatMessages.push({ role: "user", content: text });
  $("pgInput").value = "";
  renderChatMessages();
  $("pgSend").disabled = true; $("pgStatus").textContent = "Đang gọi gateway...";
  const t0 = performance.now();
  try {
    const r = await api("/api/playground", { method: "POST", body: JSON.stringify({ model, messages, temperature: Number($("pgTemp").value), max_tokens: Number($("pgMax").value) }) });
    const reply = r.choices?.[0]?.message?.content || "(không có nội dung)";
    const cost = r.usage?.cost_vnd ?? 0;
    state.activeChatMessages.push({ role: "assistant", content: reply, cost_vnd: cost });
    renderChatMessages();
    const ms = Math.round(performance.now() - t0);
    $("pgStatus").textContent = `Phản hồi ${ms}ms · TTFT ~${ms}ms · ${fmtNum(r.usage?.prompt_tokens || 0)} in / ${fmtNum(r.usage?.completion_tokens || 0)} out · −${fmtVnd(cost)}`;
    syncBalance({ ...state.user, balance_vnd: Math.max(0, (state.user.balance_vnd || 0) - cost) });
    await saveChat(model, text, reply);
    loadOverview().catch(() => {});
  } catch (e) {
    toast(e.message || "Gửi thất bại");
    $("pgStatus").textContent = "Lỗi: " + (e.message || "");
  } finally { $("pgSend").disabled = false; }
}
async function saveChat(model, question, answer) {
  try {
    if (!state.activeChatId) {
      const c = await api("/api/chats", { method: "POST", body: JSON.stringify({ title: question.slice(0, 50) }) });
      state.activeChatId = c.id;
    }
    await api(`/api/chats/${state.activeChatId}`, { method: "PUT", body: JSON.stringify({ messages: state.activeChatMessages, title: question.slice(0, 50) }) });
    const d = await api("/api/chats"); state.chats = d.chats; renderChatList();
  } catch {}
}


// ============================================================
// EXTRA VIEWS: models catalog / profile / settings
// ============================================================
// ---------- Models catalog ----------
let mdlFilter = "all", mdlSort = "default", mdlSearch = "";
function modelCategory(m) {
  const id = String(m.id).toLowerCase();
  const tag = String(m.tag || "").toLowerCase();
  if (id.includes("glm")) return "claude"; // nhóm GLM
  if (tag === "jaibreak" || id.includes("-jb")) return "chat"; // JB
  if (id.includes("1214")) return "flash";
  return "coding";
}
function renderModelsCatalog() {
  const body = $("modelsCatalogBody"); if (!body) return;
  let list = state.models.filter((m) => {
    const matchCat = mdlFilter === "all" || modelCategory(m) === mdlFilter;
    const matchSearch = m.id.toLowerCase().includes(mdlSearch.toLowerCase());
    return matchCat && matchSearch;
  });
  if (mdlSort === "price_asc") list = [...list].sort((a, b) => a.input_per_1m - b.input_per_1m);
  else if (mdlSort === "price_desc") list = [...list].sort((a, b) => b.input_per_1m - a.input_per_1m);
  if (!list.length) { body.innerHTML = `<tr><td colspan="8" class="empty-cell">Không có model khớp bộ lọc.</td></tr>`; return; }
  body.innerHTML = list.map((m) => `<tr>
    <td class="mono" style="font-size:12px">${esc(m.id)}</td>
    <td><span class="status-badge">${esc(m.variant)}</span></td>
    <td class="mono">${esc(m.context_window)}</td>
    <td class="mono">${m.input_per_1m}đ</td><td class="mono">${m.output_per_1m}đ</td><td class="mono">${m.cache_per_1m}đ</td>
    <td class="mono muted">${m.coding_avg_per_1m ?? "—"}đ/1M·coding</td>
    <td><button class="btn btn-outline btn-xs" data-copy-mid="${esc(m.id)}">Copy ID</button></td>
  </tr>`).join("");
  body.querySelectorAll("[data-copy-mid]").forEach((b) => b.addEventListener("click", () => { navigator.clipboard.writeText(b.dataset.copyMid).catch(() => {}); toast(`Đã sao chép ${b.dataset.copyMid}`); }));
  // Fill calculator selector
  const cs = $("calcModel"); if (cs && !cs.options.length) cs.innerHTML = state.models.map((m) => `<option value="${esc(m.id)}">${esc(m.id)}</option>`).join("");
  updateCalc();
}
function updateCalc() {
  const cs = $("calcModel"); if (!cs || !state.models.length) return;
  const m = state.models.find((x) => x.id === cs.value) || state.models[0];
  const inTok = Number($("calcIn").value || 0), outTok = Number($("calcOut").value || 0);
  const vnd = (inTok / 1e6) * Number(m.input_per_1m || 45) + (outTok / 1e6) * Number(m.output_per_1m || 45);
  $("calcResult").textContent = `${(inTok + outTok).toLocaleString("vi-VN")} token ≈ ${vnd.toLocaleString("vi-VN",{maximumFractionDigits:4})}đ · ${m.input_per_1m}đ/1M (${m.id})`;
}
async function loadModelsView() {
  if (!state.models.length) await loadModels();
  renderModelsCatalog();
}
$("mdlFilter").addEventListener("change", (e) => { mdlFilter = e.target.value; renderModelsCatalog(); });
$("mdlSort").addEventListener("change", (e) => { mdlSort = e.target.value; renderModelsCatalog(); });
$("mdlSearch").addEventListener("input", (e) => { mdlSearch = e.target.value; renderModelsCatalog(); });
$("calcModel").addEventListener("change", updateCalc);
$("calcIn").addEventListener("input", updateCalc);
$("calcOut").addEventListener("input", updateCalc);

// ---------- Profile ----------
async function loadProfile() {
  try {
    const d = await api("/api/me/profile");
    $("profNameInput").value = d.user.name || "";
    $("profEmail").value = d.user.email;
    $("profBalance").textContent = fmtVnd(d.user.balance_vnd);
    $("profTopup").textContent = fmtVnd(d.stats.total_topup_vnd) + ` · ${d.stats.total_topup_count} giao dịch`;
    $("profReqs").textContent = fmtNum(d.stats.total_requests);
    $("profKeys").textContent = d.stats.active_keys;
    $("profCreated").textContent = fmtTime(d.user.created_at);
    const s = await api("/api/me/sessions");
    const body = $("sessionsBody");
    if (!s.sessions.length) body.innerHTML = `<tr><td colspan="4" class="empty-cell">Không có phiên đăng nhập khác.</td></tr>`;
    else body.innerHTML = s.sessions.map((x) => `<tr><td class="mono" style="font-size:11.5px">${esc((x.user_agent || "—").slice(0, 60))}</td><td class="mono">${esc(x.ip || "—")}</td><td class="mono">${fmtTime(x.created_at)}</td><td><button class="btn btn-danger-outline btn-xs" data-revoke-sess="${x.id}">Thu hồi</button></td></tr>`).join("");
    body.querySelectorAll("[data-revoke-sess]").forEach((b) => b.addEventListener("click", async () => {
      try { await api(`/api/me/sessions/${b.dataset.revokeSess}`, { method: "DELETE" }); toast("Đã thu hồi phiên"); loadProfile(); } catch (e) { toast(e.message); }
    }));
  } catch (e) { toast(e.message); }
}
$("saveProfileBtn").addEventListener("click", async () => {
  try { await api("/api/me", { method: "PATCH", body: JSON.stringify({ name: $("profNameInput").value.trim() }) }); toast("Đã lưu hồ sơ"); loadProfile(); } catch (e) { toast(e.message); }
});
$("savePwBtn").addEventListener("click", async () => {
  const np = $("profEmail2").value, np2 = $("profEmail3").value, cur = $("profCurPw").value;
  if (np !== np2) return toast("Mật khẩu nhập lại không khớp");
  try { await api("/api/me/password", { method: "POST", body: JSON.stringify({ current_password: cur, new_password: np }) }); toast("Đã đổi mật khẩu"); $("profEmail2").value = $("profEmail3").value = $("profCurPw").value = ""; } catch (e) { toast(e.message); }
});

// ---------- Settings ----------
async function loadSettings() {
  if (!state.models.length) await loadModels();
  $("setName").value = state.user?.name || "";
  $("setDefaultModel").innerHTML = state.models.map((m) => `<option value="${esc(m.id)}">${esc(m.id)}</option>`).join("");
  if (state.user?.default_model) $("setDefaultModel").value = state.user.default_model;
  $("setTheme").value = localStorage.getItem("nw_theme") || "dark";
  $("setMarkup").textContent = state.markup ? `42đ / 1M token · 1.000đ = 23,8M token (Qwen4: 650đ / 1M token)` : "1.000đ ≈ 23,8M token";
}
$("saveSettingsBtn").addEventListener("click", async () => {
  try {
    await api("/api/me", { method: "PATCH", body: JSON.stringify({ name: $("setName").value.trim(), default_model: $("setDefaultModel").value }) });
    const theme = $("setTheme").value; localStorage.setItem("nw_theme", theme);
    document.documentElement.dataset.theme = theme;
    if (theme === "light") document.body.style.filter = "invert(.92) hue-rotate(180deg)";
    else document.body.style.filter = "";
    toast("Đã lưu cài đặt");
  } catch (e) { toast(e.message); }
});





