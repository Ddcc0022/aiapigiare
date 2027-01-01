// ============================================================
// worker/src/kvstore.js — DB layer bằng Cloudflare KV
// Thay thế D1 khi token chỉ có quyền KV.
// Tất cả dữ liệu lưu dạng JSON:
//   users: { "u:<id>": {...}, "email:<email>": id }
//   keys:  { "k:<id>": {...}, "kv:<key_value>": id }
//   logs:  "logs": [ {...} ]  (ring buffer tối đa 5000)
//   tx:    "txs": [ {...} ]
//   chats: { "c:<id>": {...} }
//   sessions: "sessions": [ {...} ]
//   giftcodes: "giftcodes": [ {...} ]
//   redeem: "redemptions": [ {...} ]
//   models: "models": [ {...} ]
//   counters: "seq": { "u":1, "k":1, "log":1, "tx":1, ... }
// ============================================================

const J = (v) => JSON.stringify(v);
const P = (s) => { try { return JSON.parse(s); } catch { return null; } };
const nowIso = () => new Date().toISOString().replace("T", " ").slice(0, 19);

export function kvStore(KV) {
  // ---------- counters / seq ----------
  async function nextId(name) {
    const seqKey = "seq";
    const seq = P(await KV.get(seqKey)) || {};
    const id = (Number(seq[name]) || 0) + 1;
    seq[name] = id;
    await KV.put(seqKey, J(seq));
    return id;
  }

  // ---------- models ----------
  async function getModels() {
    const raw = await KV.get("models");
    return P(raw) || [];
  }
  async function putModels(list) { await KV.put("models", J(list)); }

  // ---------- users ----------
  async function getUser(id) { return P(await KV.get("u:" + id)); }
  async function getUserByEmail(email) {
    const id = P(await KV.get("email:" + email.toLowerCase()));
    return id ? await getUser(id) : null;
  }
  async function putUser(user) {
    await KV.put("u:" + user.id, J(user));
    if (user.email) await KV.put("email:" + user.email.toLowerCase(), J(user.id));
    return user;
  }
  async function listUsers() {
    const list = await KV.list({ prefix: "u:" });
    const users = [];
    for (const k of list.keys) {
      const u = await getUser(String(k.name).slice(2));
      if (u) users.push(u);
    }
    return users;
  }

  // ---------- api keys ----------
  async function getKey(id) { return P(await KV.get("k:" + id)); }
  async function getKeyByValue(val) {
    const id = P(await KV.get("kv:" + val));
    return id ? await getKey(id) : null;
  }
  async function putKey(key) {
    await KV.put("k:" + key.id, J(key));
    await KV.put("kv:" + key.key_value, J(key.id));
    return key;
  }
  async function delKey(key) {
    await KV.delete("k:" + key.id);
    await KV.delete("kv:" + key.key_value);
  }
  async function listKeys() {
    const list = await KV.list({ prefix: "k:" });
    const out = [];
    for (const k of list.keys) {
      const it = await getKey(String(k.name).slice(2));
      if (it) out.push(it);
    }
    return out;
  }

  // ---------- generic arrays (logs, txs, sessions, giftcodes, redemptions, chats) ----------
  async function getArr(name) { return P(await KV.get(name)) || []; }
  async function pushArr(name, item, max = 5000) {
    const arr = await getArr(name);
    arr.push(item);
    if (arr.length > max) arr.splice(0, arr.length - max);
    await KV.put(name, J(arr));
    return item;
  }
  async function setArr(name, arr) { await KV.put(name, J(arr)); }

  async function getChat(id) { return P(await KV.get("c:" + id)); }
  async function putChat(c) { await KV.put("c:" + c.id, J(c)); return c; }
  async function delChat(id) { await KV.delete("c:" + id); }
  async function listChats() {
    const list = await KV.list({ prefix: "c:" });
    const out = [];
    for (const k of list.keys) {
      const c = await getChat(String(k.name).slice(2));
      if (c) out.push(c);
    }
    return out;
  }

  return {
    KV, nextId, nowIso,
    getModels, putModels,
    getUser, getUserByEmail, putUser, listUsers,
    getKey, getKeyByValue, putKey, delKey, listKeys,
    getArr, pushArr, setArr, getChat, putChat, delChat, listChats,
  };
}
