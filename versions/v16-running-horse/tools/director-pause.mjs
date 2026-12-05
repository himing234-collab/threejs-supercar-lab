// 验证暂停 / 继续 / 结束：拖动画面应暂停，再点按钮继续，第三次点击结束
import { chromium } from 'playwright-core';

const browser = await chromium.launch({ args: ['--use-angle=default', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const errs = [];
page.on('pageerror', (e) => errs.push(e.message));

await page.goto('http://127.0.0.1:5173/?nointro', { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => document.documentElement.dataset.ready === 'true', null, { timeout: 180000 });
await page.waitForTimeout(1200);

const state = () => page.evaluate(() => {
  const d = window.__F8_LAB__.director();
  const root = document.getElementById('director');
  return {
    active: d.isActive(),
    paused: d.isPaused(),
    hidden: root.hidden,
    pausedClass: root.classList.contains('is-paused'),
    pausedHint: getComputedStyle(document.querySelector('.dc-paused')).opacity,
    shot: d.current()?.title ?? null,
  };
});

await page.click('#tour-button');
await page.waitForTimeout(2500);
console.log('启动后   ', JSON.stringify(await state()));

// 在画布上拖一下，模拟用户接管
await page.mouse.move(720, 480);
await page.mouse.down();
await page.mouse.move(820, 500, { steps: 12 });
await page.mouse.up();
await page.waitForTimeout(400);
console.log('拖动后   ', JSON.stringify(await state()));
await page.screenshot({ path: 'director-paused.png' });

// 暂停期间镜头不应继续推进
const before = await page.evaluate(() => window.__F8_LAB__.director().current().totalTime);
await page.waitForTimeout(1200);
const after = await page.evaluate(() => window.__F8_LAB__.director().current().totalTime);
console.log('暂停 1.2s 后进度是否冻结:', Math.abs(after - before) < 0.05, `(${before.toFixed(2)} → ${after.toFixed(2)})`);

await page.click('#tour-button');
await page.waitForTimeout(600);
console.log('再次点击 ', JSON.stringify(await state()));

await page.click('#tour-button');
await page.waitForTimeout(600);
const end = await state();
console.log('第三次点 ', JSON.stringify(end));
const restored = await page.evaluate(() => ({
  mode: window.__F8_LAB__.getState().mode,
  exploded: window.__F8_LAB__.getState().car.exploded,
  pressed: document.getElementById('tour-button').getAttribute('aria-pressed'),
}));
console.log('结束还原 ', JSON.stringify(restored));
console.log('ERRORS', errs.length ? errs.slice(0, 2) : 'none');
await browser.close();
