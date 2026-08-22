const fs = require('fs');
const css = `
/* Header / Nav */
.header { display: flex; align-items: center; justify-content: space-between; padding: 16px 0; }
.logo { font-size: 20px; font-weight: 600; color: var(--text); letter-spacing: -0.5px; }
.nav { display: flex; gap: 24px; }
.nav a { font-size: 14px; font-weight: 500; color: var(--muted); transition: color 1s; }
.nav a:hover { color: var(--accent); }
.account-panel { display: flex; align-items: center; gap: 12px; }
.avatar { width: 40px; height: 40px; border-radius: 980px; background: var(--accent); color: #fff; display: flex; align-items: center; justify-content: center; font-size: 16px; font-weight: 600; }
.online-dot { width: 8px; height: 8px; border-radius: 980px; background: #22c51f; animation: pulse 2s infinite; }
@keyframes pulse { 0% { opacity: 1; } 50% { opacity: 0.5; } 100% { opacity: 1; } }
.account-name .name { font-size: 14px; font-weight: 500; }
.account-name .email { font-size: 12px; color: var(--muted); }
.controls { display: flex; gap: 24px; margin-top: 8px; }
.control-panel { display: flex; flex-direction: column; align-items: center; gap: 6px; font-size: 12px; font-weight: 500; color: var(--muted); cursor: pointer; transition: color 1s; }
.control-panel:hover { color: var(--accent); }
.control-icon { font-size: 20px; }
.control-label { font-size: 11px; }
.features { display: grid; grid-template-columns: repeat(3, 1fr); gap: 24px; padding: 48px 0; }
.feature-card { display: flex; flex-direction: column; align-items: center; text-align: center; gap: 8px; }
.feature-card .icon { font-size: 24px; }
.feature-card h3 { font-size: 17px; font-weight: 600; }
.feature-card p { font-size: 14px; color: var(--muted); }
.role-grid { display: grid; grid-template-columns: repeat(2, 1fr); gap: 16px; margin-top: 32px; }
.role-card { background: var(--surface); border: 1px solid var(--border); border-radius: var(--radius-card); padding: 24px; text-align: left; transition: all 1s; display: flex; flex-direction: column; gap: 12px; }
.role-card:hover { border-color: var(--accent); }
.role-icon { font-size: 24px; }
.auth-form { max-width: 360px; margin: 32px auto; display: flex; flex-direction: column; gap: 16px; }
.auth-form h2 { font-size: 22px; font-weight: 600; }
.field { position: relative; }
.field input { width: 100%; padding: 8px 12px; border: 1px solid var(--border); border-radius: var(--radius-input); background: var(--surface); font-size: 17px; }
.field input:focus { outline: none; border-color: var(--focus-color); }
.field label { position: absolute; left: 12px; top: 50%; transform: translateY(-50%); font-size: 14px; color: var(--muted); pointer-events: none; }
.field input:focus + label { top: -8px; font-size: 10px; background: var(--bg); padding: 0 4px; }
.row { display: flex; justify-content: space-between; align-items: center; margin-top: 8px; }
.link { font-size: 13px; color: var(--text); }
.error-msg { color: var(--accent); font-size: 12px; background: var(--elevated); border: 1px solid var(--border); border-radius: var(--radius-btn); padding: 6px 12px; }
.dashboard { padding: 48px 0; }
.welcome h1 { font-size: 24px; font-weight: 600; }
.welcome p { font-size: 14px; color: var(--muted); margin-top: 6px; }
.cta-buttons { display: flex; gap: 16px; justify-content: center; margin-top: 24px; }
.muted { color: var(--muted); font-size: 13px; }
`;
fs.appendFileSync('public/css/style.css', css);
console.log('Part 2 appended: ' + css.split('\n').length + ' lines');
