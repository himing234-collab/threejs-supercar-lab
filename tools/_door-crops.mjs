// 车门特写：2x 缩放 + 裁切，看前后门缝
import { chromium } from 'playwright-core';
import { mkdirSync } from 'node:fs';

const tag = process.argv[2] || 'before';
const OUT = `public/_cmp/door-${tag}`;
mkdirSync(OUT, { recursive: true });

const b = await chromium.launch({ args: ['--use-angle=default', '--ignore-gpu-blocklist'] });
const p = await b.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 });
await p.goto('http://127.0.0.1:5173/?nointro', { waitUntil: 'domcontentloaded' });
await p.waitForFunction(() => document.documentElement.dataset.ready === 'true', null, { timeout: 180000 });
await p.waitForTimeout(600);

await p.locator('[data-view="side"]').first().click();
await p.waitForTimeout(1400);
await p.screenshot({ path: `${OUT}/closed-crop.png`, clip: { x: 430, y: 170, width: 500, height: 300 } });

await p.locator('#left-door-button').click();
await p.waitForTimeout(1600);
console.log('doors', JSON.stringify(await p.evaluate(() => window.__F8_LAB__.getState().car.doorsOpen)));
await p.screenshot({ path: `${OUT}/open-crop.png`, clip: { x: 430, y: 170, width: 500, height: 300 } });

console.log('ok');
await b.close();
