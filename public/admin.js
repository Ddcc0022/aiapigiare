// ============================================================
// admin.js — AIApiGiare Admin panel
// ============================================================
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const fmtNum = (n) => Number(n || 0).toLocaleString("vi-VN");
function fmtTokens(n) { n = Number(n || 0); if (n >= 1e9) return (n / 1e9).toFixed(2) + "B"; if (n >= 1e6) return (n / 1e6).toFixed(2) + "M"; if (n >= 1e3) return (n / 1e3).toFixed(1) + "K"; return String(Math.round(n)); }
const fmtVnd = (n) => Math.round(Number(n || 0)).toLocaleString("vi-VN") + "đ";
function fmtTime(iso) {
  if (!iso) return "—";
  const d = new Date(String(iso).replace(" ", "T") + (String(iso).includes("Z") ? "" : "Z"));
  return isNaN(d) ? String(iso) : `${String(d.getDate()).padStart(2, "0")}/${String(d.getMonth() + 1).padStart(2, "0")} ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}
function toast(msg) {
  const el = document.createElement("div"); el.className = "toast"; el.textContent = msg;
  $("toastStack").appendChild(el); setTimeout(() => el.remove(), 2600);
}
async function api(path, opts = {}) {
  const res = await fetch(path, { ...opts, headers: { "Content-Type": "application/json", ...(opts.headers || {}) }, credentials: "same-origin" });
  if (res.status === 401) { location.href = "/login"; throw new Error("401"); }
  if (res.status === 403) { toast("Không có quyền admin"); location.href = "/dashboard"; throw new Error("403"); }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || "Lỗi máy chủ");
  return data;
}

// ---------- Navigation ----------
function switchAdm(view) {
  document.querySelectorAll(".nav-item[data-adm-view]").forEach((b) => b.classList.toggle("active", b.dataset.admView === view));
  document.querySelectorAll(".adm-view").forEach((v) => v.classList.toggle("active", v.id === `adm-${view}`));
  if (view === "stats") loadStats();
  if (view === "users") loadUsers();
  if (view === "keys") loadKeys();
  if (view === "usage") loadUsage();
  if (view === "transactions") loadTx();
  if (view === "giftcodes") loadGc();
  if (view === "models") loadModelsAdmin();
  if (view === "profit") loadProfit();
  if (view === "leaderboard" || view === "status" || view === "catalog") { if (window.AdminInsights) window.AdminInsights.enter(view); }
}
document.querySelectorAll(".nav-item[data-adm-view]").forEach((b) => b.addEventListener("click", () => switchAdm(b.dataset.admView)));
$("admLogout").addEventListener("click", async () => { await api("/api/auth/logout", { method: "POST" }).catch(() => {}); location.href = "/"; });

// ---------- Boot ----------
(async function boot() {
  const s = await fetch("/api/auth/session", { credentials: "same-origin" }).then((r) => r.json()).catch(() => ({}));
  if (s.authenticated && s.user && s.user.role === "admin" && String(s.user.email).toLowerCase() === "minhnghia3011") { enterAdmin(s.user); return; }
  if (s.authenticated && s.user && s.user.role === "admin") { showAdminLogin(); return; }
  showAdminLogin();
})();
function enterAdmin(user) {
  const gate = $("admLogin"); if (gate) gate.style.display = "none";
  const wrap = $("admWrap"); if (wrap) wrap.style.display = "";
  $("admName").textContent = user.name || user.email;
  $("admAvatar").textContent = (user.name || "A").charAt(0).toUpperCase();
  $("admBal").textContent = fmtVnd(user.balance_vnd || 0);
  loadStats();
}
function showAdminLogin() {
  const gate = $("admLogin"); if (gate) gate.style.display = "flex";
  const wrap = $("admWrap"); if (wrap) wrap.style.display = "none";
}
$("admLoginBtn")?.addEventListener("click", async () => {
  const email = ($("admEmail")?.value || "").trim();
  const password = $("admPassword")?.value || "";
  const errEl = $("admLoginErr");
  if (errEl) { errEl.style.display = "none"; errEl.textContent = ""; }
  if (!email || !password) { if (errEl) { errEl.textContent = "Nhập email và mật khẩu"; errEl.style.display = "block"; } return; }
  try {
    const r = await fetch("/api/auth/login", { method: "POST", headers: { "Content-Type": "application/json" }, credentials: "same-origin", body: JSON.stringify({ email, password }) });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(d.error || "Đăng nhập thất bại");
    if (!d.user || d.user.role !== "admin") { throw new Error("Tài khoản này không có quyền admin"); }
    enterAdmin(d.user);
  } catch (e) { if (errEl) { errEl.textContent = e.message || "Đăng nhập thất bại"; errEl.style.display = "block"; } }
});
$("admPassword")?.addEventListener("keydown", (e) => { if (e.key === "Enter") $("admLoginBtn")?.click(); });

// ---------- Stats ----------
async function loadStats() {
  try {
    const d = await api("/api/admin/stats");
    $("sUsers").textContent = fmtNum(d.users.total);
    $("sUsersSub").textContent = `Tổng số dư: ${fmtVnd(d.users.total_balance_vnd)}`;
    $("sKeys").textContent = fmtNum(d.keys.total);
    $("sKeysSub").textContent = `${d.keys.active} đang hoạt động`;
    $("sReqs").textContent = fmtNum(d.usage.requests);
    $("sReqsSub").textContent = `in ${fmtNum(d.usage.input_tokens)} · out ${fmtNum(d.usage.output_tokens)}`;
    $("sCost").textContent = fmtVnd(d.usage.cost_vnd);
    $("sCostSub").textContent = `Đã nạp: ${fmtVnd(d.topup.total_vnd)} · ${d.topup.count} giao dịch`;
    renderChart(d.series);
    renderTopUsers(d.topUsers);
  } catch (e) { toast(e.message); }
}
// ---------- PROFIT ----------
async function loadProfit() {
  try {
    const d = await api("/api/admin/profit");
    $("pfRev").textContent = fmtVnd(d.all.revenue_vnd);
    $("pfRevSub").textContent = d.all.reqs + " request · hôm nay " + fmtVnd(d.today.revenue_vnd);
    $("pfCost").textContent = fmtVnd(d.all.cost_vnd);
    $("pfCostSub").textContent = d.all.unpriced_reqs ? ("chưa có giá cho " + d.all.unpriced_reqs + " req") : "theo token thực tế";
    $("pfProfit").textContent = (d.all.profit_vnd >= 0 ? "+" : "") + fmtVnd(d.all.profit_vnd);
    $("pfProfit").style.color = d.all.profit_vnd >= 0 ? "#34d399" : "#f87171";
    $("pfProfitSub").textContent = "hôm nay: " + fmtVnd(d.today.profit_vnd) + " · tháng: " + fmtVnd(d.month.profit_vnd);
    $("pfMargin").textContent = d.all.margin_pct + "%";
    $("pfMarginSub").textContent = "tổng cộng · tháng " + d.month.margin_pct + "%";
    $("pfPricesInfo").textContent = d.upstream_prices_loaded ? ("bảng giá gốc: " + d.upstream_model_count + " model") : "không lấy được bảng giá gốc";
    renderProfitChart(d.days || []);
    const days = d.days || [];
    $("pfDaysBody").innerHTML = days.length ? days.map((x) => `<tr><td class="mono">${x.d}</td><td>${x.reqs}</td><td class="mono">${fmtVnd(x.revenue_vnd)}</td><td class="mono">${fmtVnd(x.cost_vnd)}</td><td class="mono" style="color:${x.profit_vnd >= 0 ? "#34d399" : "#f87171"}">${x.profit_vnd >= 0 ? "+" : ""}${fmtVnd(x.profit_vnd)}</td><td>${x.margin_pct}%</td></tr>`).join("") : `<tr><td colspan="6" class="empty-cell">Chưa có dữ liệu</td></tr>`;
    const models = d.byModel || [];
    $("pfModelsBody").innerHTML = models.length ? models.map((m) => `<tr><td class="mono" style="font-size:11.5px">${esc(m.model)}</td><td>${m.reqs}</td><td class="mono">${fmtVnd(m.revenue_vnd)}</td><td class="mono">${fmtVnd(m.cost_vnd)}</td><td class="mono" style="color:${m.profit_vnd >= 0 ? "#34d399" : "#f87171"}">${m.profit_vnd >= 0 ? "+" : ""}${fmtVnd(m.profit_vnd)}</td><td>${m.margin_pct}%</td></tr>`).join("") : `<tr><td colspan="6" class="empty-cell">Chưa có dữ liệu</td></tr>`;
    const us = d.byUser || [];
    $("pfUsersBody").innerHTML = us.length ? us.map((u) => `<tr><td title="${esc(u.email)}">${esc(u.email)}</td><td>${u.reqs}</td><td class="mono">${fmtVnd(u.revenue_vnd)}</td><td class="mono">${fmtVnd(u.cost_vnd)}</td><td class="mono" style="color:${u.profit_vnd >= 0 ? "#34d399" : "#f87171"}">${u.profit_vnd >= 0 ? "+" : ""}${fmtVnd(u.profit_vnd)}</td></tr>`).join("") : `<tr><td colspan="5" class="empty-cell">Chưa có dữ liệu</td></tr>`;
  } catch (e) { toast(e.message); }
}
function renderProfitChart(days) {
  const svg = $("pfChart"); const W = 700, H = 200, P = 24;
  if (!days.length) { svg.innerHTML = ""; return; }
  const max = Math.max(1, ...days.map((x) => Math.abs(x.profit_vnd)));
  const bw = (W - P * 2) / days.length;
  let bars = "";
  days.forEach((x, i) => {
    const h = Math.max(2, (Math.abs(x.profit_vnd) / max) * (H - P * 2 - 20));
    const bx = P + i * bw + 4, by = H - P - h, w = bw - 8;
    bars += `<rect x="${bx}" y="${by}" width="${w}" height="${h}" rx="4" fill="${x.profit_vnd >= 0 ? "#34d399" : "#f87171"}" opacity="0.85"><title>${x.d}: lời ${fmtVnd(x.profit_vnd)} / thu ${fmtVnd(x.revenue_vnd)} / chi ${fmtVnd(x.cost_vnd)}</title></rect>`;
    bars += `<text x="${bx + w / 2}" y="${H - 6}" text-anchor="middle" fill="#7c8798" font-size="9">${x.d.slice(5)}</text>`;
  });
  svg.innerHTML = bars;
}
function renderChart(series) {
  const svg = $("admChart"); const W = 700, H = 200, P = 24;
  const days = [];
  for (let i = 13; i >= 0; i--) {
    const key = new Date(Date.now() - i * 86400000).toISOString().slice(0, 10);
    const hit = (series || []).find((s) => s.d === key);
    days.push({ d: key, reqs: hit ? hit.reqs : 0, cost: hit ? hit.cost : 0 });
  }
  const max = Math.max(10, ...days.map((x) => x.reqs));
  const bw = (W - P * 2) / days.length;
  let bars = "";
  days.forEach((x, i) => {
    const h = Math.max(2, (x.reqs / max) * (H - P * 2 - 20));
    const bx = P + i * bw + 4, by = H - P - h, w = bw - 8;
    bars += `<rect x="${bx}" y="${by}" width="${w}" height="${h}" rx="4" fill="url(#ga)"><title>${x.d}: ${x.reqs} req · ${fmtVnd(x.cost)}</title></rect>`;
    bars += `<text x="${bx + w / 2}" y="${H - 6}" text-anchor="middle" fill="#7c8798" font-size="9">${x.d.slice(5)}</text>`;
  });
  svg.innerHTML = `<defs><linearGradient id="ga" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ff5c8a"/><stop offset="1" stop-color="#ff5c8a" stop-opacity=".3"/></linearGradient></defs>${bars}`;
}
function renderTopUsers(rows) {
  const box = $("admTopUsers");
  if (!rows || !rows.length) { box.innerHTML = `<span class="muted">Chưa có dữ liệu</span>`; return; }
  const max = Math.max(1, ...rows.map((r) => r.spent));
  box.innerHTML = rows.map((r) => `<div class="mb-row"><span class="mb-name" title="${esc(r.email)}">${esc(r.email)}</span><span class="mb-track"><span class="mb-fill" style="width:${Math.max(3, (r.spent / max) * 100)}%"></span></span><span class="mb-val">${fmtNum(r.reqs)} req · ${fmtVnd(r.spent)}</span></div>`).join("");
}

// ---------- Users ----------
let userQuery = "";
async function loadUsers() {
  try {
    const d = await api(`/api/admin/users?q=${encodeURIComponent(userQuery)}`);
    const body = $("usersBody");
    if (!d.users.length) { body.innerHTML = `<tr><td colspan="14" class="adm-empty">Không có người dùng.</td></tr>`; return; }
    body.innerHTML = d.users.map((u) => `<tr>
      <td class="mono">${u.id}</td>
      <td class="mono" style="font-size:12px">${esc(u.email)}</td>
      <td>${esc(u.name || "—")}</td>
      <td class="mono">${fmtVnd(u.balance_vnd)}</td>
      <td class="mono">${fmtTokens(u.balance_tokens ?? Math.round((u.balance_vnd || 0) * (1000000 / 42)))}</td>
      <td class="mono">${fmtVnd(u.spent)}</td>
      <td class="mono">${fmtTokens(u.tokens_used ?? Math.round((u.spent || 0) * (1000000 / 42)))}</td>
      <td class="mono" style="font-size:11.5px">${u.last_request ? fmtTime(u.last_request) : "—"}</td>
      <td><span class="badge-role ${u.role === "admin" ? "admin" : ""}">${u.role}</span></td>
      <td><span class="badge-role ${u.status === "active" ? "badge-active" : "badge-suspended"}">${u.status === "active" ? "active" : "suspended"}</span></td>
      <td class="mono">${u.keys_count}</td>
      <td class="mono">${fmtNum(u.reqs)}</td>
      <td class="mono">${fmtTime(u.created_at)}</td>
      <td><div class="row-actions">
        <input class="input amt-input" id="amt_${u.id}" type="number" placeholder="VND" />
        <button class="btn btn-outline btn-xs" data-add-bal="${u.id}">+ Ví</button>
        <button class="btn btn-outline btn-xs" data-toggle-user="${u.id}" data-status="${u.status}">${u.status === "active" ? "Khóa" : "Mở"}</button>
        <button class="btn btn-outline btn-xs" data-toggle-role="${u.id}" data-role="${u.role}">${u.role === "admin" ? "↡ user" : "↟ admin"}</button>
        <button class="btn btn-outline btn-xs" data-edit-user="${u.id}" data-name="${esc(u.name || "")}" data-email="${esc(u.email)}">Sửa</button>
        <button class="btn btn-danger-outline btn-xs" data-del-user="${u.id}" data-email="${esc(u.email)}">Xóa</button>
      </div></td>
    </tr>`).join("");
    body.querySelectorAll("[data-add-bal]").forEach((b) => b.addEventListener("click", async () => {
      const amt = Number($(`amt_${b.dataset.addBal}`).value || 0);
      if (!amt) return toast("Nhập số tiền (có thể âm để trừ)");
      try { await api(`/api/admin/users/${b.dataset.addBal}/balance`, { method: "POST", body: JSON.stringify({ amount_vnd: amt }) }); toast("Đã cập nhật số dư"); loadUsers(); } catch (e) { toast(e.message); }
    }));
    body.querySelectorAll("[data-toggle-user]").forEach((b) => b.addEventListener("click", async () => {
      const next = b.dataset.status === "active" ? "suspended" : "active";
      try { await api(`/api/admin/users/${b.dataset.toggleUser}`, { method: "PATCH", body: JSON.stringify({ status: next }) }); toast(next === "active" ? "Đã mở khóa" : "Đã khóa user"); loadUsers(); } catch (e) { toast(e.message); }
    }));
    body.querySelectorAll("[data-toggle-role]").forEach((b) => b.addEventListener("click", async () => {
      if (!confirm("Đổi quyền người dùng này?")) return;
      const next = b.dataset.role === "admin" ? "user" : "admin";
      try { await api(`/api/admin/users/${b.dataset.toggleRole}`, { method: "PATCH", body: JSON.stringify({ role: next }) }); toast("Đã đổi quyền"); loadUsers(); } catch (e) { toast(e.message); }
    }));
    body.querySelectorAll("[data-edit-user]").forEach((b) => b.addEventListener("click", async () => {
      const id = b.dataset.editUser;
      const name = prompt("Tên hiển thị:", b.dataset.name || "");
      if (name === null) return;
      const email = prompt("Email:", b.dataset.email || "");
      if (email === null) return;
      const password = prompt("Mật khẩu mới (để trống = giữ nguyên):", "");
      if (password === null) return;
      const payload = { name, email };
      if (password.trim()) payload.password = password.trim();
      try { await api(`/api/admin/users/${id}`, { method: "PATCH", body: JSON.stringify(payload) }); toast("Đã cập nhật user"); loadUsers(); } catch (e) { toast(e.message); }
    }));
    body.querySelectorAll("[data-del-user]").forEach((b) => b.addEventListener("click", async () => {
      if (!confirm(`Xóa user ${b.dataset.email} (kèm toàn bộ key/chat/session)?`)) return;
      try { await api(`/api/admin/users/${b.dataset.delUser}`, { method: "DELETE" }); toast("Đã xóa user"); loadUsers(); } catch (e) { toast(e.message); }
    }));
  } catch (e) { toast(e.message); }
}
$("userSearch").addEventListener("input", (e) => { userQuery = e.target.value.trim(); loadUsers(); });

$("admCreateUserBtn")?.addEventListener("click", async () => {
  const email = prompt("Email hoặc tên đăng nhập (vd: minhnghia3011):", ""); if (email === null) return;
  const name = prompt("Tên hiển thị:", "") || "";
  const password = prompt("Mật khẩu (>= 6 ký tự):", ""); if (password === null) return;
  const role = prompt("Role (user/admin):", "user") || "user";
  try {
    await api("/api/admin/users", { method: "POST", body: JSON.stringify({ email: email.trim(), name: name.trim(), password, role: role.trim() === "admin" ? "admin" : "user" }) });
    toast("Đã tạo tài khoản"); loadUsers();
  } catch (e) { toast(e.message); }
});

// ---------- Keys ----------
async function loadKeys() {
  try {
    const d = await api("/api/admin/keys");
    $("keysCount").textContent = `${d.keys.length} key`;
    const body = $("admKeysBody");
    if (!d.keys.length) { body.innerHTML = `<tr><td colspan="7" class="adm-empty">Chưa có key.</td></tr>`; return; }
    body.innerHTML = d.keys.map((k) => `<tr>
      <td class="mono">${k.id}</td>
      <td class="mono" style="font-size:12px">${esc(k.email)}</td>
      <td>${esc(k.name)}</td>
      <td><code class="mono" style="font-size:12px;color:var(--amber)">${esc(k.key_value)}</code></td>
      <td><span class="status-badge status-${k.status === "active" ? "200" : "4xx"}">${k.status}</span></td>
      <td class="mono">${fmtTime(k.created_at)}</td>
      <td><button class="btn btn-danger-outline btn-xs" data-del-akey="${k.id}">Xoá</button></td>
    </tr>`).join("");
    body.querySelectorAll("[data-del-akey]").forEach((b) => b.addEventListener("click", async () => {
      if (!confirm("Xoá key này?")) return;
      try { await api(`/api/admin/keys/${b.dataset.delAkey}`, { method: "DELETE" }); toast("Đã xoá"); loadKeys(); } catch (e) { toast(e.message); }
    }));
  } catch (e) { toast(e.message); }
}

// ---------- Usage ----------
let usagePage = 1;
async function loadUsage() {
  try {
    const d = await api(`/api/admin/usage?page=${usagePage}&limit=25`);
    const body = $("admUsageBody");
    if (!d.rows.length) body.innerHTML = `<tr><td colspan="10" class="adm-empty">Không có dữ liệu.</td></tr>`;
    else body.innerHTML = d.rows.map((r) => `<tr>
      <td class="mono">${r.id}</td>
      <td class="mono">${fmtTime(r.created_at)}</td>
      <td class="mono" style="font-size:12px">${esc(r.email || "—")}</td>
      <td>${esc(r.key_name || "—")}</td>
      <td class="mono" style="font-size:12px">${esc(r.model)}</td>
      <td class="mono">${fmtNum(r.input_tokens)}</td><td class="mono">${fmtNum(r.output_tokens)}</td><td class="mono">${fmtNum(r.cache_tokens)}</td>
      <td class="mono">${fmtVnd(r.cost_vnd)}</td><td><span class="status-badge status-${r.status}">${r.status}</span></td>
    </tr>`).join("");
    const totalPages = Math.max(1, Math.ceil(d.total / d.limit));
    $("usagePageInfo").textContent = `Trang ${usagePage} / ${totalPages} · ${d.total} bản ghi`;
    $("usagePrev").disabled = usagePage <= 1; $("usageNext").disabled = usagePage >= totalPages;
  } catch (e) { toast(e.message); }
}
$("usageReload").addEventListener("click", loadUsage);
$("usagePrev").addEventListener("click", () => { if (usagePage > 1) { usagePage--; loadUsage(); } });
$("usageNext").addEventListener("click", () => { usagePage++; loadUsage(); });

// ---------- Transactions ----------
async function loadTx() {
  try {
    const d = await api("/api/admin/transactions");
    const body = $("admTxBody");
    if (!d.transactions.length) { body.innerHTML = `<tr><td colspan="6" class="adm-empty">Chưa có giao dịch.</td></tr>`; return; }
    body.innerHTML = d.transactions.map((t) => `<tr>
      <td class="mono">${t.id}</td>
      <td class="mono" style="font-size:12px">${esc(t.tx_ref)}</td>
      <td class="mono" style="font-size:12px">${esc(t.email || ("#" + t.user_id))}</td>
      <td class="mono">${fmtVnd(t.amount_vnd)}</td>
      <td>${esc(t.description || "—")}</td>
      <td class="mono">${fmtTime(t.created_at)}</td>
    </tr>`).join("");
  } catch (e) { toast(e.message); }
}
$("txReload").addEventListener("click", loadTx);

// ---------- Giftcodes ----------
async function loadGc() {
  try {
    const d = await api("/api/admin/giftcodes");
    const body = $("admGcBody");
    if (!d.giftcodes.length) { body.innerHTML = `<tr><td colspan="7" class="adm-empty">Chưa có gift code.</td></tr>`; return; }
    body.innerHTML = d.giftcodes.map((g) => `<tr>
      <td class="mono">${g.id}</td>
      <td class="mono" style="color:var(--amber)">${esc(g.code)}</td>
      <td class="mono">${fmtVnd(g.amount_vnd)}</td>
      <td class="mono">${g.used_count} / ${g.max_uses}</td>
      <td><span class="status-badge status-${g.active ? "200" : "4xx"}">${g.active ? "active" : "tắt"}</span></td>
      <td class="mono">${fmtTime(g.created_at)}</td>
      <td><div class="row-actions">
        <button class="btn btn-outline btn-xs" data-toggle-gc="${g.id}" data-active="${g.active}">${g.active ? "Tắt" : "Bật"}</button>
        <button class="btn btn-danger-outline btn-xs" data-del-gc="${g.id}">Xoá</button>
      </div></td>
    </tr>`).join("");
    body.querySelectorAll("[data-toggle-gc]").forEach((b) => b.addEventListener("click", async () => {
      try { await api(`/api/admin/giftcodes/${b.dataset.toggleGc}`, { method: "PATCH", body: JSON.stringify({ active: b.dataset.active !== "1" }) }); loadGc(); } catch (e) { toast(e.message); }
    }));
    body.querySelectorAll("[data-del-gc]").forEach((b) => b.addEventListener("click", async () => {
      if (!confirm("Xoá gift code này?")) return;
      try { await api(`/api/admin/giftcodes/${b.dataset.delGc}`, { method: "DELETE" }); loadGc(); } catch (e) { toast(e.message); }
    }));
  } catch (e) { toast(e.message); }
}
$("gcCreate").addEventListener("click", async () => {
  const code = $("gcCode").value.trim(), amount = Number($("gcAmount").value || 0), maxUses = Number($("gcMax").value || 1);
  if (!code || !amount) return toast("Nhập mã và số tiền");
  try { await api("/api/admin/giftcodes", { method: "POST", body: JSON.stringify({ code, amount_vnd: amount, max_uses: maxUses }) }); toast(`Đã tạo gift code ${code}`); $("gcCode").value = ""; $("gcAmount").value = ""; loadGc(); } catch (e) { toast(e.message); }
});


// ---------- Models (admin) ----------
async function loadModelsAdmin() {
  try {
    const d = await api("/api/admin/models");
    const body = $("admModelsBody");
    if (!d.models.length) { body.innerHTML = `<tr><td colspan="10" class="adm-empty">Chưa có model.</td></tr>`; return; }
    body.innerHTML = d.models.map((m) => `<tr>
      <td class="mono" style="font-size:11.5px">${esc(m.id)}</td>
      <td>${esc(m.name || "—")}</td>
      <td><span class="status-badge">${esc(m.variant || "—")}</span></td>
      <td class="mono">${esc(m.context_window)}</td>
      <td class="mono">${esc(m.max_out)}</td>
      <td><input class="input amt-input" type="number" step="0.000001" value="${m.input_cost_usd}" data-m="${esc(m.id)}" data-f="input_cost_usd" /></td>
      <td><input class="input amt-input" type="number" step="0.000001" value="${m.output_cost_usd}" data-m="${esc(m.id)}" data-f="output_cost_usd" /></td>
      <td><input class="input amt-input" type="number" step="0.000001" value="${m.cache_cost_usd}" data-m="${esc(m.id)}" data-f="cache_cost_usd" /></td>
      <td><input type="checkbox" ${m.active ? "checked" : ""} data-m="${esc(m.id)}" data-f="active" /></td>
      <td><button class="btn btn-outline btn-xs" data-save-model="${esc(m.id)}">Lưu</button></td>
    </tr>`).join("");
    body.querySelectorAll("[data-save-model]").forEach((btn) => btn.addEventListener("click", async () => {
      const id = btn.dataset.saveModel;
      const payload = {};
      body.querySelectorAll(`[data-m="${CSS.escape(id)}"]`).forEach((inp) => {
        const f = inp.dataset.f;
        payload[f] = f === "active" ? inp.checked : Number(inp.value);
      });
      try {
        await api(`/api/admin/models/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify(payload) });
        toast(`Đã lưu model ${id}`);
      } catch (e) { toast(e.message); }
    }));
  } catch (e) { toast(e.message); }
}
$("modelsReload").addEventListener("click", loadModelsAdmin);
$("modelsReset")?.addEventListener("click", async () => {
  if (!confirm("Đặt lại toàn bộ bảng giá về mặc định (giá v4 đồng giá + Qwen)? Các sửa tay sẽ mất.")) return;
  try { await api("/api/admin/models/reset", { method: "POST" }); toast("Đã reset bảng giá mặc định"); loadModelsAdmin(); } catch (e) { toast(e.message); }
});


