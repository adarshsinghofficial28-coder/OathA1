const path = require('path');
const fs = require('fs');

// ---- Minimal .env loader (no dependency needed) ----
try {
  fs.readFileSync(path.join(__dirname, '.env'), 'utf8')
    .split(/\r?\n/)
    .forEach((line) => {
      const m = line.match(/^\s*([\w.-]+)\s*=\s*(.*)\s*$/);
      if (m && process.env[m[1]] === undefined) {
        process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
      }
    });
} catch {
  /* no .env file - that's fine */
}

const express = require('express');
const session = require('express-session');
const bcrypt = require('bcrypt');
const oauth = require('./oauth');

const app = express();
const PORT = process.env.PORT || 3000;

// ---------- User store (SQLite: auth.db) ----------
// Users now live in the SQLite database (see db.js), no more users.json.
const db = require('./db');

// ---------- Middleware ----------
app.set('view engine', 'ejs');
app.set('views', [
  path.join(__dirname, 'views'),
  path.join(__dirname, 'demo-client', 'views')
]);
app.use(express.static(path.join(__dirname, 'public')));
app.use('/demo', express.static(path.join(__dirname, 'demo-client', 'public')));
app.use(express.urlencoded({ extended: true }));
app.use(
  session({
    secret: process.env.SESSION_SECRET || 'auth-demo-dev-secret',
    resave: false,
    saveUninitialized: false,
    cookie: { maxAge: 30 * 60 * 1000 } // 30 minutes
  })
);

// OAuth 2.0 / OpenID Connect authorization server (Google-style)
app.use(oauth);

// Health check (used by Render / Docker / Cloudflare / uptime monitors)
app.get('/health', (req, res) => {
  res.json({ ok: true, uptime: process.uptime() });
});

// ---------- Routes ----------
app.get('/', (req, res) => {
  res.render('home', { user: req.session.user || null });
});

app.get('/signup', (req, res) => {
  if (req.session.user) return res.redirect('/');
  res.render('signup', { error: null });
});

app.post('/signup', async (req, res) => {
  const { username, password } = req.body;

  if (!username || !password) {
    return res.status(400).render('signup', {
      error: 'Username and password are required.'
    });
  }

  // Optional: redirect back after signup (for OAuth flows that start at signup).
  const next = req.body.next && req.body.next.startsWith('/') ? req.body.next : '/';

  if (db.getUserByUsername(username)) {
    return res.status(409).render('signup', {
      error: 'That username is already taken.'
    });
  }

  const hash = await bcrypt.hash(password, 10);
  db.insertUser(username, hash); // persist new account to auth.db
  req.session.user = { username };
  res.redirect(next);
});

app.get('/login', (req, res) => {
  if (req.session.user) return res.redirect(req.query.next || '/');
  res.render('login', { error: null, next: req.query.next || '/' });
});

app.post('/login', async (req, res) => {
  const { username, password, next } = req.body;
  const user = db.getUserByUsername(username);

  // Only allow redirect back to local paths (prevents open-redirect abuse).
  const returnTo = next && next.startsWith('/') ? next : '/';

  if (!user || !(await bcrypt.compare(password, user.password))) {
    return res.status(401).render('login', {
      error: 'Invalid username or password.',
      next: returnTo
    });
  }

  req.session.user = { username };
  res.redirect(returnTo);
});

app.get('/logout', (req, res) => {
  req.session.destroy(() => res.redirect('/'));
});

// ============================================================
// /settings · /admin · /api — account pages (require sign-in)
// ============================================================
function requireLogin(req, res, redirectTo) {
  if (!req.session.user) {
    return res.redirect('/login?next=' + encodeURIComponent(redirectTo));
  }
  return null;
}

// ---------- Settings ----------
app.get('/settings', (req, res) => {
  if (requireLogin(req, res, '/settings')) return;
  const dbUser = db.getUserByUsername(req.session.user.username);
  res.render('settings', {
    user: req.session.user,
    prefs: req.session.user.prefs || {},
    memberSince: dbUser ? dbUser.created_at : new Date().toISOString(),
    notice: req.query.updated === '1' ? 'Preferences saved.' : null,
    error: null
  });
});

app.post('/settings', async (req, res) => {
  if (requireLogin(req, res, '/settings')) return;
  const render = (err, msg) =>
    res.status(err ? 400 : 200).render('settings', {
      user: req.session.user,
      prefs: req.session.user.prefs || {},
      memberSince: (db.getUserByUsername(req.session.user.username) || {}).created_at || new Date().toISOString(),
      notice: msg,
      error: err
    });

  if (req.body.action === 'password') {
    const { current, next, confirm } = req.body;
    const dbUser = db.getUserByUsername(req.session.user.username);
    if (!dbUser || !(await bcrypt.compare(current || '', dbUser.password))) {
      return render('Current password is incorrect.');
    }
    if (!next || next.length < 6) {
      return render('New password must be at least 6 characters.');
    }
    if (next !== confirm) {
      return render('New passwords do not match.');
    }
    const hash = await bcrypt.hash(next, 10);
    db.updatePassword(req.session.user.username, hash);
    return render(null, 'Password updated successfully.');
  }

  // Preferences
  const prefs = {
    notify: req.body.notify === 'on',
    twoStep: req.body.twoStep === 'on',
    keep: req.body.keep === 'on'
  };
  req.session.user.prefs = prefs;
  res.redirect('/settings?updated=1');
});

// ---------- Admin ----------
app.get('/admin', (req, res) => {
  if (requireLogin(req, res, '/admin')) return;
  const users = db.getUsers().map((u) => ({
    username: u.username,
    created_at: u.created_at
  }));
  res.render('admin', {
    user: req.session.user,
    users,
    clients: oauth.platform.clients.slice().sort((a, b) => a.name.localeCompare(b.name)),
    logins: oauth.platform.logins.slice().reverse(),
    stats: {
      users: users.length,
      clients: oauth.platform.clients.length,
      tokens: oauth.platform.tokens.length,
      logins: oauth.platform.logins.length
    }
  });
});

// ---------- API access ----------
app.get('/api', (req, res) => {
  if (requireLogin(req, res, '/api')) return;
  const newToken = req.session.newToken;
  req.session.newToken = null;
  const tokens = oauth.platform.tokens.filter(
    (t) => t.client_id === 'api-self' && t.username === req.session.user.username
  );
  res.render('api', { user: req.session.user, tokens, newToken, error: null });
});

app.post('/api/tokens', (req, res) => {
  if (requireLogin(req, res, '/api')) return;
  req.session.newToken = oauth.platform.issuePersonalToken(req.session.user.username);
  res.redirect('/api#new-token');
});

app.post('/api/tokens/revoke', (req, res) => {
  if (requireLogin(req, res, '/api')) return;
  const { access_token } = req.body;
  const t = oauth.platform.tokens.find(
    (x) =>
      x.access_token === access_token &&
      x.username === req.session.user.username &&
      x.client_id === 'api-self'
  );
  if (t) oauth.platform.revokeToken(access_token);
  res.redirect('/api');
});

// ============================================================
// Demo third-party app (mounted under /demo - SAME server)
// Instead of a separate app + port, everything lives together now.
// ============================================================
const DEMO_CLIENT_ID = 'demo-client';
const DEMO_CLIENT_SECRET = 'demo-secret';
const DEMO_BASE = process.env.PUBLIC_BASE_URL || ('http://localhost:' + PORT);
const DEMO_REDIRECT_URI = DEMO_BASE + '/demo/callback';

// Demo app landing page
app.get(['/demo', '/demo/'], (req, res) => {
  const state = Math.random().toString(36).slice(2); // simple CSRF protection
  const authorizeUrl =
    DEMO_BASE + '/oauth/authorize?response_type=code' +
    '&client_id=' + DEMO_CLIENT_ID +
    '&redirect_uri=' + encodeURIComponent(DEMO_REDIRECT_URI) +
    '&state=' + state;
  res.render('index', { authorizeUrl });
});

// Demo callback - exchange code, fetch profile, show signed-in page
app.get('/demo/callback', async (req, res) => {
  const { code, error } = req.query;

  if (error || !code) {
    return res
      .status(400)
      .send('Authorization failed: ' + (error || 'missing code'));
  }

  const tokenRes = await fetch(DEMO_BASE + '/oauth/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'authorization_code',
      code,
      client_id: DEMO_CLIENT_ID,
      client_secret: DEMO_CLIENT_SECRET,
      redirect_uri: DEMO_REDIRECT_URI
    })
  });
  const tokenBody = await tokenRes.json();
  if (!tokenRes.ok) {
    return res
      .status(500)
      .send('Token exchange failed: ' + JSON.stringify(tokenBody));
  }

  const meRes = await fetch(DEMO_BASE + '/oauth/me', {
    headers: { Authorization: 'Bearer ' + tokenBody.access_token }
  });
  const me = await meRes.json();

  res.render('callback', {
    tokenBody,
    me,
    refreshUrl: DEMO_BASE + '/oauth/token'
  });
});

// ---------- Error handling ----------
app.use((req, res) => {
  res.status(404).send('404 - Not Found');
});

app.listen(PORT, () => {
  console.log(`Auth server running at http://localhost:${PORT}`);
  // Write our PID so stop-authA.bat can stop the exact process.
  fs.writeFileSync(path.join(__dirname, 'server.pid'), String(process.pid));
});