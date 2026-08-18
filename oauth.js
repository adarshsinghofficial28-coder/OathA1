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

module.exports = router;
