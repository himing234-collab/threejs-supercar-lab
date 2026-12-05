// 双色染色：车身蓝 / 门品红
import { chromium } from 'playwright-core';
import { mkdirSync } from 'node:fs';

const OUT = 'public/_cmp/door-tint3';
mkdirSync(OUT, { recursive: true });
const b = await chromium.launch({ args: ['--use-angle=default', '--ignore-gpu-blocklist'] });
const p = await b.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 });
await p.goto('http://127.0.0.1:5173/?nointro', { waitUntil: 'domcontentloaded' });
await p.waitForFunction(() => document.documentElement.dataset.ready === 'true', null, { timeout: 180000 });
await p.waitForTimeout(400);
const r = await p.evaluate(() => ({
  base: window.__F8_LAB__.tintMesh('body_shell', 0x2266ff),
  door: window.__F8_LAB__.tintMesh('body_left_door', 0xff00ff),
}));
await p.locator('[data-view="side"]').first().click();
await p.waitForTimeout(1200);
await p.evaluate(() => document.querySelectorAll('#app > *:not(#scene)').forEach((e) => { e.style.visibility = 'hidden'; }));
await p.waitForTimeout(200);
await p.screenshot({ path: `${OUT}/two-tone.png`, clip: { x: 250, y: 180, width: 900, height: 380 } });
console.log(JSON.stringify(r));
await b.close();
