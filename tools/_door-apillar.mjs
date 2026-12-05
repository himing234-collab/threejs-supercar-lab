// 开门后隐藏门，看 A 柱那片红片是否还在（定位归属）
import { chromium } from 'playwright-core';
import { mkdirSync } from 'node:fs';

mkdirSync('public/_cmp/door-cmp3', { recursive: true });
const b = await chromium.launch({ args: ['--use-angle=default', '--ignore-gpu-blocklist'] });
const p = await b.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 });
await p.goto('http://127.0.0.1:5173/?nointro', { waitUntil: 'domcontentloaded' });
await p.waitForFunction(() => document.documentElement.dataset.ready === 'true', null, { timeout: 180000 });
await p.waitForTimeout(500);
await p.locator('[data-view="front"]').first().click();
await p.waitForTimeout(1100);
await p.locator('#left-door-button').click();
await p.waitForTimeout(1500);
await p.evaluate(() => document.querySelectorAll('#app > *:not(#scene)').forEach((e) => { e.style.visibility = 'hidden'; }));
await p.waitForTimeout(200);
await p.screenshot({ path: 'public/_cmp/door-cmp3/open-apillar.png', clip: { x: 690, y: 200, width: 220, height: 140 } });
await p.evaluate(() => window.__F8_LAB__.setVisible('body_left_door', false));
await p.waitForTimeout(300);
await p.screenshot({ path: 'public/_cmp/door-cmp3/hidden-apillar.png', clip: { x: 690, y: 200, width: 220, height: 140 } });
console.log('ok');
await b.close();
