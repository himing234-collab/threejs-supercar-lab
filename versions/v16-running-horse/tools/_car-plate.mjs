// 生成第 04 幕的「车板」：无 UI、黑底、hero 机位，1440x900
// 用法：node tools/_car-plate.mjs（dev server 需在 5173）
import { chromium } from 'playwright-core';

const b = await chromium.launch({ args: ['--use-angle=default', '--ignore-gpu-blocklist'] });
const p = await b.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
const errs = [];
p.on('pageerror', (e) => errs.push(e.message));
p.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });

await p.goto('http://127.0.0.1:5173/?nointro', { waitUntil: 'domcontentloaded' });
await p.waitForFunction(() => window.__F8_LAB__ && document.documentElement.dataset.ready === 'true', null, { timeout: 180000 });

// 隐藏所有控制台 UI，只留 3D 画面
await p.addStyleTag({
  content: '#app > *:not(#scene){visibility:hidden!important} body > *:not(#app){visibility:hidden!important}',
});

await p.evaluate(() => window.__F8_LAB__.cine.play('hero'));
await p.waitForTimeout(900);
await p.waitForFunction(() => !window.__F8_LAB__.shotActive(), null, { timeout: 30000 }).catch(() => {});
await p.waitForTimeout(500);

await p.screenshot({ path: 'public/intro/05_car_plate.png' });
console.log('errors', errs.length ? errs.slice(0, 4) : 'none');
await b.close();
