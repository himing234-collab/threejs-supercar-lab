// 奔袭入场抽帧
import { chromium } from 'playwright-core';
import { mkdirSync } from 'node:fs';
import path from 'node:path';

const END = 11.25;
const TIMES = [0.9, 1.6, 2.4, 3.2, 4.0, 4.8, 5.6, 6.2, 6.8, 7.4, 8.2, 9.6];
const VPS = [{ id: '1440x900', width: 1440, height: 900 }];
const OUT = path.resolve('public/_cmp/run1');
mkdirSync(OUT, { recursive: true });

const b = await chromium.launch({ args: ['--use-angle=default', '--ignore-gpu-blocklist'] });
for (const vp of VPS) {
  const p = await b.newPage({ viewport: { width: vp.width, height: vp.height }, deviceScaleFactor: 1 });
  const errs = [];
  p.on('pageerror', (e) => errs.push(e.message));
  p.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') errs.push(`${m.type()}: ${m.text()}`); });
  await p.goto('http://127.0.0.1:5173/?intro=horse&nointro', { waitUntil: 'domcontentloaded' });
  await p.waitForFunction(() => (window.__F8_LAB__?.introHorse?.()?.progress || 0) > 0.01, null, { timeout: 120000 });
  for (const t of TIMES) {
    await p.waitForFunction((k) => {
      const i = window.__F8_LAB__?.introHorse?.();
      return !i || i.progress >= k;
    }, t / END, { timeout: 30000 }).catch(() => {});
    await p.screenshot({ path: path.join(OUT, `${vp.id}-${String(t).replace('.', '_')}.png`) });
  }
  console.log(`[${vp.id}] msgs`, errs.length ? errs.slice(0, 6) : 'none');
  await p.close();
}
await b.close();
