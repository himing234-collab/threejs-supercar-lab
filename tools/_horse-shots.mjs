// 跃马入场抽帧：产出 public/_cmp/horse-v16b/*.png
// 用法：先 npm run dev（5173），再 node tools/_horse-shots.mjs
import { chromium } from 'playwright-core';
import { mkdirSync } from 'node:fs';

const OUT = 'public/_cmp/horse-v16b';
mkdirSync(OUT, { recursive: true });

const b = await chromium.launch({ args: ['--use-angle=default', '--ignore-gpu-blocklist'] });
const p = await b.newPage({ viewport: { width: 1440, height: 900 } });
const errs = [];
p.on('pageerror', (e) => errs.push(e.message));
p.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });

await p.goto('http://127.0.0.1:5173/?intro=horse', { waitUntil: 'domcontentloaded' });
await p.waitForFunction(() => !!window.__F8_LAB__?.introHorse?.(), null, { timeout: 60000 });
await p.waitForFunction(() => (window.__F8_LAB__.introHorse()?.progress || 0) > 0.01, null, { timeout: 60000 });

const END = 8.1;
for (const t of [0.6, 1.8, 3.0, 4.4, 5.3, 6.4, 7.4]) {
  const target = t / END;
  await p.waitForFunction((k) => {
    const i = window.__F8_LAB__.introHorse();
    return !i || i.progress >= k;
  }, target, { timeout: 20000 }).catch(() => {});
  await p.screenshot({ path: `${OUT}/horse-${String(t).replace('.', '_')}.png` });
}

console.log('errors', errs.length ? errs.slice(0, 6) : 'none');
await b.close();
