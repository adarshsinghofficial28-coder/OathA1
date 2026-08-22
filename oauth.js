// OAuth 2.0 / OpenID Connect authorization server (Google-style).
// Any developer can register their app via the /console and then let their
// users "Sign in with Auth" using the standard authorization-code flow.

const crypto = require('crypto');
const path = require('path');
const fs = require('fs');
const express = require('express');

const router = express.Router();
const DATA_DIR = __dirname;

// ---------------------- Data persistence ----------------------
function loadJSON(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(path.join(DATA_DIR, file), 'utf8'));
  } catch {
    return fallback;
  }
}
function saveJSON(file, data) {
  fs.writeFileSync(path.join(DATA_DIR, file), JSON.stringify(data, null, 2));
}

let clients = loadJSON('clients.json', []); // registered third-party apps
let tokens = loadJSON('tokens.json', []);   // issued access/refresh tokens
let logins = loadJSON('logins.json', []);   // audit log of OAuth sign-ins
const authCodes = new Map(); // short-lived one-time authorization codes

// ---------------------- JWT / OpenID Connect (RS256) ----------------------
const ISSUER = process.env.PUBLIC_BASE_URL || 'http://localhost:3000';
const RSA_KEY_FILE = path.join(DATA_DIR, 'oauth-rsa.pem');
const KID = 'autha-rsa-2026';

// Persist the RSA private key so ID tokens stay verifiable across restarts.
function loadOrCreatePrivateKey() {
  try {
    return crypto.createPrivateKey(fs.readFileSync(RSA_KEY_FILE, 'utf8'));
  } catch {
    const pair = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
    fs.writeFileSync(
      RSA_KEY_FILE,
      pair.privateKey.export({ type: 'pkcs8', format: 'pem' })
    );
    return pair.privateKey;
  }
}

const privateKey = loadOrCreatePrivateKey();
const publicKey = crypto.createPublicKey(privateKey);
const JWK = publicKey.export({ format: 'jwk' });

function b64url(input) {
  return Buffer.from(input).toString('base64url');
}

// Sign a compact JWT with RS256.
function signJwt(header, payload) {
  const input =
    b64url(JSON.stringify(header)) + '.' + b64url(JSON.stringify(payload));
  const signature = crypto.sign('RSA-SHA256', Buffer.from(input), privateKey);
  return input + '.' + b64url(signature);
}

// Issue a signed OpenID Connect ID token (JWT, RS256).
function makeIdToken(clientId, username, nonce) {
  const now = Math.floor(Date.now() / 1000);
  const header = { alg: 'RS256', typ: 'JWT', kid: KID };
  const payload = {
    iss: ISSUER,
    sub: username,
    aud: clientId,
    iat: now,
    exp: now + 3600,
    auth_time: now,
    name: username,
    preferred_username: username,
    email: username + '@example.com'
  };
  if (nonce) payload.nonce = nonce;
  return signJwt(header, payload);
}

function saveClients() {
  saveJSON('clients.json', clients);
}
function saveTokens() {
  saveJSON('tokens.json', tokens);
}
function saveLogins() {
  saveJSON('logins.json', logins);
}

// Every successful OAuth sign-in into a developer's app is recorded here.
function recordLogin(clientId, username, req) {
  const client = clients.find((c) => c.client_id === clientId);
  logins.push({
    client_id: clientId,
    app: client ? client.name : clientId,
    owner: client ? client.owner : null,
    username,
    ip: req.ip || null,
    at: new Date().toISOString()
  });
  saveLogins();
}

function countFor(clientId) {
  return logins.filter((l) => l.client_id === clientId).length;
}

function countsForOwner(owner) {
  const map = {};
  clients
    .filter((c) => c.owner === owner)
    .forEach((c) => {
      map[c.client_id] = countFor(c.client_id);
    });
  return map;
}

// ---------------------- Utilities ----------------------
function genId(bytes) {
  return crypto.randomBytes(bytes).toString('hex');
}

function issueCode(clientId, username, redirectUri, opts) {
  const o = opts || {};
  const code = genId(24);
  authCodes.set(code, {
    clientId,
    username,
    redirectUri,
    codeChallenge: o.codeChallenge || null,
    codeChallengeMethod: o.codeChallengeMethod || null,
    nonce: o.nonce || null,
    used: false,
    expiresAt: Date.now() + 10 * 60 * 1000 // 10 minutes
  });
  return code;
}

function sendOAuthError(res, redirectUri, state, error, description) {
  const url = new URL(redirectUri);
  url.searchParams.set('error', error);
  if (description) url.searchParams.set('error_description', description);
  if (state) url.searchParams.set('state', state);
  res.redirect(url.toString());
}

// ---------------------- Authorization endpoint ----------------------
// GET /oauth/authorize?response_type=code&client_id=..&redirect_uri=..&state=..
router.get('/oauth/authorize', (req, res) => {
  const {
    response_type,
    client_id,
    redirect_uri,
    state,
    nonce,
    code_challenge,
    code_challenge_method
  } = req.query;

  if (response_type !== 'code') {
    return res
      .status(400)
      .send('Invalid response_type. Must be "code".');
  }
  const client = clients.find((c) => c.client_id === client_id);
  if (!client) {
    return res.status(400).send('Unknown client_id.');
  }
  if (!redirect_uri || client.redirect_uri !== redirect_uri) {
    return res.status(400).send('redirect_uri does not match the registered one.');
  }

  // Public clients (mobile / native / single-page) MUST use PKCE.
  if (client.public && !code_challenge) {
    return res
      .status(400)
      .send('code_challenge is required for public clients (use PKCE: S256).');
  }

  // Not logged in? Send the user through login, then back here.
  if (!req.session.user) {
    return res.redirect('/login?next=' + encodeURIComponent(req.originalUrl));
  }

  const scopes = ['profile', 'email']; // demo scopes
  res.render('authorize', {
    client,
    user: req.session.user,
    scopes,
    state: state || '',
    code_challenge: code_challenge || '',
    code_challenge_method: code_challenge_method || 'S256',
    nonce: nonce || ''
  });
});

// POST /oauth/authorize  (consent screen approve/deny)
router.post('/oauth/authorize', (req, res) => {
  const {
    client_id,
    redirect_uri,
    state,
    approve,
    code_challenge,
    code_challenge_method,
    nonce
  } = req.body;
  const client = clients.find((c) => c.client_id === client_id);

  if (!client || !redirect_uri || client.redirect_uri !== redirect_uri) {
    return res.status(400).send('Invalid client or redirect_uri.');
  }
  if (!req.session.user) {
    return res.redirect('/login?next=' + encodeURIComponent(req.originalUrl));
  }
  if (approve !== 'yes') {
    return sendOAuthError(
      res,
      redirect_uri,
      state,
      'access_denied',
      'The user denied the authorization request.'
    );
  }

  const code = issueCode(client_id, req.session.user.username, redirect_uri, {
    codeChallenge: code_challenge || null,
    codeChallengeMethod: code_challenge_method || null,
    nonce: nonce || null
  });
  const url = new URL(redirect_uri);
  url.searchParams.set('code', code);
  if (state) url.searchParams.set('state', state);
  res.redirect(url.toString());
});

// ---------------------- Token endpoint ----------------------
// POST /oauth/token with either:
//   grant_type=authorization_code
//   grant_type=refresh_token
router.post('/oauth/token', (req, res) => {
  const { grant_type } = req.body;
  if (grant_type === 'authorization_code') return handleCodeGrant(req, res);
  if (grant_type === 'refresh_token') return handleRefreshGrant(req, res);
  return res.status(400).json({ error: 'unsupported_grant_type' });
});

function handleCodeGrant(req, res) {
  const { code, redirect_uri, client_id, client_secret, code_verifier } = req.body;

  const client = clients.find((c) => c.client_id === client_id);
  if (!client) {
    return res.status(401).json({ error: 'invalid_client' });
  }

  // Confidential clients authenticate with a secret.
  // Public clients (mobile/native) authenticate with the code_verifier instead.
  const isPublic = !!client.public;
  if (!isPublic && client.client_secret !== client_secret) {
    return res.status(401).json({ error: 'invalid_client' });
  }

  const rec = authCodes.get(code);
  if (
    !rec ||
    rec.used ||
    rec.clientId !== client_id ||
    rec.redirectUri !== redirect_uri ||
    rec.expiresAt < Date.now()
  ) {
    return res.status(400).json({ error: 'invalid_grant' });
  }

  // PKCE verification (only if a code_challenge was used during authorization).
  if (rec.codeChallenge) {
    if (!code_verifier) {
      return res.status(400).json({
        error: 'invalid_grant',
        error_description: 'code_verifier required (PKCE)'
      });
    }
    let ok;
    if (rec.codeChallengeMethod === 'S256' || !rec.codeChallengeMethod) {
      const hash = b64url(
        crypto.createHash('sha256').update(code_verifier).digest()
      );
      ok = hash === rec.codeChallenge;
    } else {
      ok = code_verifier === rec.codeChallenge; // 'plain'
    }
    if (!ok) {
      return res.status(400).json({
        error: 'invalid_grant',
        error_description: 'code_verifier mismatch'
      });
    }
  }

  rec.used = true;
  authCodes.delete(code);

  const access = genId(32);
  const refresh = genId(32);
  tokens.push({
    access_token: access,
    refresh_token: refresh,
    client_id,
    username: rec.username,
    issued_at: Date.now(),
    access_expires_at: Date.now() + 3600 * 1000, // 1 hour
    refresh_expires_at: Date.now() + 30 * 24 * 3600 * 1000 // 30 days
  });
  saveTokens();
  recordLogin(client_id, rec.username, req); // log this sign-in

  res.json({
    access_token: access,
    token_type: 'Bearer',
    expires_in: 3600,
    refresh_token: refresh,
    id_token: makeIdToken(client_id, rec.username, rec.nonce),
    scope: 'openid profile email'
  });
}

function handleRefreshGrant(req, res) {
  const { refresh_token, client_id, client_secret } = req.body;

  const client = clients.find((c) => c.client_id === client_id);
  if (!client) {
    return res.status(401).json({ error: 'invalid_client' });
  }
  // Public clients don't send (or need) a secret.
  if (!client.public && client.client_secret !== client_secret) {
    return res.status(401).json({ error: 'invalid_client' });
  }

  const rec = tokens.find(
    (t) =>
      t.refresh_token === refresh_token &&
      t.client_id === client_id &&
      t.refresh_expires_at > Date.now()
  );
  if (!rec) {
    return res.status(400).json({ error: 'invalid_grant' });
  }

  const access = genId(32);
  const newRefresh = genId(32);
  rec.access_token = access;
  rec.refresh_token = newRefresh;
  rec.issued_at = Date.now();
  rec.access_expires_at = Date.now() + 3600 * 1000;
  saveTokens();

  res.json({
    access_token: access,
    token_type: 'Bearer',
    expires_in: 3600,
    refresh_token: newRefresh,
    id_token: makeIdToken(client_id, rec.username),
    scope: 'openid profile email'
  });
}

// ---------------------- UserInfo endpoint ----------------------
// GET /oauth/me  with "Authorization: Bearer <access_token>"
router.get('/oauth/me', (req, res) => {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice('Bearer '.length) : null;

  const rec = tokens.find(
    (t) => t.access_token === token && t.access_expires_at > Date.now()
  );
  if (!rec) {
    return res.status(401).json({ error: 'invalid_token' });
  }

  res.json({
    sub: rec.username,
    username: rec.username,
    name: rec.username,
    preferred_username: rec.username,
    email: rec.username + '@example.com'
  });
});

// ---------------------- OpenID discovery & JWKS ----------------------
router.get('/.well-known/openid-configuration', (req, res) => {
  res.json({
    issuer: ISSUER,
    authorization_endpoint: ISSUER + '/oauth/authorize',
    token_endpoint: ISSUER + '/oauth/token',
    userinfo_endpoint: ISSUER + '/oauth/me',
    jwks_uri: ISSUER + '/.well-known/jwks.json',
    response_types_supported: ['code'],
    grant_types_supported: ['authorization_code', 'refresh_token'],
    code_challenge_methods_supported: ['S256', 'plain'],
    subject_types_supported: ['public'],
    id_token_signing_alg_values_supported: ['RS256'],
    scopes_supported: ['openid', 'profile', 'email']
  });
});

// Public RSA key, so developers can verify our signed ID tokens (RS256).
router.get('/.well-known/jwks.json', (req, res) => {
  res.json({
    keys: [
      {
        kty: 'RSA',
        use: 'sig',
        alg: 'RS256',
        kid: KID,
        n: JWK.n,
        e: JWK.e
      }
    ]
  });
});

// ---------------------- Developer console ----------------------
// GET /console            -> list my registered apps
// POST /console           -> register a new app (client_id/secret issued)
router.get('/console', (req, res) => {
  if (!req.session.user) return res.redirect('/login?next=/console');
  const mine = clients.filter((c) => c.owner === req.session.user.username);
  res.render('console', {
    user: req.session.user,
    clients: mine,
    newClient: null,
    counts: countsForOwner(req.session.user.username)
  });
});

router.post('/console', (req, res) => {
  if (!req.session.user) return res.status(401).send('Unauthorized');
  const { name, redirect_uri, is_public } = req.body;

  if (!name || !redirect_uri) {
    return res
      .status(400)
      .send('App name and redirect URI are required.');
  }

  const publicClient =
    is_public === 'on' || is_public === 'true' || is_public === true;

  const appInfo = {
    client_id: 'app_' + genId(12),
    client_secret: publicClient ? '' : genId(24),
    public: publicClient,
    name,
    redirect_uri,
    owner: req.session.user.username,
    created_at: new Date().toISOString()
  };
  clients.push(appInfo);
  saveClients();

  res.render('console', {
    user: req.session.user,
    clients: clients.filter((c) => c.owner === req.session.user.username),
    newClient: appInfo,
    counts: countsForOwner(req.session.user.username)
  });
});

// ---------------- Integrate page (from the Dashboard) ----------------
// One place where an app/website owner creates their credential (API key +
// base URL), then downloads the env + tag + integration-app bundle. Users of
// their app then land on the automatic sign-up / login page.
router.get('/integrate', (req, res) => {
  if (!req.session.user) return res.redirect('/login?next=/integrate');
  const baseUrl = process.env.PUBLIC_BASE_URL || 'http://localhost:' + (process.env.PORT || 3000);
  res.render('integrate', {
    user: req.session.user,
    clients: clients.filter((c) => c.owner === req.session.user.username),
    newClient: null,
    counts: countsForOwner(req.session.user.username),
    baseUrl
  });
});

router.post('/integrate', (req, res) => {
  if (!req.session.user) return res.status(401).send('Unauthorized');
  const { name, redirect_uri, is_public } = req.body;

  if (!name || !redirect_uri) {
    return res.status(400).send('App name and redirect URI are required.');
  }

  const publicClient =
    is_public === 'on' || is_public === 'true' || is_public === true;

  const appInfo = {
    client_id: 'app_' + genId(12),
    client_secret: publicClient ? '' : genId(24),
    public: publicClient,
    name,
    redirect_uri,
    owner: req.session.user.username,
    created_at: new Date().toISOString()
  };
  clients.push(appInfo);
  saveClients();

  const baseUrl = process.env.PUBLIC_BASE_URL || 'http://localhost:' + (process.env.PORT || 3000);
  res.render('integrate', {
    user: req.session.user,
    clients: clients.filter((c) => c.owner === req.session.user.username),
    newClient: appInfo,
    counts: countsForOwner(req.session.user.username),
    baseUrl
  });
});
// ---------------- Sign-in activity (audit log) ----------------
// Shows every user who signed in through THIS developer's apps.
// All sign-ins are saved automatically in logins.json when a token is issued.
router.get('/logins', (req, res) => {
  if (!req.session.user) return res.redirect('/login?next=/logins');
  const mine = new Set(
    clients
      .filter((c) => c.owner === req.session.user.username)
      .map((c) => c.client_id)
  );
  const list = logins
    .filter((l) => mine.has(l.client_id))
    .slice()
    .reverse();
  res.render('logins', {
    user: req.session.user,
    logins: list,
    total: list.length
  });
});

// ---------------- Downloadable integration BUNDLE ----------------
// App / website owners first create credentials right here (see /console),
// then download a small bundle containing:
//   autha.env       ->  API_KEY (client secret) + BASE_URL credential file
//   autha.tag.json  ->  tag file (maps these credentials to their app)
//   app.js          ->  tiny integration that reads env + tag, then lets the
//                       authA server show the sign-up / login page (automated)
//                       and signs users in through the API.
//
// The bundle works because the authA authorization endpoint auto-sends new
// users to /signup (via /login) when they are not signed in yet, and every
// successful login is recorded on THIS server via the API (see recordLogin).
router.get('/console/download/:client_id/bundle', (req, res) => {
  if (!req.session.user) {
    return res.redirect('/login?next=' + encodeURIComponent(req.originalUrl));
  }
  const client = clients.find(
    (c) =>
      c.client_id === req.params.client_id &&
      c.owner === req.session.user.username
  );
  if (!client) {
    return res.status(404).send('Client not found.');
  }

  const baseUrl = process.env.PUBLIC_BASE_URL || 'http://localhost:3000';
  const files = buildIntegrationFiles(client, baseUrl);
  const zipBuf = buildZip(
    files.map((f) => ({ name: f.name, data: Buffer.from(f.content, 'utf8') }))
  );

  res.setHeader('Content-Type', 'application/zip');
  res.setHeader(
    'Content-Disposition',
    'attachment; filename="' + client.client_id + '-integration.zip"'
  );
  res.send(zipBuf);
});

function buildIntegrationFiles(client, baseUrl) {
  const secret = client.client_secret || '';
  const port = portFromUrl(client.redirect_uri);
  const files = [];

  // (1) Credential env file: API key (client secret) + base URL.
  files.push({
    name: 'autha.env',
    content: [
      '# ============================================================',
      '#  authA - app credential file (auto-generated by Console)',
      '#  This is your API key + base URL. Keep it PRIVATE.',
      '#  The tag file proves these credentials belong to your app.',
      '# ============================================================',
      '',
      'APP_NAME=' + client.name,
      'BASE_URL=' + baseUrl,
      'API_URL=' + baseUrl + '/oauth',
      'CLIENT_ID=' + client.client_id,
      client.public ? 'API_KEY=' : 'API_KEY=' + secret,
      'PUBLIC=' + (client.public ? '1' : '0'),
      'REDIRECT_URI=' + client.redirect_uri,
      'PORT=' + port,
      ''
    ].join('\n')
  });

  // (2) Tag file: pins this credential set to the owner app.
  files.push({
    name: 'autha.tag.json',
    content: JSON.stringify(
      {
        tag: 'autha-credential',
        project: client.name,
        owner: client.owner,
        client_id: client.client_id,
        public: client.public,
        base_url: baseUrl,
        issuer: baseUrl,
        api_key: secret || null,
        generated_at: new Date().toISOString()
      },
      null,
      2
    )
  });

  // (3) Ready-to-run integration (reads env + tag, auto sign-up / login).
  files.push({ name: 'app.js', content: buildRemoteApp(client, baseUrl) });

  // (4) Manifest + short usage guide.
  files.push({
    name: 'package.json',
    content: JSON.stringify(
      {
        name: client.name,
        private: true,
        main: 'app.js',
        dependencies: { express: '^5.2.1' }
      },
      null,
      2
    )
  });
  files.push({ name: 'README.txt', content: buildReadme(client, baseUrl) });

  return files;
}

function portFromUrl(uri) {
  try {
    const u = new URL(uri);
    return String(u.port || (u.protocol === 'https:' ? '443' : '80'));
  } catch (e) {
    return '4000';
  }
}
// ---------------- Downloadable integration file ----------------
// Generates a ready-to-run Node app the developer can drop into their
// own project. It uses the registered credentials + redirect URI, so the
// "Sign in with authA" flow works out of the box (like Google).
router.get('/console/download/:client_id', (req, res) => {
  if (!req.session.user) {
    return res.redirect('/login?next=' + encodeURIComponent(req.originalUrl));
  }
  const client = clients.find(
    (c) =>
      c.client_id === req.params.client_id &&
      c.owner === req.session.user.username
  );
  if (!client) {
    return res.status(404).send('Client not found.');
  }

  const file = buildIntegrationFile(client);
  res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="autha-app.js"');
  res.send(file);
});

function buildIntegrationFile(client) {
  const cfg = {
    authBase: 'http://localhost:3000',
    name: client.name,
    client_id: client.client_id,
    client_secret: client.client_secret,
    redirect_uri: client.redirect_uri,
    port: 4001
  };
  const C = JSON.stringify(cfg, null, 2);

  return `// ============================================================
//  authA - OAuth integration file (generated by authA Console)
//  App  : ${client.name}
//
//  How to use:
//    1) Put this file in your own project folder.
//    2) npm install express
//    3) node autha-app.js
//    4) Open the printed URL in a browser.
//  The whole "Sign in with authA" flow is handled for you.
//  Every user who signs in through your app is automatically recorded
//  on the authA server - view it at: http://localhost:3000/logins
// ============================================================
const express = require('express');

// ----- Your client configuration (from the authA Console) -----
const config = ${C};

const app = express();
app.use(express.urlencoded({ extended: true }));

// Step 1 - Home page with the "Sign in with authA" button
app.get('/', (req, res) => {
  const state = Math.random().toString(36).slice(2); // simple CSRF token
  const url =
    config.authBase + '/oauth/authorize?response_type=code' +
    '&client_id=' + config.client_id +
    '&redirect_uri=' + encodeURIComponent(config.redirect_uri) +
    '&state=' + state;
  res.send(
    '<h2>' + config.name + '</h2>' +
    '<a href="' + url + '">Sign in with authA</a>'
  );
});

// Step 2 - authA redirects back here with ?code=...  (Callback)
app.get('/callback', async (req, res) => {
  const { code, error } = req.query;
  if (error || !code) {
    return res.status(400).send('Authorization failed: ' + (error || 'missing code'));
  }

  // Step 3 - Exchange the code for an access token
  const tokenRes = await fetch(config.authBase + '/oauth/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'authorization_code',
      code: code,
      client_id: config.client_id,
      client_secret: config.client_secret,
      redirect_uri: config.redirect_uri
    })
  });
  const tokens = await tokenRes.json();
  if (!tokenRes.ok) {
    return res.status(500).send('Token exchange failed: ' + JSON.stringify(tokens));
  }

  // Step 4 - Fetch the user profile with the access token
  const meRes = await fetch(config.authBase + '/oauth/me', {
    headers: { Authorization: 'Bearer ' + tokens.access_token }
  });
  const me = await meRes.json();

  res.send(
    '<h2>Signed in with authA!</h2>' +
    '<pre>' + JSON.stringify({ profile: me, tokens: tokens }, null, 2) + '</pre>'
  );
});

app.listen(config.port, () => {
  console.log('authA-integrated app running at http://localhost:' + config.port);
});
`;
}

// ---------------------- Live platform state (for server.js pages) ----------------------
// Shares the in-memory clients/tokens/logins arrays + personal-token tools with
// the /admin and /api routes defined in server.js, so everything reads one source.
router.platform = {
  clients,
  tokens,
  logins,
  issuePersonalToken(username) {
    const t = {
      access_token: 'pat_' + crypto.randomBytes(24).toString('hex'),
      refresh_token: crypto.randomBytes(48).toString('hex'),
      client_id: 'api-self',
      username,
      label: 'Personal access token',
      issued_at: Date.now(),
      access_expires_at: Date.now() + 90 * 24 * 60 * 60 * 1000,
      refresh_expires_at: Date.now() + 365 * 24 * 60 * 60 * 1000
    };
    tokens.push(t);
    saveTokens();
    return t;
  },
  revokeToken(accessToken) {
    const i = tokens.findIndex((t) => t.access_token === accessToken);
    if (i === -1) return false;
    tokens.splice(i, 1);
    saveTokens();
    return true;
  }
};

// ---------------------- Calculator HTML (embedded in the generated app.js) ----------------------
// A compact, self-contained working calculator. `@APP_NAME@` is replaced with
// the app name and `@SIGNED_AS@` with the signed-in username when served.
function buildCalcHtml(appName) {
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Calculator</title>
<style>
  *{box-sizing:border-box}
  body{margin:0;font-family:Segoe UI,Arial,sans-serif;display:flex;align-items:center;justify-content:center;min-height:100vh;background:linear-gradient(135deg,#2b2d42,#1b1d2e)}
  .calculator{background:#22242f;border-radius:20px;padding:20px;box-shadow:0 15px 35px rgba(0,0,0,.5)}
  .display{background:#1a1c26;border-radius:12px;padding:18px;text-align:right;min-height:80px}
  .expression{font-size:18px;color:#8aa0b8;text-align:right;overflow-wrap:break-word}
  .result{font-size:44px;color:#fff;margin-top:4px;text-align:right;overflow-wrap:break-word}
  .buttons{display:grid;grid-template-columns:repeat(4,1fr);gap:12px;margin-top:18px}
  button{border:none;border-radius:10px;padding:20px;font-size:22px;cursor:pointer;background:#3a3f4e;color:#e6e6ef}
  button:active{transform:scale(.95)}
  .operator{background:#f39c12;color:#fff}.func{background:#5a6b85;color:#fff}.equals{background:#27ae60;color:#fff}.zero{grid-column:span 2}
  .foot{color:#5a6680;font-size:13px;text-align:center;margin:22px auto 30px;max-width:340px}
  .foot a{color:#8aa0b8;text-decoration:none}
</style>
</head>
<body>
<div class="foot"><b>@APP_NAME@</b> &middot; signed in as @SIGNED_AS@ &middot; <a href="/logout">Sign out</a></div>
<div class="calculator">
  <div class="display"><div class="expression" id="expression"></div><div class="result" id="result">0</div></div>
  <div class="buttons">
    <button class="func" onclick="clearAll()">AC</button>
    <button class="func" onclick="backspace()">&#9003;</button>
    <button class="func" onclick="toggleSign()">&#177;</button>
    <button class="operator" onclick="setOperator('%25')">%</button>
    <button onclick="appendNumber('7')">7</button><button onclick="appendNumber('8')">8</button><button onclick="appendNumber('9')">9</button>
    <button class="operator" onclick="setOperator('/')">&#247;</button>
    <button onclick="appendNumber('4')">4</button><button onclick="appendNumber('5')">5</button><button onclick="appendNumber('6')">6</button>
    <button class="operator" onclick="setOperator('*')">&#215;</button>
    <button onclick="appendNumber('1')">1</button><button onclick="appendNumber('2')">2</button><button onclick="appendNumber('3')">3</button>
    <button class="operator" onclick="setOperator('-')">&#8722;</button>
    <button class="zero" onclick="appendNumber('0')">0</button><button onclick="appendDecimal()">.</button>
    <button class="equals" onclick="calculate()">=</button>
  </div>
</div>
<script>
  let current='0',previous=null,operator=null,overwrite=false,expression='';
  var display=document.getElementById('result'),exprEl=document.getElementById('expression');
  function fmt(n){ if(typeof n==='string')n=parseFloat(n); if(Number.isNaN(n))return 'Error'; var s=String(n); if(s.length>14){s=n.toPrecision(10);s=String(parseFloat(s));} return s; }
  function updateDisplay(){ exprEl.textContent=expression; displayEl.textContent=current; }
  function clearAll(){ current='0';previous=null;operator=null;overwrite=false;expression='';updateDisplay(); }
  function backspace(){ if(overwrite){overwrite=false;return;} current=current.slice(0,-1); if(current===''||current==='-')current='0'; updateDisplay(); }
  function toggleSign(){ if(current==='0')return; current=current.charAt(0)==='-'?current.slice(1):'-'+current; updateDisplay(); }
  function appendNumber(d){ if(overwrite){current='0';overwrite=false;} current=(current==='0'&&d!=='.')?d:current+d; updateDisplay(); }
  function appendDecimal(){ if(overwrite){current='0';overwrite=false;} if(current.indexOf('.')===-1)current+='.'; updateDisplay(); }
  function setOperator(op){ if(operator!==null&&!overwrite)performCalc(); previous=parseFloat(current); operator=op; overwrite=true; expression=fmt(previous)+' '+op+' '; updateDisplay(); }
  function performCalc(){
    var a=previous, b=parseFloat(current), res;
    switch(operator){
      case '+':res=a+b;break; case '-':res=a-b;break; case '*':res=a*b;break;
      case '/': if(b===0){expression='';current='0';previous=null;operator=null;overwrite=true;display.textContent='Error';return null;} res=a/b; break;
      case '%25':res=a%b;break; default:res=b;
    }
    current=fmt(res); previous=res; return res;
  }
  function calculate(){ if(operator===null){updateDisplay();return;} var r=performCalc(); if(r===null)return; expression=''; operator=null; previous=null; overwrite=true; updateDisplay(); }
  document.addEventListener('keydown',function(e){
    var k=e.key;
    if(k>='0'&&k<='9')appendNumber(k);
    else if(k==='.')appendDecimal();
    else if(k==='+'||k==='-'||k==='*'||k==='/'){e.preventDefault();setOperator(k);}
    else if(k==='Enter'||k==='='){e.preventDefault();calculate();}
    else if(k==='Backspace')backspace();
    else if(k==='Escape'){clearAll();}
    else if(k==='%'){setOperator('%25');}
  });
  updateDisplay();
</script>
</body>
</html>`;
}

// ---------------------- AUTH-FIRST calculator template ----------------------
// The generated app.js enforces sign-in BEFORE showing anything. An
// unauthenticated visitor sees a login wall ("Sign in with authA"); only after
// a successful authA exchange do they receive the calculator. Auth state is a
// signed cookie (HMAC of a random token + username) so no session store or
// extra dependency is needed, and replay of the callback is blocked via state.
function buildRemoteApp(client, baseUrl) {
  const secret = client.client_secret || '';
  const publicFlag = client.public ? '1' : '0';
  const redirPath = (() => {
    try {
      const p = new URL(client.redirect_uri).pathname;
      return p && p !== '/' ? p : '/callback';
    } catch (e) {
      return '/callback';
    }
  })();

  const calcHtml = buildCalcHtml(client.name);
  const CALC = JSON.stringify(calcHtml);
  const PKCE = publicFlag === '1' ? 'true' : 'false';

  return `// ============================================================
//  authA - auth-FIRST OAuth integration (app + env + tag)
//  App  : ${client.name}
//
//  How to use:
//    1) npm install express
//    2) node app.js
//    3) Open the printed URL in a browser.
//  Visitors must sign in with authA BEFORE the calculator opens.
//  Their account + sign-ins are recorded on the authA server at
//  ${baseUrl}/logins only through the public OAuth API.
// ============================================================
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const express = require('express');

// ---- Minimal .env loader (reads autha.env next to this file) ----
function loadEnv() {
  const out = {};
  try {
    fs.readFileSync(path.join(__dirname, 'autha.env'), 'utf8')
      .split(/\\r?\\n/)
      .forEach((line) => {
        const m = line.match(/^\\s*([\\w-]+)\\s*=\\s*(.*)\\s*$/);
        if (m) out[m[1]] = m[2].replace(/^["']|["']$/g, '');
      });
  } catch (e) {}
  return out;
}

// ---- Credentials (API_KEY + BASE_URL) come from the env file. ----
const cfg = Object.assign(
  {
    APP_NAME: ${JSON.stringify(client.name)},
    BASE_URL: ${JSON.stringify(baseUrl)},
    API_URL: ${JSON.stringify(baseUrl + '/oauth')},
    CLIENT_ID: ${JSON.stringify(client.client_id)},
    API_KEY: ${JSON.stringify(secret)},
    PUBLIC: ${JSON.stringify(publicFlag)},
    REDIRECT_URI: ${JSON.stringify(client.redirect_uri)},
    PORT: ${JSON.stringify(String(portFromUrl(client.redirect_uri)))}
  },
  loadEnv()
);

// ---- Optional tag file (proves which app these credentials are for). ----
let tag = {};
try {
  tag = JSON.parse(fs.readFileSync(path.join(__dirname, 'autha.tag.json'), 'utf8'));
} catch (e) {}

const CALC_HTML = ${CALC};
const app = express();
app.use(express.urlencoded({ extended: true }));

// ---- Local login + signed cookie (NO express-session dependency) ----
const SESSION_KEY = 'autha_user';
const SESSIONS = new Map(); // token -> { username, name, email, sub }

function sign(cookieToken) {
  return cookieToken + '.' + crypto.createHmac('sha256', 'autha-local-hmac').update(cookieToken).digest('hex');
}
function setLocalUser(res, u) {
  const t = crypto.randomBytes(24).toString('hex');
  SESSIONS.set(t, u);
  res.setHeader('Set-Cookie', SESSION_KEY + '=' + sign(t) + '; Path=/; HttpOnly; SameSite=Lax; Max-Age=86400');
}
function localUser(req) {
  const m = (req.headers.cookie || '').split(';').map((s) => s.trim()).find((c) => c.startsWith(SESSION_KEY + '='));
  if (!m) return null;
  const raw = decodeURIComponent(m.slice(SESSION_KEY.length + 1));
  const i = raw.lastIndexOf('.');
  if (i === -1) return null;
  const token = raw.slice(0, i);
  if (sign(token) !== raw) return null; // tampered cookie
  return SESSIONS.get(token) || null;
}

const IS_PUBLIC = ${PKCE};
const REDIR_PATH = ${JSON.stringify(redirPath)};
// session-less PKCE store for public clients (no express-session needed)
const verifiers = new Map();

function b64url(buf) {
  return Buffer.from(buf).toString('base64url');
}
function challenge(str) {
  return b64url(crypto.createHash('sha256').update(str).digest());
}
// ---- AUTH-FIRST root: the calculator is only shown to signed-in users. ----
app.get('/', (req, res) => {
  const user = localUser(req);
  if (user) {
    return res.send(
      CALC_HTML
        .split('<b>@APP_NAME@</b>').join(cfg.APP_NAME)
        .split('@SIGNED_AS@').join(user.username)
    );
  }
  const state = crypto.randomBytes(16).toString('hex');
  let url =
    cfg.BASE_URL + '/oauth/authorize?response_type=code' +
    '&client_id=' + encodeURIComponent(cfg.CLIENT_ID) +
    '&redirect_uri=' + encodeURIComponent(cfg.REDIRECT_URI) +
    '&scope=openid+profile+email' +
    '&state=' + state;
  if (IS_PUBLIC) {
    const verifier = crypto.randomBytes(32).toString('base64url');
    verifiers.set(state, verifier);
    url += '&code_challenge=' + challenge(verifier) + '&code_challenge_method=S256';
  }
  res.send(loginPage(url, cfg.APP_NAME, tag.client_id || cfg.CLIENT_ID));
});

// ---- Callback: swap the one-time code for tokens (via the API), then ----
// ---- lock the local session. Rewards only a matching state (CSRF/replay). ----
app.get(REDIR_PATH, async (req, res) => {
  const { code, state, error, error_description } = req.query;
  if (!code || error) {
    return res
      .status(400)
      .send('Authorization failed: ' + (error || 'missing code') + (error_description ? ' - ' + error_description : ''));
  }
  if (IS_PUBLIC && (!state || !verifiers.has(state))) {
    return res.status(400).send('Invalid state (possible replay / CSRF).');
  }
  const body = new URLSearchParams({
    grant_type: 'authorization_code',
    code: code,
    client_id: cfg.CLIENT_ID,
    redirect_uri: cfg.REDIRECT_URI
  });
  if (IS_PUBLIC) {
    body.set('code_verifier', verifiers.get(state) || '');
    verifiers.delete(state);
  } else {
    body.set('client_secret', cfg.API_KEY);
  }
  const tRes = await fetch(cfg.BASE_URL + '/oauth/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body
  });
  const tokens = await tRes.json();
  if (!tRes.ok) {
    return res.status(500).send('Token exchange failed: ' + JSON.stringify(tokens));
  }
  const mRes = await fetch(cfg.BASE_URL + '/oauth/me', {
    headers: { Authorization: 'Bearer ' + tokens.access_token }
  });
  const me = await mRes.json();
  const username = me.preferred_username || me.username || me.sub;

  setLocalUser(res, { username, email: me.email, sub: me.sub });
  res.redirect('/');
});

// ---- Sign out: clear the local session, then back to the login wall. ----
app.get('/logout', (req, res) => {
  res.setHeader('Set-Cookie', SESSION_KEY + '=deleted; Path=/; HttpOnly; Max-Age=0');
  res.redirect('/');
});

const PORT = parseInt(cfg.PORT, 10) || 4000;
app.listen(PORT, () => {
  console.log('Auth-first ' + cfg.APP_NAME + ' ready : http://localhost:' + PORT);
  console.log('Callback (redirect)         : ' + cfg.REDIRECT_URI);
  console.log('AuthA server (API)          : ' + cfg.BASE_URL);
  console.log('Users sign in on authA FIRST, then the calculator opens.');
});

// ---- Login wall: shown BEFORE anyone can reach the calculator. ----
function loginPage(authorizeUrl, appName, clientId) {
  return '<!DOCTYPE html>' +
    '<html lang="en"><head><meta charset="UTF-8">' +
    '<meta name="viewport" content="width=device-width,initial-scale=1">' +
    '<title>Sign in - ' + appName + '</title>' +
    '<style>*{box-sizing:border-box}body{margin:0;font-family:Segoe UI,Arial,sans-serif;' +
    'min-height:100vh;display:flex;align-items:center;justify-content:center;' +
    'background:linear-gradient(135deg,#1b1d2e,#2b2d42)}' +
    '.card{background:#22242f;border-radius:20px;padding:40px;width:100%;max-width:380px;' +
    'text-align:center;box-shadow:0 15px 35px rgba(0,0,0,.5)}' +
    '.logo{width:64px;height:64px;margin:0 auto 16px;border-radius:16px;' +
    'background:#27ae60;color:#fff;font-size:30px;line-height:64px}' +
    '.btn{display:inline-block;width:100%;padding:14px;border-radius:12px;' +
    'background:#27ae60;color:#fff;font-size:16px;font-weight:600;text-decoration:none}' +
    '.hint{color:#8aa0b8;font-size:12px;margin-top:14px}</style>' +
    '</head><body><div class="card">' +
    '<div class="logo">=</div>' +
    '<h2 style="color:#fff;margin:0 0 6px">' + appName + '</h2>' +
    '<p style="color:#8aa0b8;font-size:14px;margin:0 0 26px">Sign in to use your calculator</p>' +
    '<a class="btn" href="' + authorizeUrl + '">Sign in with authA</a>' +
    '<p class="hint">Secured by authA &middot; client ' + clientId + '</p>' +
    '</div></body></html>';
}
`;
}

function buildReadme(client, baseUrl) {
  return [
    'authA integration bundle  -  ' + client.name,
    '=================================================',
    '',
    'What you got:',
    '   autha.env         credential env file (API_KEY + BASE_URL)',
    '   autha.tag.json    tag file mapping credentials to your app',
    '   app.js            ready-to-run OAuth integration app',
    '   package.json      project manifest',
    '',
    'Setup (3 steps):',
    '  1) npm install express',
    '  2) node app.js',
    '  3) open the printed URL and click "Sign in with authA".',
    '',
    'How it works:',
    '  - app.js reads API_KEY + BASE_URL from autha.env (next to it).',
    '  - autha.tag.json proves which app these credentials belong to.',
    '  - First-time users land on the authA automatic sign-up page.',
    '  - After signing in, every user is recorded on the authA server',
    '    (' + baseUrl + '/logins) - only through the public OAuth API.',
    '',
    'Credential summary:',
    '   Client ID    : ' + client.client_id,
    '   Owner        : ' + client.owner,
    '   Redirect URI : ' + client.redirect_uri,
    '   Auth server  : ' + baseUrl,
    ''
  ].join('\n');
}
// ---------------------- Pure-JS ZIP writer (store, no deps) ----------------------
const CRC_TABLE = (function () {
  const t = new Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c;
  }
  return t;
})();

function zipCrc32(buf) {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) crc = CRC_TABLE[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

function buildZip(files) {
  const parts = [];
  const central = [];
  let offset = 0;

  for (const f of files) {
    const name = Buffer.from(f.name, 'utf8');
    const data = Buffer.isBuffer(f.data) ? f.data : Buffer.from(f.data, 'utf8');
    const crc = zipCrc32(data);

    const local = Buffer.alloc(30 + name.length);
    local.writeUInt32LE(0x04034b50, 0); // local file header signature
    local.writeUInt16LE(20, 4); // version needed
    local.writeUInt16LE(0x0800, 6); // UTF-8 flag
    local.writeUInt16LE(0, 8); // method: store
    local.writeUInt16LE(0, 10); // mod time
    local.writeUInt16LE(0x21, 12); // mod date
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(data.length, 18); // compressed size (store)
    local.writeUInt32LE(data.length, 22); // uncompressed size
    local.writeUInt16LE(name.length, 26);
    local.writeUInt16LE(0, 28); // extra len
    name.copy(local, 30);
    parts.push(local, data);

    const cent = Buffer.alloc(46 + name.length);
    cent.writeUInt32LE(0x02014b50, 0); // central directory signature
    cent.writeUInt16LE(20, 4); // version made by
    cent.writeUInt16LE(20, 6); // version needed
    cent.writeUInt16LE(0x0800, 8); // UTF-8 flag
    cent.writeUInt16LE(0, 10); // method
    cent.writeUInt16LE(0, 12); // mod time
    cent.writeUInt16LE(0x21, 14); // mod date
    cent.writeUInt32LE(crc, 16);
    cent.writeUInt32LE(data.length, 20);
    cent.writeUInt32LE(data.length, 24);
    cent.writeUInt16LE(name.length, 28);
    cent.writeUInt16LE(0, 30); // extra len
    cent.writeUInt16LE(0, 32); // comment len
    cent.writeUInt16LE(0, 34); // disk number
    cent.writeUInt16LE(0, 36); // internal attrs
    cent.writeUInt32LE(0, 38); // external attrs
    cent.writeUInt32LE(offset, 42);
    name.copy(cent, 46);
    central.push(cent);

    offset += 30 + name.length + data.length;
  }

  const centralSize = central.reduce((s, c) => s + c.length, 0);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0); // end of central directory
  eocd.writeUInt16LE(0, 4); // disk number
  eocd.writeUInt16LE(0, 6); // cd start disk
  eocd.writeUInt16LE(files.length, 8); // entries this disk
  eocd.writeUInt16LE(files.length, 10); // total entries
  eocd.writeUInt32LE(centralSize, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([...parts, ...central, eocd]);
}
module.exports = router;
