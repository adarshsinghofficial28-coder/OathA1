// Demo client - a sample third-party app that a developer would build.
// It uses the Auth server (http://localhost:3000) to let users "Sign in with Auth".
// Run with:  node demo-client/client.js   (serves on port 4000)

const path = require('path');
const express = require('express');

const app = express();
const PORT = 4000;

// --- Credentials received from the Developer Console (http://localhost:3000/console) ---
const AUTH_BASE = 'http://localhost:3000';
const CLIENT_ID = 'demo-client';
const CLIENT_SECRET = 'demo-secret';
const REDIRECT_URI = 'http://localhost:4000/callback';

app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'views'));
app.use(express.static(path.join(__dirname, 'public')));

// Step 1: Show a "Sign in with Auth" button.
app.get('/', (req, res) => {
  const state = Math.random().toString(36).slice(2); // simple CSRF protection
  const authorizeUrl =
    AUTH_BASE +
    '/oauth/authorize?response_type=code' +
    '&client_id=' + CLIENT_ID +
    '&redirect_uri=' + encodeURIComponent(REDIRECT_URI) +
    '&state=' + state;
  res.render('index', { authorizeUrl });
});

// Step 2: The auth server redirects back here with ?code=...&state=...
app.get('/callback', async (req, res) => {
  const { code, state, error } = req.query;

  if (error) return res.status(400).send('Authorization failed: ' + error);
  if (!code) return res.status(400).send('Missing authorization code.');

  // Step 3: Exchange the code for tokens.
  const tokenRes = await fetch(AUTH_BASE + '/oauth/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'authorization_code',
      code,
      client_id: CLIENT_ID,
      client_secret: CLIENT_SECRET,
      redirect_uri: REDIRECT_URI
    })
  });
  const tokenBody = await tokenRes.json();
  if (!tokenRes.ok) {
    return res.status(500).send('Token exchange failed: ' + JSON.stringify(tokenBody));
  }

  // Step 4: Fetch the user's profile with the access token.
  const meRes = await fetch(AUTH_BASE + '/oauth/me', {
    headers: { Authorization: 'Bearer ' + tokenBody.access_token }
  });
  const me = await meRes.json();

  res.render('callback', {
    tokenBody,
    me,
    refreshUrl:
      AUTH_BASE + '/oauth/token'
  });
});

app.listen(PORT, () => {
  console.log('Demo client ("Sign in with Auth") running at http://localhost:' + PORT);
});
