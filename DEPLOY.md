# 🌍 Deploy authA live - Cloudflare + a domain

This project is ready to deploy. Below are the **two practical ways** to make it
publicly accessible worldwide with Cloudflare and your own domain.

> **Important:** Cloudflare is a **DNS / CDN / proxy / tunnel** service - it does
> NOT host your Node app. You still need an **origin** where the app runs. You
> have two easy options below.

---

## Before you start

1. **Pick a domain** (buy it from Cloudflare Registrar - cheapest, easiest).
   - ⚠️ `oath.com` is already owned by a big company (Yahoo/Oath) - **not available**.
   - Good available alternatives: `autha.dev`, `autha-app.com`, `myoath.com`, `authame.com`.
2. **Create a free Cloudflare account** → https://dash.cloudflare.com
3. **Add your domain** in Cloudflare (it will give you 2 nameservers; set those at
   your registrar so Cloudflare manages DNS).

---

## Option A - Cloudflare Tunnel (no VPS needed, from your PC) ⭐ simplest

Expose the app running on your own computer to the whole world without opening ports.

1. `npm install -g cloudflared`
2. In Cloudflare: **Zero Trust → Networks → Tunnels → Create a tunnel**.
   - It gives you a token like `eyJhIjoi...`.
3. Run the app: `start-authA.bat`
4. Run the tunnel pointing at your local app:
   ```bat
   cloudflared tunnel --url http://localhost:3000
   ```
   (temporary URL) ... OR use the persistent token:
   ```bat
   cloudflared tunnel run <TOKEN>
   ```
5. In the tunnel config, map a public hostname `demo.yourdomain.com` → `http://localhost:3000`.
6. Open `https://demo.yourdomain.com` - it works! Cloudflare gives free HTTPS.

---

## Option B - A real host (VPS / Render / Docker)

### Render.com (easiest, free tier)
1. Push this folder to GitHub.
2. On Render: **New → Web Service** → connect the repo.
   - Build: `npm install` · Start: `node server.js` · Health: `/health`
3. Add env vars (see `.env.example`):
   - `PUBLIC_BASE_URL=https://your-domain.com`
   - `SESSION_SECRET=<long random string>`
4. Once live (Render gives `https://autha.onrender.com`), point your domain to it:
   - Cloudflare DNS → add a **CNAME** `your-domain.com` → `autha.onrender.com`
   - (Proxied / orange cloud ON for HTTPS + CDN)

### Docker on a VPS
```bash
# on your server
docker build -t autha .
docker run -d -p 3000:3000 \
  -v autha-data:/app \
  -e PUBLIC_BASE_URL=https://your-domain.com \
  -e SESSION_SECRET="$(openssl rand -hex 32)" \
  autha
```
Then add a DNS A/CNAME record + let Cloudflare proxy it.

> ⚠️ Keep the data files persistent! `users.json`, `clients.json`, `tokens.json`,
> `logins.json`, `oauth-rsa.pem` must live in a volume / disk that isn't wiped on
> restart (otherwise accounts & token-signing keys are lost).

---

## After going live

1. Set `PUBLIC_BASE_URL` = `https://your-domain.com` (this becomes the OAuth issuer).
2. Update `clients.json` → the `demo-client` `redirect_uri` to
   `https://your-domain.com/demo/callback` (the demo needs to match the public URL).
3. Registration pages use `bcrypt`; passwords stay hashed. ✅
4. Cloudflare Proxy gives you free **HTTPS**, DDoS protection + global CDN. ✅

---

## Files for deployment (already in the repo)

| File | Purpose |
|------|---------|
| `.env.example` | Copy to `.env` and fill in values |
| `Dockerfile` | Container image |
| `Procfile` | Heroku / Render start command |
| `render.yaml` | Render blueprint (auto env vars) |
| `.gitignore` | Excludes secrets + runtime data from Git |

## Local URLs (unchanged)
- Main: `http://localhost:3000` · Demo: `http://localhost:3000/demo`
- Start: `start-authA.bat` · Stop: `stop-authA.bat`
