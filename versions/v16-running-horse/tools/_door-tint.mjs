// 门板染色调试：看清切割范围
import { chromium } from 'playwright-core';
import { mkdirSync } from 'node:fs';

const tag = process.argv[2] || 'tint';
const OUT = `public/_cmp/door-${tag}`;
mkdirSync(OUT, { recursive: true });

const b = await chromium.launch({ args: ['--use-angle=default', '--ignore-gpu-blocklist'] });
const p = await b.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 });
await p.goto('http://127.0.0.1:5173/?nointro', { waitUntil: 'domcontentloaded' });
await p.waitForFunction(() => document.documentElement.dataset.ready === 'true', null, { timeout: 180000 });
await p.waitForTimeout(500);

await p.evaluate(() => window.__F8_LAB__.tintDoor(0xff00ff));
await p.locator('[data-view="side"]').first().click();
await p.waitForTimeout(1200);
await p.screenshot({ path: `${OUT}/tint-side.png`, clip: { x: 250, y: 180, width: 900, height: 380 } });

await p.evaluate(() => {
  const ui = document.querySelector('#app > *:not(#scene)');
  document.querySelectorAll('#app > *:not(#scene)').forEach((e) => { e.style.visibility = 'hidden'; });
});
await p.waitForTimeout(200);
await p.screenshot({ path: `${OUT}/tint-side-clean.png`, clip: { x: 250, y: 180, width: 900, height: 380 } });
console.log('ok');
await b.close();
