// ============================================================
// worker/src/d1store.js — DB layer bằng Cloudflare D1 (SQLite)
// Cùng interface với kvStore() để index.js không phải sửa nhiều.
// Hỗ trợ mảng ảo: logs, txs, sessions, giftcodes, chats... map sang bảng riêng / kv.
// ============================================================
const J = (v) => JSON.stringify(v);
const P = (s) => { try { return JSON.parse(s); } catch { return null; } };
const nowIso = () => new Date().toISOString().replace("T", " ").slice(0, 19);

export function d1Store(DB) {
  if (!DB) throw new Error("D1 binding DB thiếu");
  const all = async (sql, ...args) => { const r = await DB.prepare(sql).bind(...args).all(); return (r && r.results) || []; };
  const first = async (sql, ...args) => { const r = await DB.prepare(sql).bind(...args).all(); return ((r && r.results) || [])[0] || null; };
  const run = async (sql, ...args) => DB.prepare(sql).bind(...args).run();

  async function nextId(name) {
    await run("INSERT OR IGNORE INTO kv(k,v) VALUES('seq','{}')");
    const row = await first("SELECT v FROM kv WHERE k='seq'");
    const seq = P(row?.v) || {};
    const id = (Number(seq[name]) || 0) + 1;
    seq[name] = id;
    await run("UPDATE kv SET v=? WHERE k='seq'", J(seq));
    return id;
  }

  // ---------- models ----------
  async function getModels() {
    const rows = await all("SELECT * FROM models ORDER BY sort_order ASC, id ASC");
    return rows.map((r) => ({ ...(P(r.raw) || {}), id: r.id, name: r.name, input_cost_usd: Number(r.input_cost_usd || 0), output_cost_usd: Number(r.output_cost_usd || 0), cache_cost_usd: Number(r.cache_cost_usd || 0), active: r.active, price_version: Number(r.price_version || 0), ctx: r.ctx, max_out: r.max_out, variant: r.variant, provider: r.provider, tag: r.tag, description: r.description, sort_order: r.sort_order, ...(r.active === 0 ? { active: 0 } : { active: 1 }) }));
  }
  async function putModels(list) {
    if (!Array.isArray(list) || !list.length) return;
    const stmts = list.map((m) => DB.prepare("INSERT INTO models(id,name,input_cost_usd,output_cost_usd,cache_cost_usd,active,price_version,sort_order,ctx,max_out,variant,provider,tag,description,raw) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET name=excluded.name,input_cost_usd=excluded.input_cost_usd,output_cost_usd=excluded.output_cost_usd,cache_cost_usd=excluded.cache_cost_usd,active=excluded.active,price_version=excluded.price_version,sort_order=excluded.sort_order,ctx=excluded.ctx,max_out=excluded.max_out,variant=excluded.variant,provider=excluded.provider,tag=excluded.tag,description=excluded.description,raw=excluded.raw").bind(m.id, m.name || m.id, Number(m.input_cost_usd || 0), Number(m.output_cost_usd || 0), Number(m.cache_cost_usd || 0), m.active === 0 ? 0 : 1, Number(m.price_version || 0), Number(m.sort_order || 0), Number(m.ctx || 128000), Number(m.max_out) || 8192, m.variant || null, m.provider || null, m.tag || null, m.description || null, J(m)));
    await DB.batch(stmts);
  }

  // ---------- users ----------
  async function getUser(id) { const r = await first("SELECT * FROM users WHERE id=?", Number(id)); return r || null; }
  async function getUserByEmail(email) { const r = await first("SELECT * FROM users WHERE lower(email)=lower(?)", String(email || "")); return r || null; }
  async function putUser(user) {
    await run("INSERT INTO users(id,email,name,password_hash,balance_vnd,role,default_model,status,created_at,avatar) VALUES(?,?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET email=excluded.email,name=excluded.name,password_hash=excluded.password_hash,balance_vnd=excluded.balance_vnd,role=excluded.role,default_model=excluded.default_model,status=excluded.status,created_at=excluded.created_at,avatar=excluded.avatar", user.id, user.email || null, user.name || "", user.password_hash || null, Number(user.balance_vnd || 0), user.role || "user", user.default_model || null, user.status || "active", user.created_at || nowIso(), user.avatar || null);
    return user;
  }
  async function listUsers() { return await all("SELECT * FROM users ORDER BY id ASC"); }

  // ---------- api keys ----------
  async function getKey(id) { const r = await first("SELECT * FROM api_keys WHERE id=?", Number(id)); if (!r) return null; r.expires_enabled = !!r.expires_enabled; return r; }
  async function getKeyByValue(val) { const r = await first("SELECT * FROM api_keys WHERE key_value=?", String(val || "")); if (!r) return null; r.expires_enabled = !!r.expires_enabled; return r; }
  async function putKey(key) {
    await run("INSERT INTO api_keys(id,user_id,name,key_value,status,rpm_limit,budget_limit_vnd,expires_enabled,expires_at,created_at) VALUES(?,?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET user_id=excluded.user_id,name=excluded.name,key_value=excluded.key_value,status=excluded.status,rpm_limit=excluded.rpm_limit,budget_limit_vnd=excluded.budget_limit_vnd,expires_enabled=excluded.expires_enabled,expires_at=excluded.expires_at,created_at=excluded.created_at", key.id, key.user_id, key.name || "", key.key_value, key.status || "active", Number(key.rpm_limit || 0), Number(key.budget_limit_vnd || 0), key.expires_enabled ? 1 : 0, key.expires_at || null, key.created_at || nowIso());
    return key;
  }
  async function delKey(key) { await run("DELETE FROM api_keys WHERE id=?", key.id); }
  async function listKeys() { const rows = await all("SELECT * FROM api_keys ORDER BY id ASC"); return rows.map((r) => ({ ...r, expires_enabled: !!r.expires_enabled })); }

  // ---------- generic arrays (logs, txs, sessions, giftcodes, chats) ----------
  // Mảng ảo lưu trong kv cho các mảng nhỏ (giftcodes, sessions); logs/txs dùng bảng riêng.
  async function getArr(name) {
    if (name === "logs") return await all("SELECT * FROM logs ORDER BY id ASC");
    if (name === "txs") return await all("SELECT * FROM txs ORDER BY id ASC");
    const row = await first("SELECT v FROM kv WHERE k=?", "arr:" + name);
    return (row && P(row.v)) || [];
  }
  async function pushArr(name, item, max = 5000) {
    if (name === "logs") {
      await run("INSERT INTO logs(id,user_id,api_key_id,model,input_tokens,output_tokens,cache_tokens,cost_vnd,status,ttft_ms,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)", item.id || (await nextId("log")), item.user_id, item.api_key_id, item.model, Number(item.input_tokens || 0), Number(item.output_tokens || 0), Number(item.cache_tokens || 0), Number(item.cost_vnd || 0), item.status ?? null, Number(item.ttft_ms || 0), item.created_at || nowIso());
      return item;
    }
    if (name === "txs") {
      await run("INSERT INTO txs(id,tx_ref,user_id,amount_vnd,description,created_at,source) VALUES(?,?,?,?,?,?,?)", item.id || (await nextId("tx")), item.tx_ref || null, item.user_id, Number(item.amount_vnd || 0), item.description || "", item.created_at || nowIso(), item.source || null);
      return item;
    }
    if (name === "sessions") {
      // Sessions lưu kv array — JWT stateless nên sai số nhỏ
    }
    const arr = await getArr(name);
    arr.push(item);
    if (arr.length > max) arr.splice(0, arr.length - max);
    await run("INSERT INTO kv(k,v) VALUES(?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v", "arr:" + name, J(arr));
    return item;
  }
  async function setArr(name, arr) {
    await run("INSERT INTO kv(k,v) VALUES(?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v", "arr:" + name, J(arr));
    return arr;
  }

  // ---------- chats ----------
  async function getChat(id) { const r = await first("SELECT v FROM kv WHERE k=?", "chat:" + id); const c = r ? P(r.v) : null; return c && c.id ? c : null; }
  async function putChat(c) { await run("INSERT INTO kv(k,v) VALUES(?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v", "chat:" + c.id, J(c)); return c; }
  async function delChat(id) { await run("DELETE FROM kv WHERE k=?", "chat:" + id); }
  async function listChats() { const rows = await all("SELECT k,v FROM kv WHERE k LIKE 'chat:%'"); return rows.map((r) => P(r.v)).filter(Boolean); }

  async function kvGet(k) { const r = await first("SELECT v FROM kv WHERE k=?", String(k)); return r ? r.v : null; }
  async function kvPut(k, v, _opts) { await run("INSERT INTO kv(k,v) VALUES(?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v", String(k), String(v)); return true; }
  async function kvDel(k) { await run("DELETE FROM kv WHERE k=?", String(k)); return true; }
  async function delUser(id) { await run("DELETE FROM users WHERE id=?", Number(id)); return true; }

  return { DB, kvGet, kvPut, kvDel, delUser, nextId, nowIso, getModels, putModels, getUser, getUserByEmail, putUser, listUsers, getKey, getKeyByValue, putKey, delKey, listKeys, getArr, pushArr, setArr, getChat, putChat, delChat, listChats };
}
