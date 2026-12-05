// 自动演示 v3 关键帧：产出 public/_cmp/reel-*.png
// 用法：先 npm run build，再 node tools/reel-shots.mjs
import { chromium } from 'playwright-core';
const OUT = 'public/_cmp';
const b = await chromium.launch({ args: ['--use-angle=default', '--ignore-gpu-blocklist'] });
const p = await b.newPage({ viewport: { width: 1440, height: 900 } });
const errs = [];
p.on('pageerror', (e) => errs.push(e.message));
p.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
await p.goto('http://127.0.0.1:4173/?nointro', { waitUntil: 'domcontentloaded' });
await p.waitForFunction(() => document.documentElement.dataset.ready === 'true', null, { timeout: 180000 });
await p.waitForTimeout(800);
await p.click('#tour-button');
for (const t of [2.0, 8.0, 13.0, 17.5, 23.5, 26.0, 33.0, 39.0, 43.5, 47.0, 51.0]) {
  await p.waitForFunction((tt) => (window.__F8_LAB__.director?.()?.current?.().time || 0) >= tt, t, { timeout: 70000 }).catch(() => {});
  await p.waitForTimeout(80);
  await p.screenshot({ path: `${OUT}/reel-${String(t).replace('.', '_')}.png` });
}
console.log('errors', errs.length ? errs.slice(0, 6) : 'none');
await b.close();
