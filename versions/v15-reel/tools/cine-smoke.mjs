// 电影相机 V2.0 · 冒烟测试：能不能跑、开场能不能走完、控制权交还没有
import { chromium } from 'playwright-core';

const URL = process.argv[2] || 'http://127.0.0.1:5173/?trace=1';
const browser = await chromium.launch({ args: ['--use-angle=default', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const errs = [];
page.on('pageerror', (e) => errs.push(`PAGE ${e.message}`));
page.on('console', (m) => { if (m.type() === 'error') errs.push(`CONSOLE ${m.text()}`); });

await page.goto(URL, { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => document.documentElement.dataset.ready === 'true', null, { timeout: 180000 });
await page.waitForTimeout(400);

const boot = await page.evaluate(() => ({
  shots: window.__F8_LAB__.cine.shots().length,
  state: window.__F8_LAB__.cine.state(),
  safe: window.__F8_LAB__.cine.safeRect(),
  rig: window.__F8_LAB__.cine.rig(),
}));
console.log('BOOT', JSON.stringify(boot));

// 开场
await page.waitForTimeout(1200);
const openingStart = await page.evaluate(() => window.__F8_LAB__.cine.state());
console.log('OPENING T0', JSON.stringify(openingStart));
await page.screenshot({ path: 'public/_cmp/cine-smoke-00.png' });
await page.waitForTimeout(2600);
await page.screenshot({ path: 'public/_cmp/cine-smoke-01.png' });
console.log('T2.6', JSON.stringify(await page.evaluate(() => window.__F8_LAB__.cine.state())));
await page.waitForTimeout(3200);
await page.screenshot({ path: 'public/_cmp/cine-smoke-02.png' });
console.log('T5.8', JSON.stringify(await page.evaluate(() => window.__F8_LAB__.cine.state())));
await page.waitForTimeout(3400);
await page.screenshot({ path: 'public/_cmp/cine-smoke-03.png' });
console.log('T9.2', JSON.stringify(await page.evaluate(() => window.__F8_LAB__.cine.state())));
await page.waitForTimeout(4200);
await page.screenshot({ path: 'public/_cmp/cine-smoke-04.png' });
const done = await page.evaluate(() => ({
  state: window.__F8_LAB__.cine.state(),
  rig: window.__F8_LAB__.cine.rig(),
  cam: window.__F8_LAB__.getState().camera,
  fov: window.__F8_LAB__.getState().fov,
  controls: window.__F8_LAB__.getState().controlsEnabled,
  frames: window.__F8_LAB__.cine.trace().length,
}));
console.log('DONE', JSON.stringify(done));

console.log('ERRORS', errs.length ? errs.slice(0, 8) : 'none');
await browser.close();
