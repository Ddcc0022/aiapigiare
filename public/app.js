// ============================================================
// NEON WHALE — logic clone 100% tính năng, giao diện mới
// ============================================================
const MODELS = []; // nạp động từ /api/models

function fmtVndPrice(v) {
  const n = Number(v || 0);
  if (!isFinite(n)) return "0đ";
  // dinh dang gon: <0.01 -> 4 so; <1 -> 3 so; con lai -> toi da 2 so
  let s;
  if (n > 0 && n < 0.01) s = n.toFixed(4);
  else if (n < 1) s = n.toFixed(3);
  else s = n.toFixed(2);
  s = s.replace(/\.?0+$/, "");
  return s + "đ";
}
const HERO_CODE = {
  curl: `curl https://aiapigiare.pages.dev/v1/chat/completions \\
  -H "Authorization: Bearer $AIGIARE_API_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{
    "model": "deepseek/deepseek-v4.1-flash-1214",
    "messages": [
      {"role": "user", "content": "Tóm tắt đoạn văn sau trong 3 gạch đầu dòng."}
    ],
    "temperature": 0.7,
    "stream": true
  }'`,
  python: `from openai import OpenAI

client = OpenAI(
    base_url="https://aiapigiare.pages.dev/v1",
    api_key="aigiare_sk_..."
)

res = client.chat.completions.create(
    model="deepseek/deepseek-v4.1-flash-1214",
    messages=[
        {"role": "user", "content": "Viết hàm retry HTTP bằng Python."}
    ],
    temperature=0.7,
    stream=True
)`,
  node: `import OpenAI from "openai";

const client = new OpenAI({
  baseURL: "https://aiapigiare.pages.dev/v1",
  apiKey: process.env.AIGIARE_API_KEY,
});

const stream = await client.chat.completions.create({
  model: "deepseek/deepseek-v4.1-flash-1214",
  messages: [{ role: "user", content: "Viết đoạn giới thiệu sản phẩm ngắn gọn." }],
  temperature: 0.7,
  stream: true,
});`
};

// ---------- Hero code typing ----------
const heroCodeEl = document.getElementById("heroCode");
const ctabs = document.querySelectorAll(".ctab");
const copyHeroBtn = document.getElementById("copyHeroBtn");
let activeLang = "curl";
let typeTimer = null;

function typeCode(text, instant = false) {
  if (typeTimer) { clearInterval(typeTimer); typeTimer = null; }
  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (instant || reduce) { heroCodeEl.textContent = text; return; }
  heroCodeEl.innerHTML = '<span id="typedPart"></span><span class="typing-cursor" aria-hidden="true"></span>';
  const typedEl = document.getElementById("typedPart");
  let i = 0;
  const step = Math.max(2, Math.ceil(text.length / 42));
  typeTimer = setInterval(() => {
    i += step;
    typedEl.textContent = text.slice(0, i);
    if (i >= text.length) {
      clearInterval(typeTimer); typeTimer = null;
      heroCodeEl.textContent = text;
    }
  }, 10);
}
function renderHeroCode(lang, instant = false) {
  activeLang = lang;
  typeCode(HERO_CODE[lang], instant);
  ctabs.forEach((t) => t.classList.toggle("active", t.dataset.lang === lang));
}
if (heroCodeEl) {
  renderHeroCode("curl");
  ctabs.forEach((t) => t.addEventListener("click", () => renderHeroCode(t.dataset.lang)));
  copyHeroBtn.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(HERO_CODE[activeLang]);
      copyHeroBtn.textContent = "Đã copy";
      setTimeout(() => (copyHeroBtn.textContent = "Copy"), 1500);
    } catch {}
  });
}

// ---------- Copy API base URL (mọi nút [data-copy], có fallback) ----------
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
function legacyCopy(text) {
  try {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.setAttribute("readonly", "");
    ta.style.cssText = "position:fixed;top:0;left:0;opacity:0;pointer-events:none";
    document.body.appendChild(ta);
    ta.focus(); ta.select(); ta.setSelectionRange(0, ta.value.length);
    const ok = document.execCommand("copy");
    ta.remove();
    return ok;
  } catch (e) { return false; }
}
window.__copyText = copyText;
document.addEventListener("click", async (e) => {
  const el = e.target.closest("[data-copy]");
  if (!el) return;
  e.preventDefault();
  const text = el.getAttribute("data-copy") || "";
  if (!text) return;
  const old = el.textContent;
  const ok = await copyText(text);
  el.textContent = ok ? "Đã copy ✓" : "Copy thủ công";
  setTimeout(() => { el.textContent = old; }, 1600);
});

// ---------- Leaderboard ----------
const LEADERBOARD = [
  { name: "Copilot Fusion (max)", vendor: "GitHub Copilot", overall: 95, coding: 96, reasoning: 93, speed: 72, value: 62, context: "1M", price: "130.000đ / 520.000đ" },
  { name: "Claude Opus 5.6", vendor: "Anthropic", overall: 96, coding: 96, reasoning: 97, speed: 68, value: 58, context: "500K", price: "130.000đ / 650.000đ" },
  { name: "Claude Sonnet 5.6", vendor: "Anthropic", overall: 93, coding: 95, reasoning: 92, speed: 82, value: 74, context: "500K", price: "78.000đ / 390.000đ" },
  { name: "Claude Fable 5.2", vendor: "Anthropic", overall: 92, coding: 94, reasoning: 93, speed: 74, value: 65, context: "500K", price: "104.000đ / 520.000đ" },
  { name: "GPT-6.3 Astra", vendor: "OpenAI", overall: 94, coding: 93, reasoning: 95, speed: 84, value: 65, context: "1M", price: "104.000đ / 468.000đ" },
  { name: "DeepSeek V4.1 Flash 1214", vendor: "AIApiGiare / DeepSeek", isDS: true, overall: 91, coding: 91, reasoning: 90, speed: 93, value: 99, context: "1M", price: "122,96đ–431,67đ / 1M" },
  { name: "Gemini 4 Carbon", vendor: "Google", overall: 93, coding: 91, reasoning: 94, speed: 85, value: 72, context: "2M", price: "52.000đ / 312.000đ" },
  { name: "GPT-6.2", vendor: "OpenAI", overall: 91, coding: 92, reasoning: 92, speed: 80, value: 69, context: "1M", price: "65.000đ / 260.000đ" },
  { name: "Gemini 4 Neon", vendor: "Google", overall: 90, coding: 88, reasoning: 91, speed: 90, value: 81, context: "2M", price: "26.000đ / 156.000đ" },
  { name: "Qwen 3.5 Max", vendor: "Alibaba", overall: 87, coding: 86, reasoning: 88, speed: 82, value: 85, context: "1M", price: "20.800đ / 83.200đ" },
];
const lbBody = document.getElementById("leaderboardBody");
const lbTabs = document.querySelectorAll(".lb-tab");
let lbSortKey = "overall";
function scoreCell(v) { return `<span class="lb-score">${v}<span class="lb-bar"><i style="width:${v}%"></i></span></span>`; }
function renderLeaderboard() {
  if (!lbBody) return;
  const sorted = [...LEADERBOARD].sort((a, b) => b[lbSortKey] - a[lbSortKey]);
  lbBody.innerHTML = sorted.map((m, i) => {
    const rank = i + 1;
    const rankCls = rank <= 3 ? `top${rank}` : "";
    return `<tr class="${m.isDS ? "lb-row-ds" : ""}">
      <td class="lb-rank ${rankCls}">#${rank}</td>
      <td><span class="lb-model-name">${m.name}</span>${m.isDS ? '<span class="lb-ds-pill">1214</span>' : ""}</td>
      <td class="muted">${m.vendor}</td>
      <td class="mono">${scoreCell(m.overall)}</td>
      <td class="mono">${scoreCell(m.coding)}</td>
      <td class="mono">${scoreCell(m.reasoning)}</td>
      <td class="mono">${scoreCell(m.speed)}</td>
      <td class="mono">${m.context}</td>
      <td class="mono">${m.price}</td>
    </tr>`;
  }).join("");
}
if (lbBody) {
  renderLeaderboard();
  lbTabs.forEach((tab) => tab.addEventListener("click", () => {
    lbTabs.forEach((t) => t.classList.remove("active"));
    tab.classList.add("active");
    lbSortKey = tab.dataset.lb;
    renderLeaderboard();
  }));
}

// ---------- Models table ----------
const modelsBody = document.getElementById("modelsBody");
const segButtons = document.querySelectorAll(".seg");
const modelSearch = document.getElementById("modelSearch");
const pgModel = document.getElementById("pgModel");
let activeFilter = "all";
let searchQuery = "";
const LANDING_MODEL_ORDER = [];
MODELS.sort((x, y) => {
  const ix = LANDING_MODEL_ORDER.indexOf(x.id), iy = LANDING_MODEL_ORDER.indexOf(y.id);
  return (ix === -1 ? 999 : ix) - (iy === -1 ? 999 : iy);
});
if (pgModel) {
  pgModel.innerHTML = MODELS.map((m) => `<option value="${m.id}">${m.id}</option>`).join("");
  pgModel.value = "deepseek/deepseek-v4.1-flash-1214";
}
function modelBrandIcon(m) {
  const isClaude = String(m.id || "").startsWith("claude-");
  return isClaude
    ? '<span class="mono" style="color:#D97757;font-weight:700">◆</span>'
    : '<span class="mono" style="color:var(--amber);font-weight:700">◈</span>';
}
function renderModels() {
  if (!modelsBody) return;
  if (window.__renderModelsDynamic) { renderModelsDynamic(); return; }
  const list = MODELS.filter((m) => {
    const isClaude = m.id.startsWith("claude-") || (m.tags || []).includes("claude");
    const matchTab = activeFilter === "all" || (activeFilter === "deepseek" && !isClaude) || (activeFilter === "claude" && isClaude) || (activeFilter !== "deepseek" && activeFilter !== "claude" && (m.tags || []).includes(activeFilter));
    const matchSearch = m.id.toLowerCase().includes(searchQuery.toLowerCase());
    return matchTab && matchSearch;
  });
  if (!list.length) {
    modelsBody.innerHTML = `<tr><td colspan="10" class="muted" style="text-align:center;padding:24px;">Không có model khớp bộ lọc.</td></tr>`;
    return;
  }
  modelsBody.innerHTML = list.map((m, idx) => `
    <tr class="row-enter" style="animation-delay:${idx * 35}ms">
      <td class="model-id" style="display:flex;align-items:center;gap:6px">${modelBrandIcon(m)}<span class="mono" style="font-size:12px">${m.id}</span></td>
      <td><span class="tag ${m.variantClass}">${m.variant}</span></td>
      <td class="row-note">${m.desc}</td>
      <td class="mono">${m.context}</td>
      <td class="mono">${m.maxOut}</td>
      <td class="mono">${m.speed}</td>
      <td>${m.filter}</td>
      <td class="mono">${m.input}</td>
      <td class="mono">${m.output}</td>
      <td><button class="try-btn" data-try-model="${m.id}">Thử model</button></td>
    </tr>`).join("");
  modelsBody.querySelectorAll("[data-try-model]").forEach((btn) => {
    btn.addEventListener("click", () => {
      if (pgModel) pgModel.value = btn.dataset.tryModel;
      updatePayload(true);
      document.getElementById("playground")?.scrollIntoView({ behavior: "smooth" });
    });
  });
}
if (modelsBody) {
  renderModels();
  segButtons.forEach((btn) => btn.addEventListener("click", () => {
    segButtons.forEach((b) => b.classList.remove("active"));
    btn.classList.add("active");
    activeFilter = btn.dataset.filter;
    renderModels();
  }));
  modelSearch.addEventListener("input", (e) => { searchQuery = e.target.value; renderModels(); });
}

// ---------- Playground ----------
const PRESETS = {
  code: {
    system: "Bạn là kỹ sư phần mềm thực dụng. Trả lời ngắn gọn, có code hoàn chỉnh.",
    prompt: "Viết hàm TypeScript gọi /v1/chat/completions có timeout và tự thử lại khi gặp lỗi 429.",
    output: `const res = await fetch("https://aiapigiare.pages.dev/v1/chat/completions", {
  method: "POST",
  headers: {
    "Authorization": \`Bearer \${process.env.AIGIARE_API_KEY}\`,
    "Content-Type": "application/json",
  },
  body: JSON.stringify({
    model: "deepseek/deepseek-v4.1-flash-1214",
    messages: [{ role: "user", content: "..." }],
    stream: false,
  }),
});`
  },
  rewrite: {
    system: "",
    prompt: "Viết lại đoạn này cho tự nhiên hơn, tránh giọng văn máy móc: 'Chúng tôi xin trân trọng thông báo rằng hệ thống API đã được nâng cấp...'",
    output: `API đã nâng cấp xong. Tốc độ phản hồi nhanh hơn khoảng 30% và bạn không cần sửa lại đoạn code tích hợp nào.`
  },
  json: {
    system: "Chỉ trả về JSON hợp lệ, không giải thích thêm.",
    prompt: "Trích xuất tên model, giá input và giá output từ: 'deepseek/deepseek-v4.1-flash-1214 giá 0.15/1M vào và 0.60/1M ra'.",
    output: `{
  "model": "deepseek/deepseek-v4.1-flash-1214",
  "input_per_1m_usd": 0.15,
  "output_per_1m_usd": 0.60
}`
  }
};
const pgPrompt = document.getElementById("pgPrompt");
const pgTemp = document.getElementById("pgTemp");
const pgTempVal = document.getElementById("pgTempVal");
const pgMaxTokens = document.getElementById("pgMaxTokens");
const pgMaxVal = document.getElementById("pgMaxVal");
const pgPayload = document.getElementById("pgPayload");
const pgOutput = document.getElementById("pgOutput");
const pgSendBtn = document.getElementById("pgSendBtn");
const pgMeta = document.getElementById("pgMeta");
const pgHint = document.getElementById("pgHint");
const presetBtns = document.querySelectorAll("[data-preset]");
let currentPreset = "code";
if (pgPrompt) pgPrompt.value = PRESETS.code.prompt;

function buildPayload() {
  return {
    model: pgModel ? pgModel.value : "deepseek/deepseek-v4.1-flash-1214",
    messages: [{ role: "user", content: (pgPrompt.value.trim() || "...") }],
    temperature: Number(pgTemp.value),
    max_tokens: Number(pgMaxTokens.value),
    stream: true,
  };
}
function updatePayload(flash = false) {
  if (!pgPayload) return;
  pgPayload.textContent = JSON.stringify(buildPayload(), null, 2);
  if (flash) { pgPayload.classList.remove("flash"); void pgPayload.offsetWidth; pgPayload.classList.add("flash"); }
}
if (pgPrompt) {
  pgTemp.addEventListener("input", () => { pgTempVal.textContent = pgTemp.value; updatePayload(); });
  pgMaxTokens.addEventListener("input", () => { pgMaxVal.textContent = pgMaxTokens.value; updatePayload(); });
  [pgModel, pgPrompt].forEach((el) => {
    el.addEventListener("input", () => updatePayload());
    el.addEventListener("change", () => updatePayload(true));
  });
  presetBtns.forEach((btn) => btn.addEventListener("click", () => {
    presetBtns.forEach((b) => b.classList.remove("active"));
    btn.classList.add("active");
    currentPreset = btn.dataset.preset;
    pgPrompt.value = PRESETS[currentPreset].prompt;
    updatePayload(true);
  }));
  updatePayload();

  let streamId = null;
  function runPlayground() {
    if (streamId) clearInterval(streamId);
    const payload = buildPayload();
    const isPresetMatch = pgPrompt.value.trim() === PRESETS[currentPreset].prompt;
    const text = isPresetMatch
      ? PRESETS[currentPreset].output
      : `// model: ${payload.model}\n// temp: ${payload.temperature} · max_tokens: ${payload.max_tokens}\n\n` +
        `Đã nhận request với prompt: "${payload.messages[payload.messages.length - 1].content}"\n\n` +
        `(Đây là phản hồi mô phỏng trên trình duyệt. Gắn API Key thật vào endpoint https://aiapigiare.pages.dev/v1/chat/completions để nhận phản hồi thật.)`;
    pgSendBtn.disabled = true;
    pgSendBtn.textContent = "Đang stream...";
    pgHint.textContent = "streaming SSE...";
    pgOutput.innerHTML = '<span id="pgTyped"></span><span class="typing-cursor" aria-hidden="true"></span>';
    const typedEl = document.getElementById("pgTyped");
    const ttft = Math.floor(140 + Math.random() * 90);
    const tps = Math.floor(95 + Math.random() * 40);
    pgMeta.textContent = `TTFT ${ttft}ms · ~${tps} tok/s`;
    let idx = 0;
    streamId = setInterval(() => {
      idx += 4;
      typedEl.textContent = text.slice(0, idx);
      pgOutput.scrollTop = pgOutput.scrollHeight;
      if (idx >= text.length) {
        clearInterval(streamId); streamId = null;
        pgOutput.textContent = text;
        pgSendBtn.disabled = false;
        pgSendBtn.textContent = "Gửi request";
        pgHint.textContent = "stream hoàn tất";
      }
    }, 14);
  }
  pgSendBtn.addEventListener("click", runPlayground);
  pgPrompt.addEventListener("keydown", (e) => { if ((e.ctrlKey || e.metaKey) && e.key === "Enter") runPlayground(); });
}

// ---------- Mobile nav ----------
const navToggle = document.getElementById("navToggle");
const mobileNav = document.getElementById("mobileNav");
const siteHeader = document.getElementById("siteHeader");
if (navToggle && mobileNav) {
  const setOpen = (open) => {
    mobileNav.classList.toggle("open", open);
    navToggle.classList.toggle("is-open", open);
    navToggle.setAttribute("aria-expanded", String(open));
  };
  navToggle.addEventListener("click", () => setOpen(!mobileNav.classList.contains("open")));
  mobileNav.querySelectorAll("a").forEach((a) => a.addEventListener("click", () => setOpen(false)));
}

// ---------- Scrollspy + reveal ----------
const navLinks = Array.from(document.querySelectorAll("[data-nav]"));
const sections = navLinks.map((l) => document.querySelector(l.getAttribute("href"))).filter(Boolean);
let sectionTops = [], docMaxScroll = 1;
function measureSections() {
  sectionTops = sections.map((sec) => ({ id: sec.id, top: sec.offsetTop }));
  docMaxScroll = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
}
measureSections();
window.addEventListener("resize", measureSections, { passive: true });
let ticking = false, lastScrollTop = -1, lastActiveId = "", isHeaderScrolled = false;
function onScroll() {
  const scrollTop = window.scrollY || document.documentElement.scrollTop;
  if (scrollTop !== lastScrollTop) {
    lastScrollTop = scrollTop;
    const nextScrolled = isHeaderScrolled ? scrollTop > 8 : scrollTop > 22;
    if (nextScrolled !== isHeaderScrolled) {
      isHeaderScrolled = nextScrolled;
      siteHeader && siteHeader.classList.toggle("scrolled", nextScrolled);
    }
    let currentId = "";
    const probe = scrollTop + 140;
    for (let i = 0; i < sectionTops.length; i++) if (sectionTops[i].top <= probe) currentId = sectionTops[i].id;
    if (currentId !== lastActiveId) {
      lastActiveId = currentId;
      for (let i = 0; i < navLinks.length; i++) navLinks[i].classList.toggle("active", navLinks[i].getAttribute("href") === `#${currentId}`);
    }
  }
  ticking = false;
}
window.addEventListener("scroll", () => { if (!ticking) { ticking = true; requestAnimationFrame(onScroll); } }, { passive: true });
onScroll();

const revealEls = document.querySelectorAll("[data-reveal]");
if ("IntersectionObserver" in window) {
  const io = new IntersectionObserver((entries) => {
    entries.forEach((entry) => { if (entry.isIntersecting) { entry.target.classList.add("is-visible"); io.unobserve(entry.target); } });
  }, { threshold: 0.12, rootMargin: "0px 0px -40px 0px" });
  revealEls.forEach((el) => io.observe(el));
} else {
  revealEls.forEach((el) => el.classList.add("is-visible"));
}


// ---------- Session-aware header (dropdown user + nút Admin) ----------
(async function syncSessionHeader() {
  try {
    const res = await fetch("/api/auth/session", { cache: "no-store", credentials: "same-origin" });
    if (!res.ok) return;
    const data = await res.json();
    if (!data.authenticated || !data.user) return;
    const u = data.user;
    document.querySelectorAll("[data-cta-start]").forEach((el) => el.setAttribute("href", "/dashboard"));
    const bal = Math.round(Number(u.balance_vnd || 0)).toLocaleString("vi-VN") + "đ";
    const loginLink = document.getElementById("loginLink");
    const actions = document.getElementById("headerActions");
    const mobileBtns = document.getElementById("mobileAuthBtns");
    if (loginLink && actions) {
      const initial = (u.name || "U").trim().charAt(0).toUpperCase();
      const menu = document.createElement("div");
      menu.className = "user-menu";
      menu.innerHTML = `
        <button type="button" class="user-trigger" aria-expanded="false" aria-haspopup="menu">
          <span class="user-avatar">${initial}</span>
          <span class="user-name">${u.name}</span>
          <svg class="user-chev" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M6 9l6 6 6-6"/></svg>
        </button>
        <div class="user-dropdown" role="menu">
          <div class="ud-info">
            <strong>${u.name}</strong>
            <span class="muted">${u.email}</span>
            <span class="mono" style="color:var(--amber)">Số dư: ${bal}</span>
          </div>
          <a href="/dashboard" class="ud-item">Bảng điều khiển</a>
          ${u.role === "admin" ? '<a href="/admin-x7k2q9" class="ud-item" style="color:var(--pink)">Trang quản trị (Admin)</a>' : ""}
          <button type="button" class="ud-item ud-logout" id="homeLogoutBtn">Đăng xuất</button>
        </div>`;
      const trigger = menu.querySelector(".user-trigger");
      trigger.addEventListener("click", (e) => { e.stopPropagation(); const open = menu.classList.toggle("open"); trigger.setAttribute("aria-expanded", String(open)); });
      document.addEventListener("click", (e) => { if (!menu.contains(e.target)) { menu.classList.remove("open"); trigger.setAttribute("aria-expanded", "false"); } });
      menu.querySelector("#homeLogoutBtn").addEventListener("click", async () => { await fetch("/api/auth/logout", { method: "POST" }); location.reload(); });
      loginLink.replaceWith(menu);
      const headerCta = actions.querySelector(".header-cta");
      if (headerCta) headerCta.remove();
    }
    if (mobileBtns) {
      mobileBtns.innerHTML = `
        <a href="/dashboard" class="btn btn-dark btn-full">Bảng điều khiển (${bal})</a>
        ${u.role === "admin" ? '<a href="/admin-x7k2q9" class="btn btn-outline btn-full">Trang quản trị (Admin)</a>' : ""}
        <button type="button" class="btn btn-outline btn-full" id="mobileLogoutBtn">Đăng xuất</button>`;
      document.getElementById("mobileLogoutBtn").addEventListener("click", async () => { await fetch("/api/auth/logout", { method: "POST" }); location.reload(); });
    }
  } catch {}
})();



// ============================================================
// MODELS ĐỘNG — nạp 6 model thật từ /api/models
// ============================================================
(async function bootstrapModels() {
  try {
    const res = await fetch("/api/models", { headers: { Accept: "application/json" } });
    const j = await res.json();
    const list = (j.models || []).map((m) => ({
      id: m.id,
      name: m.name || m.id,
      variant: m.variant || "Bản gốc",
      variantClass: m.tag ? "tag-" + m.tag : "",
      tags: [m.id],
      desc: m.description || "",
      context: m.context_window || "1M",
      maxOut: m.max_out || "64K",
      speed: "—",
      filter: m.variant || "Bản gốc",
      input: fmtVndPrice(m.input_per_1m),
      output: fmtVndPrice(m.output_per_1m),
      cache: fmtVndPrice(m.cache_per_1m),
      provider: m.provider || "",
      active: true,
    }));
    if (!list.length) return;

    // cập nhật biến toàn cục
    MODELS.length = 0; list.forEach((x) => MODELS.push(x));

    // 1) Bảng models
    const tbody = document.getElementById("modelsBody");
    if (tbody) {
      renderModels = function () { /* overridden below */ };
      // re-render with list (hàm renderModels gốc đọc MODELS và filter)
      window.__renderModelsDynamic = true;
      renderModelsDynamic();
    }

    // 2) Pricing table
    const pricingTbody = document.querySelector("#pricing table tbody");
    if (pricingTbody) {
      pricingTbody.innerHTML = list.map((m) => `<tr>
        <td><strong>${m.name}</strong> <span class="mono muted">(${m.id})</span></td>
        <td class="mono">${m.input}</td>
        <td class="mono">${m.output}</td>
      </tr>`).join("");
    }

    // 3) Variants summary
    const vsum = document.querySelector(".variants-summary");
    if (vsum) {
      vsum.innerHTML = list.map((m) => `<div class="variant-card">
        <span class="variant-tag tag ${m.variantClass}">${m.variant}</span>
        <h3>${m.name}</h3>
        <p>${m.desc || "DeepSeek / GLM flash model."}</p>
        <div class="variant-stats mono"><span>${m.context} ctx · ${m.maxOut} out</span><span>${m.input} / ${m.output}</span><span>cache ${m.cache}</span></div>
      </div>`).join("");
    }

    // 4) Seg filter tabs theo model (thay bộ lọc cũ)
    const segWrap = document.querySelector(".seg-tabs");
    if (segWrap) {
      segWrap.innerHTML = `<button class="seg active" data-filter="all">Tất cả (${list.length})</button>` +
        list.map((m) => `<button class="seg" data-filter="${m.id}">${m.name}</button>`).join("");
      segWrap.querySelectorAll(".seg").forEach((b) => b.addEventListener("click", () => {
        segWrap.querySelectorAll(".seg").forEach((x) => x.classList.remove("active"));
        b.classList.add("active");
        activeFilter = b.dataset.filter;
        renderModelsDynamic();
      }));
    }
  } catch (e) { /* giữ bảng cũ nếu lỗi */ }
})();

function renderModelsDynamic() {
  const tbody = document.getElementById("modelsBody");
  if (!tbody) return;
  let list = MODELS.slice();
  if (typeof activeFilter !== "undefined" && activeFilter && activeFilter !== "all") list = list.filter((m) => m.id === activeFilter);
  if (typeof searchQuery !== "undefined" && searchQuery) list = list.filter((m) => m.id.toLowerCase().includes(searchQuery.toLowerCase()) || m.name.toLowerCase().includes(searchQuery.toLowerCase()));
  if (!list.length) { tbody.innerHTML = `<tr><td colspan="10" class="muted" style="text-align:center;padding:24px;">Không có model khớp bộ lọc.</td></tr>`; return; }
  tbody.innerHTML = list.map((m, idx) => `<tr class="row-enter" style="animation-delay:${idx * 35}ms">
    <td class="model-id" style="display:flex;align-items:center;gap:6px"><span class="mono" style="color:var(--amber);font-weight:700">◈</span><span class="mono" style="font-size:12px">${m.id}</span></td>
    <td><span class="tag ${m.variantClass}">${m.variant}</span></td>
    <td class="row-note">${m.desc || "—"}</td>
    <td class="mono">${m.context}</td><td class="mono">${m.maxOut}</td><td class="mono">${m.speed}</td>
    <td class="mono muted">${m.filter}</td>
    <td class="mono">${m.input}</td><td class="mono">${m.output}</td>
    <td><button class="try-btn" data-try-model="${m.id}">Thử model</button></td>
  </tr>`).join("");
  tbody.querySelectorAll("[data-try-model]").forEach((btn) => btn.addEventListener("click", () => {
    const sel = document.getElementById("pgModel"); if (sel) sel.value = btn.dataset.tryModel;
    if (typeof updatePayload === "function") updatePayload(true);
    document.getElementById("playground")?.scrollIntoView({ behavior: "smooth" });
  }));
}
// cập nhật search input cho models list
document.getElementById("modelSearch")?.addEventListener("input", (e) => {
  if (typeof searchQuery !== "undefined") { searchQuery = e.target.value; renderModelsDynamic(); }
});







