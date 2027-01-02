// ============================================================
// worker/src/kvstore.js — DB layer bằng Cloudflare KV
// Dùng INDEX ARRAY thay KV.list (KV.list có eventual consistency tới 60s
// → key mới tạo bị "mất tiêu"). Index array nhất quán tức thì.
//   keys: index "idx_keys" = [id,...]  + "k:<id>", "kv:<key_value>"
//   users: index "idx_users" = [id,...] + "u:<id>", "email:<email>"
//   chats: index "idx_chats" = [id,...] + "c:<id>"
// ============================================================

const J = (v) => JSON.stringify(v);
const P = (s) => { try { return JSON.parse(s); } catch { return null; } };
const nowIso = () => new Date().toISOString().replace("T", " ").slice(0, 19);

export function kvStore(KV) {
  async function nextId(name) {
    const seq = P(await KV.get("seq")) || {};
    const id = (Number(seq[name]) || 0) + 1;
    seq[name] = id;
    await KV.put("seq", J(seq));
    return id;
  }

  // ---------- generic index helpers ----------
  async function idxGet(name) { return P(await KV.get("idx_" + name)) || []; }
  async function idxAdd(name, id) {
    const arr = await idxGet(name);
    if (!arr.includes(id)) arr.push(id);
    await KV.put("idx_" + name, J(arr));
    return arr;
  }
  async function idxRemove(name, id) {
    const arr = (await idxGet(name)).filter((x) => x !== id);
    await KV.put("idx_" + name, J(arr));
    return arr;
  }

  // ---------- models ----------
  async function getModels() { return P(await KV.get("models")) || []; }
  async function putModels(list) { await KV.put("models", J(list)); }

  // ---------- users ----------
  async function getUser(id) { const u = P(await KV.get("u:" + id)); return u && u.id ? u : (u && u.email ? { ...u, id } : null); }
  async function getUserByEmail(email) {
    let id = P(await KV.get("email:" + email.toLowerCase()));
    if (id) { const u = await getUser(id); if (u) return u; }
    // fallback: scan idx_users nếu email key bị lệch
    const ids = await idxGet("users");
    for (const uid of ids) { const u = await getUser(uid); if (u && String(u.email || "").toLowerCase() === email.toLowerCase()) return u; }
    return null;
  }
  async function putUser(user) {
    await KV.put("u:" + user.id, J(user));
    if (user.email) await KV.put("email:" + user.email.toLowerCase(), J(user.id));
    await idxAdd("users", user.id);
    return user;
  }
  async function listUsers() {
    const ids = await idxGet("users");
    const users = [];
    for (const id of ids) { const u = await getUser(id); if (u) users.push(u); }
    // fallback: nếu idx rỗng (DB cũ) dùng KV.list
    if (!users.length) {
      try {
        const list = await KV.list({ prefix: "u:" });
        for (const k of list.keys) { const u = await getUser(String(k.name).slice(2)); if (u) users.push(u); }
      } catch {}
    }
    return users;
  }

  // ---------- api keys ----------
  async function getKey(id) { const k = P(await KV.get("k:" + id)); return k && k.id ? k : null; }
  async function getKeyByValue(val) {
    const id = P(await KV.get("kv:" + val));
    if (id) return await getKey(id);
    return null;
  }
  async function putKey(key) {
    await KV.put("k:" + key.id, J(key));
    await KV.put("kv:" + key.key_value, J(key.id));
    await idxAdd("keys", key.id);
    return key;
  }
  async function delKey(key) {
    await KV.delete("k:" + key.id);
    await KV.delete("kv:" + key.key_value);
    await idxRemove("keys", key.id);
  }
  async function listKeys() {
    let ids = await idxGet("keys");
    if (!ids.length) {
      // migrate: đọc từ KV.list 1 lần (DB cũ) rồi lưu index
      try {
        const list = await KV.list({ prefix: "k:" });
        ids = [];
        for (const k of list.keys) {
          const it = await getKey(String(k.name).slice(2));
          if (it) ids.push(it.id);
        }
        if (ids.length) await KV.put("idx_keys", J(ids));
      } catch {}
    }
    const out = [];
    for (const id of ids) { const it = await getKey(id); if (it) out.push(it); }
    return out;
  }

  // ---------- generic arrays ----------
  async function getArr(name) { return P(await KV.get(name)) || []; }
  async function pushArr(name, item, max = 5000) {
    const arr = await getArr(name);
    arr.push(item);
    if (arr.length > max) arr.splice(0, arr.length - max);
    await KV.put(name, J(arr));
    return item;
  }
  async function setArr(name, arr) { await KV.put(name, J(arr)); }

  // ---------- chats ----------
  async function getChat(id) { const c = P(await KV.get("c:" + id)); return c && c.id ? c : null; }
  async function putChat(c) { await KV.put("c:" + c.id, J(c)); await idxAdd("chats", c.id); return c; }
  async function delChat(id) { await KV.delete("c:" + id); await idxRemove("chats", id); }
  async function listChats() {
    let ids = await idxGet("chats");
    if (!ids.length) {
      try {
        const list = await KV.list({ prefix: "c:" });
        ids = [];
        for (const k of list.keys) { const c = await getChat(String(k.name).slice(2)); if (c) ids.push(c.id); }
        if (ids.length) await KV.put("idx_chats", J(ids));
      } catch {}
    }
    const out = [];
    for (const id of ids) { const c = await getChat(id); if (c) out.push(c); }
    return out;
  }

  const kvGet = async (k) => await KV.get(String(k));
  const kvPut = async (k, v, opts) => { await KV.put(String(k), String(v), opts || {}); return true; };
  const kvDel = async (k) => { await KV.delete(String(k)); return true; };
  const delUser = async (id) => { await KV.delete("u:" + id); return true; };
  return {
    KV, kvGet, kvPut, kvDel, delUser, nextId, nowIso,
    getModels, putModels,
    getUser, getUserByEmail, putUser, listUsers,
    getKey, getKeyByValue, putKey, delKey, listKeys,
    getArr, pushArr, setArr, getChat, putChat, delChat, listChats,
  };
}
