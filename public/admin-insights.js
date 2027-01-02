// ============================================================
// admin-insights.js — Admin: Xếp hạng · Trạng thái · Catalog
// ============================================================
(function () {
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  const fnum = (n) => { n = Number(n || 0); if (n >= 1e9) return (n / 1e9).toFixed(2) + "B"; if (n >= 1e6) return (n / 1e6).toFixed(1) + "M"; if (n >= 1e3) return (n / 1e3).toFixed(1) + "K"; return String(Math.round(n)); };
  const ms = (n) => { n = Number(n || 0); if (!n) return "—"; if (n >= 1000) return (n / 1000).toFixed(1) + "s"; return Math.round(n) + "ms"; };
  const vnd = (n) => Math.round(Number(n || 0)).toLocaleString("vi-VN") + "đ";
  const pct = (n) => Number(n || 0).toFixed(1) + "%";
  async function getJson(path) {
    const r = await fetch(path, { credentials: "same-origin" });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(d.error || ("HTTP " + r.status));
    return d;
  }
  const alb = { period: "24h", loading: false };
  async function loadLeaderboard() {
    if (alb.loading) return; alb.loading = true;
    const body = $("albBody"); if (body) body.innerHTML = '<tr><td colspan="6" class="empty-cell">Đang tải…</td></tr>';
    try {
      const d = await getJson("/api/upstream/leaderboard?period=" + encodeURIComponent(alb.period) + "&sort=requests");
      const items = d.items || []; const s = d.summary || {};
      if ($("albTotalReq")) $("albTotalReq").textContent = fnum(s.okRequests ?? s.totalRequests ?? 0);
      if ($("albReq1h")) $("albReq1h").textContent = fnum(s.requests1h ?? 0) + " req / 1h";
      if ($("albTotalTok")) $("albTotalTok").textContent = fnum(s.totalTokens ?? 0);
      if ($("albTokSplit")) $("albTokSplit").textContent = "In " + fnum(s.inputTokens ?? 0) + " · Out " + fnum(s.outputTokens ?? 0);
      if ($("albCache")) $("albCache").textContent = pct(s.avgCacheHitPct ?? 0);
      if ($("albTtft")) $("albTtft").textContent = ms(s.avgTtftP50Ms ?? 0);
      if ($("albSla")) $("albSla").textContent = "SLA " + (s.systemSuccessRatePct != null ? Number(s.systemSuccessRatePct).toFixed(2) + "%" : "—");
      if ($("albNote")) $("albNote").textContent = "Nguồn dữ liệu · " + (d.generatedAt || "");
      if (!items.length) { body.innerHTML = '<tr><td colspan="6" class="empty-cell">Không có dữ liệu.</td></tr>'; return; }
      body.innerHTML = items.map((it, i) => {
        const share = Math.max(0, Math.min(100, Number(it.requestsSharePct || 0)));
        const okp = it.status === "online" || it.status === "operational";
        return '<tr>'
          + '<td class="ins-rank">' + (i + 1) + '</td>'
          + '<td><div class="ins-model"><span class="ins-model-name">' + esc(it.name || it.slug) + '</span><span class="ins-model-id">' + esc(it.slug || "") + '</span></div></td>'
          + '<td><div class="ins-share"><div class="ins-bar"><i style="width:' + share + '%"></i></div><span class="ins-pct">' + pct(it.requestsSharePct) + '</span></div><div class="ins-pct" style="margin-left:0">' + fnum(it.totalRequests) + ' req</div></td>'
          + '<td class="mono" style="font-size:12px">' + fnum(it.inputTokens) + ' / ' + fnum(it.outputTokens) + '<div class="ins-pct" style="margin-left:0">cache ' + pct(it.cacheHitPct) + '</div></td>'
          + '<td class="mono" style="font-size:12px">' + ms(it.ttftP50Ms) + ' / ' + ms(it.ttftP90Ms) + '<div class="ins-pct" style="margin-left:0"><span class="ins-pill ' + (okp ? 'ok' : 'bad') + '">' + esc(it.status || '') + '</span> ' + pct(it.systemSuccessRatePct) + '</div></td>'
          + '<td class="mono" style="font-size:12px">' + vnd(it.inputVndPer1M) + ' / ' + vnd(it.outputVndPer1M) + '</td>'
          + '</tr>';
      }).join("");
    } catch (e) { if (body) body.innerHTML = '<tr><td colspan="6" class="empty-cell">' + esc(e.message) + '</td></tr>'; }
    finally { alb.loading = false; }
  }
  const ast = { loading: false, timer: null };
  async function loadStatus() {
    if (ast.loading) return; ast.loading = true;
    const body = $("astBody"); if (body) body.innerHTML = '<tr><td colspan="7" class="empty-cell">Đang tải…</td></tr>';
    try {
      const d = await getJson("/api/upstream/status");
      const s = d.summary || {}; const items = d.data || [];
      if ($("astSuccess")) $("astSuccess").textContent = s.success_rate_pct != null ? Number(s.success_rate_pct).toFixed(2) + "%" : "—";
      if ($("astSuccessSub")) $("astSuccessSub").textContent = "5xx: " + fnum(s.system_errors_5xx ?? 0) + " · 4xx: " + fnum(s.client_errors_4xx ?? 0);
      if ($("astRequests")) $("astRequests").textContent = fnum(s.total_requests ?? 0);
      if ($("astRequestsSub")) $("astRequestsSub").textContent = "ok " + fnum(s.ok_requests ?? 0);
      if ($("astTtft")) $("astTtft").textContent = ms(s.p50_ttft_ms ?? 0);
      if ($("astTtftSub")) $("astTtftSub").textContent = "TB " + ms(s.avg_ttft_ms ?? 0);
      if ($("astOnline")) $("astOnline").textContent = fnum(s.models_operational ?? 0) + " / " + fnum(s.models_total ?? 0);
      if ($("astOnlineSub")) $("astOnlineSub").textContent = "degraded " + fnum(s.models_degraded ?? 0) + " · outage " + fnum(s.models_outage ?? 0);
      if (!items.length) { body.innerHTML = '<tr><td colspan="7" class="empty-cell">Không có dữ liệu.</td></tr>'; return; }
      body.innerHTML = items.map((it) => {
        const cls = it.status === "operational" ? "ok" : (it.status === "degraded" ? "warn" : "bad");
        return '<tr>'
          + '<td><div class="ins-model"><span class="ins-model-name">' + esc(it.name || it.id) + '</span><span class="ins-model-id">' + esc(it.id) + '</span></div></td>'
          + '<td><span class="ins-dot ' + cls + '"></span><span class="ins-pill ' + cls + '">' + esc(it.status || '') + '</span></td>'
          + '<td class="mono">' + (it.success_rate_pct != null ? Number(it.success_rate_pct).toFixed(2) + "%" : "—") + '</td>'
          + '<td class="mono">' + fnum(it.ok_requests ?? 0) + '</td>'
          + '<td class="mono">' + ms(it.p50_ttft_ms) + ' / ' + ms(it.p95_ttft_ms) + '</td>'
          + '<td class="mono">' + ms(it.avg_latency_ms) + '</td>'
          + '<td class="mono">' + pct(it.cache_hit_pct) + '</td>'
          + '</tr>';
      }).join("");
    } catch (e) { if (body) body.innerHTML = '<tr><td colspan="7" class="empty-cell">' + esc(e.message) + '</td></tr>'; }
    finally { ast.loading = false; }
  }
  // Logo model cho catalog admin (fallback khi upstream không có iconUrl)
  const MODEL_LOGOS = { 'z-ai/glm-5.3-flash': '/logo-glm.svg', 'z-ai/glm-5.3-flash-jb': '/logo-glm.svg', 'qwen/qwen4-uncensored': '/logo-qwen.svg' };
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
  document.addEventListener('error', function (e) {
    const el = e.target;
    if (!el || el.tagName !== 'IMG' || !el.hasAttribute('data-fallback')) return;
    const span = document.createElement('span'); span.textContent = el.getAttribute('data-fallback') || '?'; el.replaceWith(span);
  }, true);

  const acat = { models: [], q: "", provider: "", loaded: false };
  function renderCat() {
    const grid = $("acatGrid"); if (!grid) return;
    const q = acat.q.trim().toLowerCase();
    const list = acat.models.filter((m) => {
      if (acat.provider && m.provider_slug !== acat.provider) return false;
      if (q && !((m.name || "") + " " + m.id + " " + (m.provider || "")).toLowerCase().includes(q)) return false;
      return true;
    });
    if ($("acatNote")) $("acatNote").textContent = "Hiển thị " + list.length + " / " + acat.models.length + " model · giá gốc upstream (web bán 42đ/1M token – Qwen4 650đ/1M)";
    const sel = $("acatProvider");
    if (sel && sel.options.length <= 1) {
      [...new Set(acat.models.map((m) => m.provider).filter(Boolean))].sort().forEach((p) => { const src = acat.models.find((m) => m.provider === p) || {}; const o = document.createElement("option"); o.value = src.provider_slug || p; o.textContent = p; sel.appendChild(o); });
    }
    if (!list.length) { grid.innerHTML = '<div class="ins-empty">Không có model khớp bộ lọc.</div>'; return; }
    grid.innerHTML = list.map((m) => {
      const chips = [];
      if (m.is_free) chips.push('<span class="ins-chip">Miễn phí</span>');
      if (m.vision) chips.push('<span class="ins-chip">Vision</span>');
      if (m.reasoning) chips.push('<span class="ins-chip">Reasoning</span>');
      if (m.tools) chips.push('<span class="ins-chip">Tools</span>');
      if (m.jailbreak) chips.push('<span class="ins-chip hot">JB</span>');
      return '<div class="ins-card"><div class="ins-card-top"><span class="ins-card-icon">' + logoHtml(m) + '</span><div style="min-width:0"><div class="ins-card-name">' + esc(m.name || m.id) + '</div><div class="ins-card-id">' + esc(m.id) + '</div></div></div>'
        + '<div class="ins-chips">' + chips.join("") + '</div>'
        + '<div class="ins-card-prices"><div class="ins-price"><div class="k">In gốc</div><div class="v">' + (m.is_free ? "0đ" : vnd(m.input_per_1m)) + '</div></div><div class="ins-price"><div class="k">Out gốc</div><div class="v">' + (m.is_free ? "0đ" : vnd(m.output_per_1m)) + '</div></div></div>'
        + '<div class="ins-card-foot"><span class="ins-pct">' + esc(m.provider || "") + ' · ctx ' + esc(m.context_label || "") + '</span></div></div>';
    }).join("");
  }
  async function loadCatalog() {
    try { const d = await getJson("/api/upstream/models"); acat.models = d.models || []; acat.loaded = true; renderCat(); }
    catch (e) { const g = $("acatGrid"); if (g) g.innerHTML = '<div class="ins-empty">' + esc(e.message) + '</div>'; }
  }
  function bind() {
    const per = $("albPeriod"); if (per) per.addEventListener("click", (e) => { const b = e.target.closest("button[data-period]"); if (!b) return; alb.period = b.dataset.period; [...per.children].forEach((x) => x.classList.toggle("active", x === b)); loadLeaderboard(); });
    const rf = $("albRefresh"); if (rf) rf.addEventListener("click", loadLeaderboard);
    const rf2 = $("astRefresh"); if (rf2) rf2.addEventListener("click", loadStatus);
    const s = $("acatSearch"); if (s) s.addEventListener("input", () => { acat.q = s.value; renderCat(); });
    const p = $("acatProvider"); if (p) p.addEventListener("change", () => { acat.provider = p.value; renderCat(); });
  }
  function enter(view) {
    if (view === "leaderboard") loadLeaderboard();
    if (view === "status") { loadStatus(); if (!ast.timer) ast.timer = setInterval(() => { const v = $("adm-status"); if (v && v.classList.contains("active")) loadStatus(); }, 20000); }
    if (view === "catalog") { if (acat.loaded) renderCat(); else loadCatalog(); }
  }
  bind();
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", () => { bind(); });
  window.AdminInsights = { enter };
})();
