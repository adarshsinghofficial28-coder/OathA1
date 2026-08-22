// ============================================================
// SQLite database module (auth.db)
// ------------------------------------------------------------
// Uses Node.js's BUILT-IN sqlite module (node:sqlite) - no npm
// package needed. Node >= 22.5 required (you have 24.x). 
//
// All persistent data that used to live in users.json /
// clients.json / tokens.json / logins.json now lives here.
//
// The .db file is created automatically the first time this
// module is required.
// ============================================================

const { DatabaseSync } = require('node:sqlite');
const path = require('path');

// The database file lives right next to this file.
// Override with env var DB_FILE if you ever need it elsewhere.
const DB_FILE = process.env.DB_FILE || path.join(__dirname, 'auth.db');

// Open (or create) the SQLite database. All methods are
// SYNCHRONOUS, which matches the rest of this codebase.
const db = new DatabaseSync(DB_FILE);

// WAL journal = safer + faster; foreign keys enforced.
db.exec('PRAGMA journal_mode = WAL;');
db.exec('PRAGMA foreign_keys = ON;');

// ---------------------- Schema ----------------------
db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    username   TEXT UNIQUE NOT NULL,
    password   TEXT NOT NULL,            -- bcrypt hash
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS clients (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    client_id     TEXT UNIQUE NOT NULL,
    client_secret TEXT NOT NULL DEFAULT '',
    name          TEXT NOT NULL,
    redirect_uri  TEXT NOT NULL,
    owner         TEXT NOT NULL,
    public        INTEGER NOT NULL DEFAULT 0,  -- 0/1 (public clients use PKCE)
    created_at    TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS tokens (
    id                INTEGER PRIMARY KEY AUTOINCREMENT,
    access_token      TEXT UNIQUE NOT NULL,
    refresh_token     TEXT UNIQUE NOT NULL,
    client_id         TEXT NOT NULL,
    username          TEXT NOT NULL,
    issued_at         INTEGER NOT NULL,          -- epoch ms
    access_expires_at INTEGER NOT NULL,
    refresh_expires_at INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS logins (
    id        INTEGER PRIMARY KEY AUTOINCREMENT,
    client_id TEXT NOT NULL,
    app       TEXT,
    owner     TEXT,
    username  TEXT NOT NULL,
    ip        TEXT,
    at        TEXT NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_clients_owner      ON clients(owner);
  CREATE INDEX IF NOT EXISTS idx_tokens_access      ON tokens(access_token);
  CREATE INDEX IF NOT EXISTS idx_tokens_refresh     ON tokens(refresh_token);
  CREATE INDEX IF NOT EXISTS idx_logins_client_id   ON logins(client_id);
`);

// ---------------------- users ----------------------
function getUsers() {
  return db.prepare('SELECT * FROM users ORDER BY id').all();
}

function getUserByUsername(username) {
  return db.prepare('SELECT * FROM users WHERE username = ?').get(username);
}

function insertUser(username, passwordHash) {
  db.prepare('INSERT INTO users (username, password) VALUES (?, ?)').run(username, passwordHash);
}

// ---------------------- clients ----------------------
function getClients() {
  return db.prepare('SELECT * FROM clients ORDER BY id').all();
}

function getClientById(clientId) {
  return db.prepare('SELECT * FROM clients WHERE client_id = ?').get(clientId);
}

function getClientsByOwner(owner) {
  return db.prepare('SELECT * FROM clients WHERE owner = ? ORDER BY id').all(owner);
}

function insertClient(c) {
  db.prepare(`
    INSERT INTO clients (client_id, client_secret, name, redirect_uri, owner, public, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(
    c.client_id,
    c.client_secret || '',
    c.name,
    c.redirect_uri,
    c.owner,
    c.public ? 1 : 0,
    c.created_at
  );
}

// ---------------------- tokens ----------------------
function getTokens() {
  return db.prepare('SELECT * FROM tokens ORDER BY id').all();
}

function insertToken(t) {
  db.prepare(`
    INSERT INTO tokens
      (access_token, refresh_token, client_id, username, issued_at, access_expires_at, refresh_expires_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(
    t.access_token,
    t.refresh_token,
    t.client_id,
    t.username,
    t.issued_at,
    t.access_expires_at,
    t.refresh_expires_at
  );
}

function findTokenByAccess(accessToken) {
  return db.prepare('SELECT * FROM tokens WHERE access_token = ?').get(accessToken);
}

function findTokenByRefresh(refreshToken) {
  return db.prepare('SELECT * FROM tokens WHERE refresh_token = ?').get(refreshToken);
}

function updateTokenByRefresh(refreshToken, t) {
  db.prepare(`
    UPDATE tokens
       SET access_token = ?, refresh_token = ?, issued_at = ?, access_expires_at = ?
     WHERE refresh_token = ?
  `).run(
    t.access_token,
    t.refresh_token,
    t.issued_at,
    t.access_expires_at,
    refreshToken
  );
}

function updatePassword(username, passwordHash) {
  db.prepare('UPDATE users SET password = ? WHERE username = ?').run(passwordHash, username);
}

// ---------------------- logins (audit log) ----------------------
function getLogins() {
  return db.prepare('SELECT * FROM logins ORDER BY id').all();
}

function insertLogin(l) {
  db.prepare(`
    INSERT INTO logins (client_id, app, owner, username, ip, at)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(l.client_id, l.app, l.owner, l.username, l.ip, l.at);
}

function countLoginsByClientId(clientId) {
  const row = db.prepare('SELECT COUNT(*) AS n FROM logins WHERE client_id = ?').get(clientId);
  return row.n;
}

function getLoginsByClientIds(clientIds) {
  if (!clientIds || clientIds.length === 0) return [];
  const placeholders = clientIds.map(() => '?').join(',');
  return db.prepare(
    `SELECT * FROM logins WHERE client_id IN (${placeholders}) ORDER BY id`
  ).all(...clientIds);
}

module.exports = {
  DB_FILE,
  db,
  // users
  getUsers,
  getUserByUsername,
  insertUser,
  updatePassword,
  // clients
  getClients,
  getClientById,
  getClientsByOwner,
  insertClient,
  // tokens
  getTokens,
  insertToken,
  findTokenByAccess,
  findTokenByRefresh,
  updateTokenByRefresh,
  // logins
  getLogins,
  insertLogin,
  countLoginsByClientId,
  getLoginsByClientIds
};

