-- D1 schema cho aiapigiare gateway
CREATE TABLE IF NOT EXISTS kv (k TEXT PRIMARY KEY, v TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS users (id INTEGER PRIMARY KEY, email TEXT UNIQUE, name TEXT, password_hash TEXT, balance_vnd REAL DEFAULT 0, role TEXT DEFAULT 'user', default_model TEXT, status TEXT DEFAULT 'active', created_at TEXT, avatar TEXT);
CREATE TABLE IF NOT EXISTS api_keys (id INTEGER PRIMARY KEY, user_id INTEGER, name TEXT, key_value TEXT UNIQUE, status TEXT DEFAULT 'active', rpm_limit INTEGER DEFAULT 0, budget_limit_vnd REAL DEFAULT 0, expires_enabled INTEGER DEFAULT 0, expires_at TEXT, created_at TEXT);
CREATE TABLE IF NOT EXISTS logs (id INTEGER PRIMARY KEY, user_id INTEGER, api_key_id INTEGER, model TEXT, input_tokens INTEGER DEFAULT 0, output_tokens INTEGER DEFAULT 0, cache_tokens INTEGER DEFAULT 0, cost_vnd REAL DEFAULT 0, status INTEGER, ttft_ms INTEGER DEFAULT 0, created_at TEXT);
CREATE TABLE IF NOT EXISTS txs (id INTEGER PRIMARY KEY, tx_ref TEXT UNIQUE, user_id INTEGER, amount_vnd REAL, description TEXT, created_at TEXT, source TEXT);
CREATE TABLE IF NOT EXISTS sessions (id INTEGER PRIMARY KEY, user_id INTEGER, jti TEXT, user_agent TEXT, ip TEXT, created_at TEXT, expires_at TEXT);
CREATE TABLE IF NOT EXISTS models (id TEXT PRIMARY KEY, name TEXT, type TEXT, input_cost_usd REAL, output_cost_usd REAL, cache_cost_usd REAL, active INTEGER DEFAULT 1, price_version INTEGER, seen INTEGER DEFAULT 0, ctx INTEGER, max_out INTEGER, variant TEXT, provider TEXT, tag TEXT, description TEXT, sort_order INTEGER DEFAULT 0, raw TEXT);
CREATE INDEX IF NOT EXISTS idx_logs_user ON logs(user_id, created_at);
CREATE INDEX IF NOT EXISTS idx_logs_created ON logs(created_at);
CREATE INDEX IF NOT EXISTS idx_txs_user ON txs(user_id);
CREATE INDEX IF NOT EXISTS idx_keys_user ON api_keys(user_id);
