// 3/4 开门特写
import { chromium } from 'playwright-core';
import { mkdirSync } from 'node:fs';

const tag = process.argv[2] || 'now';
const OUT = `public/_cmp/door-${tag}`;
mkdirSync(OUT, { recursive: true });

const b = await chromium.launch({ args: ['--use-angle=default', '--ignore-gpu-blocklist'] });
const p = await b.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 });
await p.goto('http://127.0.0.1:5173/?nointro', { waitUntil: 'domcontentloaded' });
await p.waitForFunction(() => document.documentElement.dataset.ready === 'true', null, { timeout: 180000 });
await p.waitForTimeout(600);

await p.locator('[data-view="front"]').first().click();
await p.waitForTimeout(1200);
await p.locator('#left-door-button').click();
await p.waitForTimeout(1600);

await p.screenshot({ path: `${OUT}/front34-door.png`, clip: { x: 540, y: 220, width: 340, height: 260 } });
await p.screenshot({ path: `${OUT}/front34-wide.png`, clip: { x: 300, y: 170, width: 700, height: 380 } });

console.log('doors', JSON.stringify(await p.evaluate(() => window.__F8_LAB__.getState().car.doorsOpen)));
await b.close();
