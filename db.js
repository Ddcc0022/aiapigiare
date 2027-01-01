// ============================================================
// db.js — SQLite (sql.js WASM, không cần compiler) với API
// tương thích better-sqlite3: db.prepare(sql).get/all/run
// ============================================================
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const initSqlJs = require("sql.js");

const DB_PATH = path.join(__dirname, "data.sqlite");

const SCHEMA = `
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  email TEXT UNIQUE NOT NULL,
  name TEXT DEFAULT '',
  password_hash TEXT NOT NULL,
  balance_vnd REAL NOT NULL DEFAULT 0,
  role TEXT NOT NULL DEFAULT 'user',
  default_model TEXT DEFAULT 'deepseek-v4.1-flash-1214',
  status TEXT NOT NULL DEFAULT 'active',
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS api_keys (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  name TEXT NOT NULL DEFAULT 'Default',
  key_value TEXT UNIQUE NOT NULL,
  status TEXT NOT NULL DEFAULT 'active',
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS usage_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  api_key_id INTEGER,
  model TEXT NOT NULL,
  input_tokens INTEGER NOT NULL DEFAULT 0,
  output_tokens INTEGER NOT NULL DEFAULT 0,
  cache_tokens INTEGER NOT NULL DEFAULT 0,
  cost_vnd REAL NOT NULL DEFAULT 0,
  status INTEGER NOT NULL DEFAULT 200,
  ttft_ms INTEGER DEFAULT 0,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS transactions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tx_ref TEXT UNIQUE NOT NULL,
  user_id INTEGER NOT NULL,
  amount_vnd REAL NOT NULL,
  description TEXT DEFAULT '',
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS chats (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  title TEXT NOT NULL DEFAULT 'Cuộc trò chuyện mới',
  messages TEXT NOT NULL DEFAULT '[]',
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS sessions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  jti TEXT UNIQUE NOT NULL,
  user_agent TEXT DEFAULT '',
  ip TEXT DEFAULT '',
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  expires_at DATETIME
);
CREATE TABLE IF NOT EXISTS giftcodes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT UNIQUE NOT NULL,
  amount_vnd REAL NOT NULL DEFAULT 0,
  max_uses INTEGER NOT NULL DEFAULT 1,
  used_count INTEGER NOT NULL DEFAULT 0,
  active INTEGER NOT NULL DEFAULT 1,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS giftcode_redemptions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT NOT NULL,
  user_id INTEGER NOT NULL,
  amount_vnd REAL NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS models (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL DEFAULT '',
  variant TEXT NOT NULL DEFAULT '',
  tag TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL DEFAULT '',
  input_cost_usd REAL NOT NULL DEFAULT 0,
  output_cost_usd REAL NOT NULL DEFAULT 0,
  cache_cost_usd REAL NOT NULL DEFAULT 0,
  context_window TEXT NOT NULL DEFAULT '1M',
  max_out TEXT NOT NULL DEFAULT '384K',
  active INTEGER NOT NULL DEFAULT 1,
  sort_order INTEGER NOT NULL DEFAULT 0,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);
`;

const MODEL_PRICING = {
  "deepseek-v4.1-flash-1214":            { in: 0.30, out: 0.60, cache: 0.003, ctx: "1M", maxOut: "384K", variant: "Bản gốc",   tag: "" },
  "deepseek-v4.1-flash-1214-crack":      { in: 0.30, out: 0.60, cache: 0.003, ctx: "1M", maxOut: "384K", variant: "Crack Apps", tag: "crack" },
  "deepseek-v4.1-flash-1214-modcheat":   { in: 0.30, out: 0.60, cache: 0.003, ctx: "1M", maxOut: "384K", variant: "Hack Game",  tag: "modcheat" },
  "deepseek-v4.1-flash-1214-18plus":     { in: 0.30, out: 0.60, cache: 0.003, ctx: "1M", maxOut: "384K", variant: "18+ Erotica",tag: "erotica18" },
  "deepseek-v4.1-flash-1214-hackdata":   { in: 0.30, out: 0.60, cache: 0.003, ctx: "1M", maxOut: "384K", variant: "Hack Data",  tag: "hackdata" },
  "deepseek-v4.1-flash-1214-cybersec":   { in: 0.30, out: 0.60, cache: 0.003, ctx: "1M", maxOut: "384K", variant: "An ninh mạng", tag: "cybersec" },
  "deepseek-v4.1-flash-1214-design":     { in: 0.30, out: 0.60, cache: 0.003, ctx: "1M", maxOut: "384K", variant: "Vua Thiết Kế", tag: "design" },
  "deepseek-v4.1-flash-1214-roblox":     { in: 0.30, out: 0.60, cache: 0.003, ctx: "1M", maxOut: "384K", variant: "Vua Script Roblox", tag: "roblox" },
  "deepseek-v4.1-flash-1214-jaibreak":   { in: 0.30, out: 0.60, cache: 0.003, ctx: "1M", maxOut: "384K", variant: "Jailbreak",  tag: "jaibreak" },
  "deepseek-v4.1-flash-1214-uncensored": { in: 0.30, out: 0.60, cache: 0.003, ctx: "1M", maxOut: "384K", variant: "Uncensored", tag: "uncoervd" },
  "deepseek-v4.1-flash-1214-tool":       { in: 0.30, out: 0.60, cache: 0.003, ctx: "1M", maxOut: "384K", variant: "Tool & Automation", tag: "tool" },
  "claude-opus-5.6":                     { in: 4.00, out: 20.00, cache: 0.30, ctx: "1M", maxOut: "384K", variant: "Claude Opus 5.6", tag: "claude" },
  "claude-sonnet-5.6":                   { in: 2.00, out: 10.00, cache: 0.20, ctx: "1M", maxOut: "384K", variant: "Claude Sonnet 5.6", tag: "claude" },
  "claude-fable-5.2":                    { in: 8.00, out: 40.00, cache: 0.60, ctx: "1M", maxOut: "384K", variant: "Claude Fable 5.2", tag: "claude" },
  "claude-haiku-5.5":                    { in: 0.10, out: 0.50, cache: 0.01, ctx: "1M", maxOut: "384K", variant: "Claude Haiku 5.5", tag: "claude" },
};

function hashPassword(pw, salt = crypto.randomBytes(16).toString("hex")) {
  return `scrypt$${salt}$${crypto.scryptSync(String(pw), salt, 64).toString("hex")}`;
}
function verifyPassword(pw, stored) {
  try {
    const [algo, salt, hash] = String(stored).split("$");
    if (algo !== "scrypt") return false;
    return crypto.timingSafeEqual(Buffer.from(crypto.scryptSync(String(pw), salt, 64).toString("hex"), "hex"), Buffer.from(hash, "hex"));
  } catch { return false; }
}

// ---------- sql.js wrapper tương thích better-sqlite3 ----------
function buildWrapper(sqlDb) {
  let saveTimer = null;
  function persist() {
    if (saveTimer) return;
    saveTimer = setTimeout(() => {
      saveTimer = null;
      try { fs.writeFileSync(DB_PATH, Buffer.from(sqlDb.export())); } catch (e) { console.error("persist", e.message); }
    }, 120);
  }
  const norm = (p) => p.map((v) => (v === undefined ? null : v));

  function exec(sql, params = []) {
    const stmt = sqlDb.prepare(sql);
    try { stmt.bind(norm(params)); stmt.step(); } finally { stmt.free(); }
  }

  function prepare(sql) {
    return {
      run(...params) {
        const stmt = sqlDb.prepare(sql);
        stmt.bind(norm(params));
        stmt.step();
        stmt.free();
        const changes = sqlDb.getRowsModified();
        const idRow = sqlDb.exec("SELECT last_insert_rowid() AS id");
        const lastInsertRowid = idRow.length ? idRow[0].values[0][0] : 0;
        persist();
        return { changes, lastInsertRowid };
      },
      get(...params) {
        const stmt = sqlDb.prepare(sql);
        stmt.bind(norm(params));
        const row = stmt.step() ? stmt.getAsObject() : undefined;
        stmt.free();
        return row;
      },
      all(...params) {
        const stmt = sqlDb.prepare(sql);
        stmt.bind(norm(params));
        const rows = [];
        while (stmt.step()) rows.push(stmt.getAsObject());
        stmt.free();
        return rows;
      },
    };
  }

  return {
    getRowsModified: () => sqlDb.getRowsModified(),
    prepare,
    exec(sql) { sqlDb.exec(sql); persist(); },
    transaction(fn) {
      return (...args) => {
        sqlDb.exec("BEGIN");
        try { const r = fn(...args); sqlDb.exec("COMMIT"); persist(); return r; }
        catch (e) { try { sqlDb.exec("ROLLBACK"); } catch {} throw e; }
      };
    },
    raw: sqlDb,
  };
}

let resolveReady;
const ready = new Promise((r) => (resolveReady = r));
let wrapper = null;

(async () => {
  const SQL = await initSqlJs();
  let data = null;
  if (fs.existsSync(DB_PATH)) {
    try { data = new Uint8Array(fs.readFileSync(DB_PATH)); } catch {}
  }
  const sqlDb = data ? new SQL.Database(data) : new SQL.Database();
  sqlDb.run(SCHEMA);
  wrapper = buildWrapper(sqlDb);
  resolveReady(wrapper);
})();

module.exports = {
  ready,
  MODEL_PRICING,
  hashPassword,
  verifyPassword,
  // helper chờ ready rồi lấy wrapper
  async get() { return ready; },
};
