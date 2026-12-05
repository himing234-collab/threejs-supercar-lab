// 关门/开门同机位对比（前 3/4，无 UI）
import { chromium } from 'playwright-core';
import { mkdirSync } from 'node:fs';

const tag = process.argv[2] || 'cmp';
const OUT = `public/_cmp/door-${tag}`;
mkdirSync(OUT, { recursive: true });
const b = await chromium.launch({ args: ['--use-angle=default', '--ignore-gpu-blocklist'] });
const p = await b.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 });
await p.goto('http://127.0.0.1:5173/?nointro', { waitUntil: 'domcontentloaded' });
await p.waitForFunction(() => document.documentElement.dataset.ready === 'true', null, { timeout: 180000 });
await p.waitForTimeout(500);

await p.locator('[data-view="front"]').first().click();
await p.waitForTimeout(1200);
await p.evaluate(() => document.querySelectorAll('#app > *:not(#scene)').forEach((e) => { e.style.visibility = 'hidden'; }));
await p.waitForTimeout(200);
await p.screenshot({ path: `${OUT}/closed-wide.png`, clip: { x: 300, y: 150, width: 760, height: 420 } });

await p.evaluate(() => {
  document.querySelectorAll('#app > *:not(#scene)').forEach((e) => { e.style.visibility = ''; });
});
await p.locator('#left-door-button').click();
await p.waitForTimeout(1600);
await p.evaluate(() => document.querySelectorAll('#app > *:not(#scene)').forEach((e) => { e.style.visibility = 'hidden'; }));
await p.waitForTimeout(200);
await p.screenshot({ path: `${OUT}/open-wide.png`, clip: { x: 300, y: 150, width: 760, height: 420 } });
console.log('ok');
await b.close();
