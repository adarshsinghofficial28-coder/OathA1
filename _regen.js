// Generates the calculator integration app.js using the REAL buildRemoteApp
// + buildCalcHtml + portFromUrl functions from oauth.js (no edits to oauth.js).
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const code = fs.readFileSync(path.join(__dirname, 'oauth.js'), 'utf8');
// slice ONLY the builder functions: buildCalcHtml + buildRemoteApp + buildReadme.
const from = code.indexOf('function buildCalcHtml');
const to = code.indexOf('function buildReadme');
if (from === -1 || to === -1) {
  throw new Error('could not locate builder functions');
}
const blob = code.slice(from, to);

// pass portFromUrl as a stub: it is called inside buildRemoteApp.
const stubPortFromUrl = (uri) => {
  try {
    const u = new URL(uri);
    return String(u.port || (u.protocol === 'https:' ? '443' : '80'));
  } catch (e) {
    return '4000';
  }
};
const wrapped = blob + '\n;return { buildRemoteApp: buildRemoteApp, buildCalcHtml: buildCalcHtml };';
const factory = new Function('crypto', 'path', 'fs', 'JSON', 'URL', 'portFromUrl', wrapped);
const api = factory(crypto, path, fs, JSON, URL, stubPortFromUrl);

const client = JSON.parse(fs.readFileSync(path.join(__dirname, 'clients.json'), 'utf8'))
  .find((c) => c.client_id === 'app_683fa9630c20b44f89e79df3');
if (!client) throw new Error('calculator client not found in clients.json');

const appjs = api.buildRemoteApp(client, 'http://localhost:3000');
const out = path.join('c:/Users/adarsh singh/Desktop/New folder (2)/app.js');
fs.writeFileSync(out, appjs);
// syntax-check the generated file
new Function(appjs);
console.log('Regenerated', out, 'len=', appjs.length);
console.log('client_id=', client.client_id, 'public=', client.public, 'redirect=', client.redirect_uri);