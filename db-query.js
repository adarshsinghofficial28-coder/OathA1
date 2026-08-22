// ============================================================
// db-query.js  -  simple SQLite query helper.
//
// Examples:
//   node db-query.js ".tables"                    -> list tables
//   node db-query.js "SELECT * FROM users"
//   node db-query.js "SELECT * FROM clients"
//   node db-query.js "SELECT * FROM logins ORDER BY id DESC LIMIT 10"
//   node db-query.js "SELECT COUNT(*) AS n FROM tokens"
//
// Connects to the SAME database the auth server uses: auth.db
// ============================================================

const { DatabaseSync } = require('node:sqlite');
const path = require('path');

const DB_FILE = path.join(__dirname, 'auth.db');
const db = new DatabaseSync(DB_FILE);

const input = (process.argv[2] || '.tables').trim();

try {
  if (input === '.tables') {
    const rows = db
      .prepare("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name")
      .all();
    if (!rows.length) {
      console.log('(no tables yet)');
    } else {
      console.table(rows);
    }
  } else if (input === '.schema') {
    const rows = db
      .prepare("SELECT name, sql FROM sqlite_master WHERE type='table' ORDER BY name")
      .all();
    for (const r of rows) {
      console.log('--- ' + r.name + ' ---');
      console.log(r.sql);
      console.log();
    }
  } else {
    const rows = db.prepare(input).all();
    console.table(rows);
  }
} catch (e) {
  console.error('Query failed: ' + e.message);
  process.exit(1);
}
