// 补抓接管瞬间（4.9-5.7s 交叠）帧，检查贴片与粒子是否错位/双影
import { chromium } from 'playwright-core';
import { mkdirSync } from 'node:fs';

const END = 8.1;
const OUT = 'public/_cmp/qa-visual/1024x768';
mkdirSync(OUT, { recursive: true });

const b = await chromium.launch({ args: ['--use-angle=default', '--ignore-gpu-blocklist'] });
const p = await b.newPage({ viewport: { width: 1024, height: 768 }, deviceScaleFactor: 1 });
await p.goto('http://127.0.0.1:5173/?intro=horse', { waitUntil: 'domcontentloaded' });
await p.waitForFunction(() => (window.__F8_LAB__?.introHorse?.()?.progress || 0) > 0.005, null, { timeout: 90000 });

for (const t of [4.95, 5.1, 5.45]) {
  await p.waitForFunction((k) => (window.__F8_LAB__.introHorse().progress >= k), t / END, { timeout: 20000, polling: 8 }).catch(() => {});
  const pr = await p.evaluate(() => window.__F8_LAB__.introHorse().progress);
  await p.screenshot({ path: `${OUT}/handoff-${t}.png` });
  console.log(t, pr.toFixed(3));
}
await b.close();
