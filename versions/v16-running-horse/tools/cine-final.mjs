// 最终确认：普通加载（无参数）自动播开场，结束后 HUD 淡入、控制权交还
import { chromium } from 'playwright-core';
const b = await chromium.launch({ args: ['--use-angle=default', '--ignore-gpu-blocklist'] });
const p = await b.newPage({ viewport: { width: 1440, height: 900 } });
const errs = [];
p.on('pageerror', (e) => errs.push(e.message));
p.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
await p.goto('http://127.0.0.1:4173/', { waitUntil: 'domcontentloaded' });
await p.waitForFunction(() => document.documentElement.dataset.ready === 'true', null, { timeout: 180000 });
await p.waitForTimeout(2600);
const mid = await p.evaluate(() => ({
  s: window.__F8_LAB__.cine.state(),
  chrome: document.documentElement.classList.contains('cine-chrome'),
  hud: document.documentElement.classList.contains('cine-hud'),
}));
await p.screenshot({ path: 'public/_cmp/cine/final-mid.png' });
await p.waitForTimeout(12000);
const end = await p.evaluate(() => ({
  s: window.__F8_LAB__.cine.state(),
  chrome: document.documentElement.classList.contains('cine-chrome'),
  hud: document.documentElement.classList.contains('cine-hud'),
  controls: window.__F8_LAB__.getState().controlsEnabled,
  safe: window.__F8_LAB__.cine.safeRect(),
}));
await p.screenshot({ path: 'public/_cmp/cine/final-end.png' });
console.log(JSON.stringify({ mid, end, errs }));
await b.close();
