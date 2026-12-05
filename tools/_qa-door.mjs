// 车门开合功能回归（左右各一次 + 诊断计数 + 零报错）
import { chromium } from 'playwright-core';

const b = await chromium.launch({ args: ['--use-angle=default', '--ignore-gpu-blocklist'] });
const p = await b.newPage({ viewport: { width: 1440, height: 900 } });
const errs = [];
p.on('pageerror', (e) => errs.push(e.message));
p.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
await p.goto('http://127.0.0.1:5173/?nointro', { waitUntil: 'domcontentloaded' });
await p.waitForFunction(() => document.documentElement.dataset.ready === 'true', null, { timeout: 180000 });

const diag = await p.evaluate(() => window.__F8_LAB__.getState().doorDiagnostics);

await p.locator('#left-door-button').click();
await p.waitForTimeout(1200);
const l1 = await p.evaluate(() => window.__F8_LAB__.getState().car.doorsOpen);
await p.locator('#right-door-button').click();
await p.waitForTimeout(1200);
const r1 = await p.evaluate(() => window.__F8_LAB__.getState().car.doorsOpen);
await p.screenshot({ path: 'public/_cmp/door-cmp3/both-open.png' });

await p.locator('#left-door-button').click();
await p.locator('#right-door-button').click();
await p.waitForTimeout(1400);
const closed = await p.evaluate(() => window.__F8_LAB__.getState().car.doorsOpen);

console.log(JSON.stringify({
  diag,
  leftOpen: l1,
  bothOpen: r1,
  closedAgain: closed,
  errors: errs.length ? errs.slice(0, 3) : 'none',
}, null, 2));
await b.close();
