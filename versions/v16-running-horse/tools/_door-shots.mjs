// 车门现状/回归截图：正侧 + 后 3/4，开门状态
import { chromium } from 'playwright-core';
import { mkdirSync } from 'node:fs';

const tag = process.argv[2] || 'before';
const OUT = `public/_cmp/door-${tag}`;
mkdirSync(OUT, { recursive: true });

const b = await chromium.launch({ args: ['--use-angle=default', '--ignore-gpu-blocklist'] });
const p = await b.newPage({ viewport: { width: 1440, height: 900 } });
const errs = [];
p.on('pageerror', (e) => errs.push(e.message));
p.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });

await p.goto('http://127.0.0.1:5173/?nointro', { waitUntil: 'domcontentloaded' });
await p.waitForFunction(() => document.documentElement.dataset.ready === 'true', null, { timeout: 180000 });
await p.waitForTimeout(600);

// 正侧
await p.locator('[data-view="side"]').first().click();
await p.waitForTimeout(1200);
await p.screenshot({ path: `${OUT}/closed-side.png` });

await p.locator('#left-door-button').click();
await p.waitForTimeout(1500);
await p.screenshot({ path: `${OUT}/open-side.png` });

// 后 3/4 看后翼子板
await p.locator('[data-view="rear"]').first().click();
await p.waitForTimeout(1200);
await p.screenshot({ path: `${OUT}/open-rear.png` });

await p.locator('#left-door-button').click();
await p.waitForTimeout(1200);
await p.locator('[data-view="front"]').first().click();
await p.waitForTimeout(1000);
await p.locator('#left-door-button').click();
await p.waitForTimeout(1400);
await p.screenshot({ path: `${OUT}/open-front34.png` });

console.log('errors', errs.length ? errs.slice(0, 4) : 'none');
await b.close();
