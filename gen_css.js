const fs = require('fs');
const css = `/* Vibrant Rounded Design System */
:root { --accent: #0071E3; --accent-dark: #005AB6; --bg: #FAFAFC; --surface: #FAFAFC; --elevated: #F5F5F7; --text: #000000; --muted: #6B6B6B; --border: #DEDBD5; --focus-color: #0071E3; --focus-offset: 1px; --anim-duration: 1s; }
* { box-sizing: border-box; margin: 0; padding: 0; }
body { background: var(--bg); color: var(--text); font-family: -apple-system, BlinkMacSystemFont, sans-serif; line-height: 1.14; font-size: 17px; -webkit-font-smoothing: antialiased; overflow-x: hidden; }
h1 { font-size: 34px; font-weight: 600; line-height: 1.47; letter-spacing: -0.374px; }
h2 { font-size: 56px; font-weight: 600; line-height: 1.07; letter-spacing: -0.28px; margin-bottom: 20px; }
h3 { font-size: 40px; font-weight: 600; line-height: 1.1; margin-bottom: 16px; }
p { font-size: 17px; font-weight: 400; line-height: 1.14; }
.wrap { max-width: 1501px; margin: 0 auto; padding: 0 14px; display: grid; gap: 14px; }
.hero { padding: 72px 0; text-align: center; }
.hero h1 { font-size: 34px; font-weight: 600; line-height: 1.47; }
.hero p { font-size: 28px; font-weight: 400; line-height: 1.14; color: var(--muted); }
.hero-content { max-width: 1200px; margin: 0 auto; }
.btn { display: inline-block; background: var(--accent); color: #fff; border: none; border-radius: 50px; padding: 11px 21px; font-size: 17px; font-weight: 400; font-family: inherit; cursor: pointer; transition: all 1s ease; line-height: 1.14; }
.btn:hover { background: var(--accent-dark); }
.btn:active { transform: scale(0.95); }
.btn:focus { outline: 2px solid var(--focus-color); outline-offset: 1px; }
.btn-invert { background: var(--text); color: #fff; }
.btn-invert:hover { background: #000; }
.btn-block { display: block; width: 100%; }
.btn-small { padding: 8px 16px; font-size: 14px; }
.card { background: var(--elevated); border-radius: 32px; padding: 24px; }
.input { background: var(--surface); border: 1px solid var(--border); border-radius: 16px; padding: 8px 12px; width: 100%; font-size: 17px; font-family: inherit; color: var(--text); line-height: 1.14; }
.input:focus { outline: 2px solid var(--focus-color); outline-offset: 1px; border-color: var(--focus-color); }
:focus-visible { outline: 2px solid var(--focus-color); outline-offset: 1px; }
`;
fs.writeFileSync('public/css/style.css', css);
console.log('Part 1 written: ' + css.split('\n').length + ' lines');
