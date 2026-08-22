const fs = require('fs');
const css = `
/* Settings, Spline, API, Footer */
.setting-card { background: var(--surface); border: 1px solid var(--border); border-radius: var(--radius-card); padding: 32px; margin-bottom: 24px; }
.setting-card h3 { font-size: 20px; font-weight: 600; }
.setting-row { display: flex; justify-content: space-between; align-items: center; padding: 12px 0; border-bottom: 1px solid var(--border); }
.setting-row:last-child { border-bottom: none; }
.toggle { position: relative; display: inline-block; width: 40px; height: 20px; }
.toggle input { opacity: 0; width: 0; height: 0; }
.toggle .slider { position: absolute; cursor: pointer; top: 0; left: 0; right: 0; bottom: 0; background: var(--muted); border-radius: 980px; transition: all 1s; }
.toggle .slider::before { content: ''; position: absolute; height: 14px; width: 14px; left: 3px; bottom: 3px; background: #fff; border-radius: 980px; transition: all 1s; }
.toggle input:checked + .slider { background: var(--accent); }
.toggle input:checked + .slider::before { transform: translateX(20px); }
.spline-container { width: 100%; height: 700px; border-radius: var(--radius-card); overflow: hidden; background: var(--elevated); margin: 24px 0; }
.spline-container iframe { width: 100%; height: 100%; border: 0; }
.token-item { display: flex; justify-content: space-between; align-items: center; padding: 12px 16px; background: var(--surface); border: 1px solid var(--border); border-radius: var(--radius-input); margin-bottom: 8px; }
.token-name { font-weight: 500; }
.token-value { font-family: monospace; font-size: 12px; color: var(--muted); }
.foot { border-top: 1px solid var(--border); padding: 24px 0 48px; text-align: center; color: var(--muted); font-size: 12px; }
.foot a { color: var(--muted); margin: 0 12px; font-size: 12px; }
.foot a:hover { color: var(--accent); }
@keyframes fadeInUp { 0% { opacity: 0; transform: translateY(20px); } 100% { opacity: 1; transform: translateY(0); } }
.fade-in-up { animation: fadeInUp 1s ease; }
@media (max-width: 480px) { .wrap { padding: 0 4px; } }
@media (max-width: 640px) { .features { grid-template-columns: 1fr; } .role-grid { grid-template-columns: 1fr; } .cta-buttons { flex-direction: column; } }
@media (max-width: 734px) { .hero { padding: 52px 0; } h2 { font-size: 40px; } }
@media (max-width: 833px) { .wrap { max-width: 728px; } }
@media (max-width: 1229px) { h2 { font-size: 48px; } }
@media (min-width: 1068px) { #globalnav-bag .ac-bag-flyout-container { font-size: 21px; } .fam-media-gallery .media-gallery-button { font-size: 12px; } }
@media (min-width: 1023px) { #ac-localnav.medium-ac-ln-collapsible .ac-ln-bac { min-height: 48px; } }
@media (max-width: 833px) { #globalnav .globalnav-content { padding: 0; } #globalnav.globalnav-with-flyout-open .globalnav { height: calc(100vh - 0px); } }
@media (max-width: 640px) { #globalnav .globalnav-submenu-content { flex-direction: column; } }
`;
fs.appendFileSync('public/css/style.css', css);
console.log('Part 3 appended: ' + css.split('\n').length + ' lines');
