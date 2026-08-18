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

// ---------- User store (persisted in users.json) ----------
const DATA_FILE = path.join(__dirname, 'users.json');

// Load users from users.json on startup (file created automatically on first signup).
function loadUsers() {
  try {
    const data = fs.readFileSync(DATA_FILE, 'utf8');
    return JSON.parse(data);
  } catch {
    return [];
  }
}

// Write users back to users.json.
function saveUsers() {
  fs.writeFileSync(DATA_FILE, JSON.stringify(users, null, 2));
}

const users = loadUsers();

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

  if (users.some((u) => u.username === username)) {
    return res.status(409).render('signup', {
      error: 'That username is already taken.'
    });
  }

  const hash = await bcrypt.hash(password, 10);
  users.push({ username, password: hash });
  saveUsers(); // persist new account to users.json
  req.session.user = { username };
  res.redirect(next);
});

app.get('/login', (req, res) => {
  if (req.session.user) return res.redirect(req.query.next || '/');
  res.render('login', { error: null, next: req.query.next || '/' });
});

app.post('/login', async (req, res) => {
  const { username, password, next } = req.body;
  const user = users.find((u) => u.username === username);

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
// Demo third-party app (mounted under /demo - SAME server)
// Instead of a separate app + port, everything lives together now.
// ============================================================
const DEMO_CLIENT_ID = 'demo-client';
const DEMO_CLIENT_SECRET = 'demo-secret';
const DEMO_BASE = process.env.PUBLIC_BASE_URL || ('http://localhost:' + PORT);
const DEMO_REDIRECT_URI = DEMO_BASE + '/demo/callback';

// Demo app landing page
app.get('/demo', (req, res) => {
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