// ============================================================
// insights.js — Xếp hạng · Trạng thái · Catalog Model (dữ liệu realtime)
// ============================================================
(function () {
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  const num = (n) => Number(n || 0).toLocaleString("vi-VN");
  const fnum = (n) => { n = Number(n || 0); if (n >= 1e9) return (n / 1e9).toFixed(2) + "B"; if (n >= 1e6) return (n / 1e6).toFixed(1) + "M"; if (n >= 1e3) return (n / 1e3).toFixed(1) + "K"; return String(Math.round(n)); };
  const ms = (n) => { n = Number(n || 0); if (!n) return "—"; if (n >= 1000) return (n / 1000).toFixed(1) + "s"; return Math.round(n) + "ms"; };
  const vnd = (n) => Math.round(Number(n || 0)).toLocaleString("vi-VN") + "đ";
  const pct = (n) => Number(n || 0).toFixed(1) + "%";
  function ago(iso) {
    if (!iso) return "—";
    const d = new Date(iso); const s = Math.max(0, Math.round((Date.now() - d.getTime()) / 1000));
    if (s < 60) return s + " giây trước"; if (s < 3600) return Math.floor(s / 60) + " phút trước"; if (s < 86400) return Math.floor(s / 3600) + " giờ trước"; return Math.floor(s / 86400) + " ngày trước";
  }
  function toast(msg) {
    const el = document.createElement("div"); el.className = "toast"; el.textContent = msg;
    const stack = $("toastStack"); if (stack) { stack.appendChild(el); setTimeout(() => el.remove(), 2600); }
  }
  async function getJson(path) {
    const r = await fetch(path, { credentials: "same-origin" });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(d.error || ("HTTP " + r.status));
    return d;
  }

  // ---------------- LEADERBOARD ----------------
  const lb = { period: "24h", sort: "requests", loading: false };
  async function loadLeaderboard() {
    if (lb.loading) return; lb.loading = true;
    const body = $("lbBody"); if (body) body.innerHTML = '<tr><td colspan="6" class="empty-cell">Đang tải bảng xếp hạng…</td></tr>';
    try {
      const d = await getJson("/api/upstream/leaderboard?period=" + encodeURIComponent(lb.period) + "&sort=" + encodeURIComponent(lb.sort));
      const items = d.items || [];
      const s = d.summary || {};
      const top = items[0] || {};
      if ($("lbTopName")) $("lbTopName").textContent = top.name || "—";
      if ($("lbTopShare")) $("lbTopShare").textContent = top.id ? ("Chiếm " + pct(top.requestsSharePct) + " lưu lượng") : "Chưa có dữ liệu";
      if ($("lbTotalReq")) $("lbTotalReq").textContent = fnum(s.okRequests ?? s.totalRequests ?? 0);
      if ($("lbReq1h")) $("lbReq1h").textContent = fnum(s.requests1h ?? 0) + " req trong 1 giờ qua";
      if ($("lbTotalTok")) $("lbTotalTok").textContent = fnum(s.totalTokens ?? 0);
      if ($("lbTokSplit")) $("lbTokSplit").textContent = "In " + fnum(s.inputTokens ?? 0) + " · Out " + fnum(s.outputTokens ?? 0);
      if ($("lbTtft")) $("lbTtft").textContent = ms(s.avgTtftP50Ms ?? s.ttftP50Ms ?? 0);
      if ($("lbSla")) $("lbSla").textContent = "SLA hệ thống " + (s.systemSuccessRatePct != null ? Number(s.systemSuccessRatePct).toFixed(2) + "%" : "—");
      if ($("lbNote")) $("lbNote").textContent = "Dữ liệu realtime · cập nhật " + (d.generatedAt ? ago(d.generatedAt) : "—") + " · làm mới mỗi 60 giây.";
      if (!items.length) { body.innerHTML = '<tr><td colspan="6" class="empty-cell">Không có dữ liệu xếp hạng.</td></tr>'; return; }
      body.innerHTML = items.map((it, i) => {
        const share = Math.max(0, Math.min(100, Number(it.requestsSharePct || 0)));
        const okp = it.status === "online" || it.status === "operational";
        const prov = it.provider || it.providerId || "";
        const hcls = okp ? 'ok' : (it.status === 'degraded' ? 'warn' : 'bad');
        return '<tr>'
          + '<td class="ins-rank">' + (i + 1) + '</td>'
          + '<td><div class="ins-model"><span class="ins-model-name">' + esc(it.name || it.slug) + '</span><span class="ins-model-id">' + esc(it.slug || "") + '</span><span class="ins-model-id">' + esc(prov) + (it.isJailbreak ? ' · <span class="ins-chip hot">JB</span>' : '') + '</span></div></td>'
          + '<td><div class="ins-share"><div class="ins-bar"><i style="width:' + share + '%"></i></div><span class="ins-pct">' + pct(it.requestsSharePct) + '</span></div><div class="ins-pct" style="margin-left:0">' + fnum(it.totalRequests) + ' req · 1h: ' + fnum(it.requests1h) + '</div></td>'
          + '<td><div class="mono" style="font-size:12px">' + fnum(it.inputTokens) + ' / ' + fnum(it.outputTokens) + '</div><div class="ins-pct" style="margin-left:0">cache ' + fnum(it.cacheReadTokens) + ' · hit ' + pct(it.cacheHitPct) + '</div></td>'
          + '<td><div class="mono" style="font-size:12px">TTFT ' + ms(it.ttftP50Ms) + ' / ' + ms(it.ttftP90Ms) + '</div><div class="ins-pct" style="margin-left:0">' + fnum(it.estTokensPerSec) + ' tok/s · <span class="ins-pill ' + hcls + '">' + esc(it.status || '') + '</span> · ' + pct(it.systemSuccessRatePct) + '</div></td>'
          + '<td><div class="mono" style="font-size:12px">' + vnd(it.inputVndPer1M) + ' / ' + vnd(it.outputVndPer1M) + '</div><div class="ins-pct" style="margin-left:0">cache ' + vnd(it.cacheReadVndPer1M) + '</div></td>'
          + '</tr>';
      }).join("");
    } catch (e) {
      if (body) body.innerHTML = '<tr><td colspan="6" class="empty-cell">' + esc(e.message) + '</td></tr>';
    } finally { lb.loading = false; }
  }
  function bindLeaderboard() {
    const per = $("lbPeriod"), sort = $("lbSort");
    if (per) per.addEventListener("click", (e) => { const b = e.target.closest("button[data-period]"); if (!b) return; lb.period = b.dataset.period; [...per.children].forEach((x) => x.classList.toggle("active", x === b)); loadLeaderboard(); });
    if (sort) sort.addEventListener("click", (e) => { const b = e.target.closest("button[data-sort]"); if (!b) return; lb.sort = b.dataset.sort; [...sort.children].forEach((x) => x.classList.toggle("active", x === b)); loadLeaderboard(); });
    const rf = $("lbRefresh"); if (rf) rf.addEventListener("click", loadLeaderboard);
  }

  // ---------------- STATUS ----------------
  const st = { loading: false, timer: null };
  async function loadStatus() {
    if (st.loading) return; st.loading = true;
    const body = $("stBody"); if (body) body.innerHTML = '<tr><td colspan="8" class="empty-cell">Đang tải trạng thái…</td></tr>';
    try {
      const d = await getJson("/api/upstream/status");
      const s = d.summary || {}; const items = d.data || [];
      const overall = $("stOverall");
      if (overall) { const ok = (d.overall_status || "") === "operational"; overall.textContent = ok ? "Tất cả model đang hoạt động bình thường" : "Một số model đang gặp sự cố"; overall.className = "ins-pill " + (ok ? "ok" : "warn"); overall.style.display = "inline-block"; }
      if ($("stSuccess")) $("stSuccess").textContent = s.success_rate_pct != null ? Number(s.success_rate_pct).toFixed(2) + "%" : "—";
      if ($("stSuccessSub")) $("stSuccessSub").textContent = "5xx: " + fnum(s.system_errors_5xx ?? 0) + " · 4xx: " + fnum(s.client_errors_4xx ?? 0);
      if ($("stRequests")) $("stRequests").textContent = fnum(s.total_requests ?? 0);
      if ($("stRequestsSub")) $("stRequestsSub").textContent = "ok " + fnum(s.ok_requests ?? 0);
      if ($("stTtft")) $("stTtft").textContent = ms(s.p50_ttft_ms ?? 0);
      if ($("stTtftSub")) $("stTtftSub").textContent = "TB " + ms(s.avg_ttft_ms ?? 0);
      if ($("stOnline")) $("stOnline").textContent = fnum(s.models_operational ?? 0) + " / " + fnum(s.models_total ?? 0);
      if ($("stOnlineSub")) $("stOnlineSub").textContent = "degraded " + fnum(s.models_degraded ?? 0) + " · outage " + fnum(s.models_outage ?? 0);
      if ($("stNote")) $("stNote").textContent = "Cập nhật " + (d.generated_at ? ago(d.generated_at) : "—") + " · cửa sổ " + (d.window_minutes || 15) + " phút · tự động làm mới mỗi 20 giây.";
      if (!items.length) { body.innerHTML = '<tr><td colspan="8" class="empty-cell">Không có dữ liệu trạng thái.</td></tr>'; return; }
      body.innerHTML = items.map((it) => {
        const cls = it.status === "operational" ? "ok" : (it.status === "degraded" ? "warn" : "bad");
        const tl = Array.isArray(it.timeline) ? it.timeline : [];
        const spark = tl.map((t) => {
          const bad = (t.err_5xx || 0) > 0 || (t.status && t.status !== "operational");
          const h = t.total ? Math.max(2, Math.min(24, Math.round((t.ok / Math.max(1, t.total)) * 24))) : 2;
          const title = (t.label || t.ts || "") + " · " + (t.ok ?? 0) + "/" + (t.total ?? 0) + " ok · TTFT " + ms(t.avg_ttft_ms);
          return '<i class="' + (bad ? 'err' : '') + '" style="height:' + h + 'px" title="' + esc(title) + '"></i>';
        }).join("");
        return '<tr>'
          + '<td><div class="ins-model"><span class="ins-model-name">' + esc(it.name || it.id) + '</span><span class="ins-model-id">' + esc(it.id) + '</span></div></td>'
          + '<td><span class="ins-dot ' + cls + '"></span><span class="ins-pill ' + cls + '">' + esc(it.status || '') + '</span></td>'
          + '<td class="mono">' + (it.success_rate_pct != null ? Number(it.success_rate_pct).toFixed(2) + "%" : "—") + '</td>'
          + '<td class="mono">' + fnum(it.ok_requests ?? 0) + '</td>'
          + '<td class="mono">' + ms(it.p50_ttft_ms) + ' / ' + ms(it.p95_ttft_ms) + '</td>'
          + '<td class="mono">' + ms(it.avg_latency_ms) + '</td>'
          + '<td class="mono">' + pct(it.cache_hit_pct) + '</td>'
          + '<td><div class="ins-spark">' + spark + '</div></td>'
          + '</tr>';
      }).join("");
    } catch (e) {
      if (body) body.innerHTML = '<tr><td colspan="8" class="empty-cell">' + esc(e.message) + '</td></tr>';
    } finally { st.loading = false; }
  }
  function bindStatus() { const rf = $("stRefresh"); if (rf) rf.addEventListener("click", loadStatus); }

  // ---------------- CATALOG ----------------
  const cat = { models: [], flag: "", provider: "", q: "", loaded: false };
    // Logo model dự phòng khi upstream không trả iconUrl (GLM, Qwen, ...)
  const MODEL_LOGOS = {
    'z-ai/glm-5.3-flash': '/logo-glm.svg',
    'z-ai/glm-5.3-flash-jb': '/logo-glm.svg',
    'qwen/qwen4-uncensored': '/logo-qwen.svg',
  };
  function modelLogo(m) {
    const id = String(m && m.id || '').toLowerCase();
    if (m && m.icon_url) return m.icon_url;
    if (MODEL_LOGOS[id]) return MODEL_LOGOS[id];
    if (id.includes('qwen')) return '/logo-qwen.svg';
    if (id.includes('glm') || id.includes('z-ai')) return '/logo-glm.svg';
    if (id.includes('deepseek')) return '/logo-deepseek.svg';
    return null;
  }
  function logoHtml(m) {
    const icon = modelLogo(m);
    const fallback = esc(String((m && m.name) || '?').trim().slice(0, 2).toUpperCase());
    if (icon) return '<img src="' + esc(icon) + '" alt="' + esc((m && (m.provider || m.name)) || '') + '" loading="lazy" data-fallback="' + fallback + '" />';
    return fallback;
  }
  // CSP không cho inline handler: bắt lỗi ảnh ở capture phase rồi thay bằng chữ viết tắt
  document.addEventListener('error', function (e) {
    const el = e.target;
    if (!el || el.tagName !== 'IMG' || !el.hasAttribute('data-fallback')) return;
    const span = document.createElement('span');
    span.textContent = el.getAttribute('data-fallback') || '?';
    el.replaceWith(span);
  }, true);
function renderCatalog() {
    const grid = $("catGrid"); if (!grid) return;
    const q = cat.q.trim().toLowerCase();
    const list = cat.models.filter((m) => {
      if (cat.provider && m.provider_slug !== cat.provider) return false;
      if (cat.flag === "is_free" && !m.is_free) return false;
      if (cat.flag === "vision" && !m.vision) return false;
      if (cat.flag === "reasoning" && !m.reasoning) return false;
      if (cat.flag === "tools" && !m.tools) return false;
      if (cat.flag === "jailbreak" && !m.jailbreak) return false;
      if (cat.flag === "ctx1m" && Number(m.context_tokens || 0) < 1000000) return false;
      if (q && !((m.name || "") + " " + (m.id || "") + " " + (m.provider || "")).toLowerCase().includes(q)) return false;
      return true;
    });
    const ctxMax = cat.models.reduce((mx, m) => Math.max(mx, Number(m.context_tokens || 0)), 0);
    const minIn = cat.models.filter((m) => !m.is_free && m.input_per_1m > 0).reduce((mn, m) => Math.min(mn, m.input_per_1m), Infinity);
    const provs = [...new Set(cat.models.map((m) => m.provider).filter(Boolean))];
    if ($("catCount")) $("catCount").textContent = list.length + " / " + cat.models.length;
    if ($("catCountSub")) $("catCountSub").textContent = cat.models.filter((m) => m.is_free).length + " model miễn phí";
    if ($("catProviders")) $("catProviders").textContent = provs.length;
    if ($("catCtxMax")) $("catCtxMax").textContent = ctxMax ? fnum(ctxMax) : "—";
    if ($("catMinPrice")) $("catMinPrice").textContent = isFinite(minIn) ? vnd(minIn) : "—";
    if ($("catNote")) $("catNote").textContent = "Hiển thị " + list.length + " model" + (cat.flag || cat.provider || q ? " (đã lọc)" : "") + ".";
    const sel = $("catProvider");
    if (sel && sel.options.length <= 1) {
      provs.sort().forEach((p) => { const src = cat.models.find((m) => m.provider === p) || {}; const o = document.createElement("option"); o.value = src.provider_slug || p; o.textContent = p; sel.appendChild(o); });
    }
    if (!list.length) { grid.innerHTML = '<div class="ins-empty">Không tìm thấy model nào khớp bộ lọc. <button class="mini-btn" id="catReset2" style="margin-left:6px">Đặt lại bộ lọc</button></div>'; const b = $("catReset2"); if (b) b.addEventListener("click", resetCatalog); return; }
    grid.innerHTML = list.map((m) => {
      const chips = [];
      if (m.is_free) chips.push('<span class="ins-chip">Miễn phí</span>');
      if (m.vision) chips.push('<span class="ins-chip">Vision</span>');
      if (m.reasoning) chips.push('<span class="ins-chip">Reasoning</span>');
      if (m.tools) chips.push('<span class="ins-chip">Tools</span>');
      if (m.jailbreak) chips.push('<span class="ins-chip hot">JB</span>');
      if (Number(m.context_tokens || 0) >= 1000000) chips.push('<span class="ins-chip warm">1M ctx</span>');
      const icon = logoHtml(m);
      return '<div class="ins-card">'
        + '<div class="ins-card-top"><span class="ins-card-icon">' + icon + '</span><div style="min-width:0"><div class="ins-card-name">' + esc(m.name || m.id) + '</div><div class="ins-card-id">' + esc(m.id) + '</div></div></div>'
        + '<div class="ins-chips">' + chips.join("") + '</div>'
        + '<div class="ins-card-prices">'
        + '<div class="ins-price"><div class="k">Input</div><div class="v">' + (m.is_free ? "0đ" : vnd(m.input_per_1m)) + '</div></div>'
        + '<div class="ins-price"><div class="k">Output</div><div class="v">' + (m.is_free ? "0đ" : vnd(m.output_per_1m)) + '</div></div>'
        + '<div class="ins-price"><div class="k">Cache</div><div class="v">' + (m.is_free ? "0đ" : vnd(m.cache_per_1m)) + '</div></div>'
        + '</div>'
        + '<div class="ins-card-foot"><span class="ins-pct">' + esc(m.provider || "") + ' · ctx ' + esc(m.context_label || fnum(m.context_tokens)) + ' · out ' + esc(m.max_output_label || fnum(m.max_output_tokens)) + '</span>'
        + '<button class="mini-btn" data-copy="' + esc(m.id) + '">Copy ID</button></div>'
        + '</div>';
    }).join("");
  }
  async function loadCatalog(force) {
    if (cat.loaded && !force) { renderCatalog(); return; }
    try {
      const d = await getJson("/api/upstream/models");
      cat.models = d.models || [];
      cat.loaded = true;
      renderCatalog();
    } catch (e) { const g = $("catGrid"); if (g) g.innerHTML = '<div class="ins-empty">' + esc(e.message) + '</div>'; }
  }
  function resetCatalog() { cat.flag = ""; cat.provider = ""; cat.q = ""; const s = $("catSearch"); if (s) s.value = ""; const p = $("catProvider"); if (p) p.value = ""; const f = $("catFlags"); if (f) [...f.children].forEach((x, i) => x.classList.toggle("active", i === 0)); renderCatalog(); }
  function bindCatalog() {
    const s = $("catSearch"); if (s) s.addEventListener("input", () => { cat.q = s.value; renderCatalog(); });
    const p = $("catProvider"); if (p) p.addEventListener("change", () => { cat.provider = p.value; renderCatalog(); });
    const f = $("catFlags"); if (f) f.addEventListener("click", (e) => { const b = e.target.closest("button[data-flag]"); if (!b) return; cat.flag = b.dataset.flag; [...f.children].forEach((x) => x.classList.toggle("active", x === b)); renderCatalog(); });
    const r = $("catReset"); if (r) r.addEventListener("click", resetCatalog);
    const g = $("catGrid"); if (g) g.addEventListener("click", (e) => { const b = e.target.closest("button[data-copy]"); if (!b) return; const v = b.dataset.copy || ""; (navigator.clipboard ? navigator.clipboard.writeText(v) : Promise.reject()).then(() => toast("Đã copy: " + v)).catch(() => toast(v)); });
  }

  // ---------------- ROUTER ----------------
  function enter(view) {
    if (view === "leaderboard") loadLeaderboard();
    if (view === "status") { loadStatus(); if (!st.timer) st.timer = setInterval(() => { const v = $("view-status"); if (v && v.classList.contains("active")) loadStatus(); }, 20000); }
    if (view === "catalog") loadCatalog(false);
  }
  bindLeaderboard(); bindStatus(); bindCatalog();
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", () => { bindLeaderboard(); bindStatus(); bindCatalog(); });
  window.Insights = { enter };
})();
