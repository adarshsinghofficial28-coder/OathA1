// ============================================================
// migrate.js  -  one-time import of existing JSON data into
// the new SQLite database (auth.db).
//
// Run:   node migrate.js
//
// Safe to run more than once - duplicate rows are skipped
// (INSERT OR IGNORE via the UNIQUE constraints).
// ============================================================

const fs = require('fs');
const path = require('path');
const db = require('./db');

function loadJSON(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(path.join(__dirname, file), 'utf8'));
  } catch {
    return fallback;
  }
}

const users = loadJSON('users.json', []);
const clients = loadJSON('clients.json', []);
const tokens = loadJSON('tokens.json', []);
const logins = loadJSON('logins.json', []);

let ok = { users: 0, clients: 0, tokens: 0, logins: 0 };
let skipped = { users: 0, clients: 0, tokens: 0, logins: 0 };

// users (username is UNIQUE)
for (const u of users) {
  try {
    db.insertUser(u.username, u.password);
    ok.users++;
  } catch (e) {
    if (String(e.message).includes('UNIQUE')) skipped.users++;
    else throw e;
  }
}

// clients (client_id is UNIQUE)
for (const c of clients) {
  try {
    db.insertClient(c);
    ok.clients++;
  } catch (e) {
    if (String(e.message).includes('UNIQUE')) skipped.clients++;
    else throw e;
  }
}

// tokens (access_token / refresh_token are UNIQUE)
for (const t of tokens) {
  try {
    db.insertToken(t);
    ok.tokens++;
  } catch (e) {
    if (String(e.message).includes('UNIQUE')) skipped.tokens++;
    else throw e;
  }
}

// logins (no unique constraint - always imported)
for (const l of logins) {
  db.insertLogin(l);
  ok.logins++;
}

console.log('==========================================');
console.log(' Migration finished.');
console.log(' Database file: ' + db.DB_FILE);
console.log('------------------------------------------');
console.log(' Table              inserted   skipped');
console.log(' users              ' + ok.users + '         ' + skipped.users);
console.log(' clients            ' + ok.clients + '         ' + skipped.clients);
console.log(' tokens             ' + ok.tokens + '         ' + skipped.tokens);
console.log(' logins             ' + ok.logins + '         ' + skipped.logins);
console.log('==========================================');
console.log(' Tip:  node db-query.js ".tables"   -> list tables');
console.log('       node db-query.js "SELECT * FROM users"');
