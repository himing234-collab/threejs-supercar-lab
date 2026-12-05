// 第 04 幕抽帧：解体 → 收敛 → 定格 → 交棒
import { chromium } from 'playwright-core';
import { mkdirSync } from 'node:fs';
import path from 'node:path';

const END = 10.7;
const TIMES = [5.6, 6.8, 7.8, 8.8, 9.6, 10.0];
const VPS = [
  { id: '1440x900', width: 1440, height: 900 },
  { id: '430x860', width: 430, height: 860 },
];
const OUT = path.resolve('public/_cmp/stage4');
mkdirSync(OUT, { recursive: true });

const b = await chromium.launch({ args: ['--use-angle=default', '--ignore-gpu-blocklist'] });
for (const vp of VPS) {
  const p = await b.newPage({ viewport: { width: vp.width, height: vp.height }, deviceScaleFactor: 1 });
  const errs = [];
  p.on('pageerror', (e) => errs.push(e.message));
  p.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
  await p.goto('http://127.0.0.1:5173/?intro=horse&nointro', { waitUntil: 'domcontentloaded' });
  await p.waitForFunction(() => (window.__F8_LAB__?.introHorse?.()?.progress || 0) > 0.01, null, { timeout: 120000 });
  for (const t of TIMES) {
    await p.waitForFunction((k) => {
      const i = window.__F8_LAB__?.introHorse?.();
      return !i || i.progress >= k;
    }, t / END, { timeout: 30000 }).catch(() => {});
    const pr = await p.evaluate(() => window.__F8_LAB__?.introHorse?.()?.progress ?? -1);
    await p.screenshot({ path: path.join(OUT, `${vp.id}-${String(t).replace('.', '_')}.png`) });
    console.log(`[${vp.id}] t=${t} p=${pr.toFixed(3)}`);
  }
  console.log(`[${vp.id}] errors`, errs.length ? errs.slice(0, 4) : 'none');
  await p.close();
}
await b.close();
