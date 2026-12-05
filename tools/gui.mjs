import { chromium } from 'playwright-core';

const browser = await chromium.launch({ args: ['--use-angle=default', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const errors = [];
page.on('pageerror', (e) => errors.push('PAGEERROR: ' + e.message));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });

await page.goto('http://127.0.0.1:5173/?nointro', { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => document.documentElement.dataset.ready === 'true', null, { timeout: 120000 });
await page.waitForTimeout(1500);

// 打开面板
await page.keyboard.press('d');
await page.waitForTimeout(900);
const opened = await page.evaluate(() => {
  const el = document.querySelector('.lil-gui');
  return {
    exists: Boolean(el),
    folders: [...document.querySelectorAll('.lil-gui .title.title')].map((n) => n.textContent.trim()).slice(0, 8),
    controllers: document.querySelectorAll('.lil-gui .controller').length,
  };
});
console.log('面板:', JSON.stringify(opened));
await page.screenshot({ path: 'gui-panel.png' });

// 改参数：把蓝图辉光拉高，看是否立刻生效
const bloomTest = await page.evaluate(() => {
  const s = window.__STUDIO__();
  const before = +s.bloom.strength.toFixed(3);
  window.__TUNING__.bloom.solid = 0.9;
  s.refreshBloom();
  const after = +s.bloom.strength.toFixed(3);
  return { before, after };
});
console.log('辉光实时联动:', JSON.stringify(bloomTest));

// 改列数：切线列数应立刻反映到求解结果长度
const colsTest = await page.evaluate(() => {
  const car = window.__CAR__();
  const s = window.__STUDIO__();
  const THREE = window.__THREE__;
  window.__TUNING__.cols = 16;
  const box = new THREE.Box3().setFromObject(car.vehicle);
  const y = box.min.y + (box.max.y - box.min.y) * 0.5;
  const p16 = car.cutProfile(s.camera, y);
  window.__TUNING__.cols = 48;
  const p48 = car.cutProfile(s.camera, y);
  window.__TUNING__.cols = 32;
  const p32 = car.cutProfile(s.camera, y);
  return { len16: p16?.length, len48: p48?.length, len32: p32?.length };
});
console.log('切线列数联动:', JSON.stringify(colsTest));

// 改平滑：0 与 1 的曲线应不同
const smoothTest = await page.evaluate(() => {
  const car = window.__CAR__();
  const s = window.__STUDIO__();
  const THREE = window.__THREE__;
  const box = new THREE.Box3().setFromObject(car.vehicle);
  const y = box.min.y + (box.max.y - box.min.y) * 0.45;
  window.__TUNING__.smoothing = 0;
  const a = car.cutProfile(s.camera, y);
  window.__TUNING__.smoothing = 1;
  const b = car.cutProfile(s.camera, y);
  const diff = a.map((v, i) => Math.abs(v - b[i]));
  return { maxDiff: +Math.max(...diff).toFixed(2), same: diff.every((d) => d < 0.01) };
});
console.log('平滑联动:', JSON.stringify(smoothTest));

// 重放一次，确认动画仍然正常
await page.evaluate(() => { window.__TUNING__.bloom.solid = 0.16; window.__STUDIO__().refreshBloom(); });
await page.keyboard.press('g');
await page.waitForTimeout(1600);
console.log('切换后模式:', await page.evaluate(() => window.__F8_LAB__.getState().mode));

// 关闭面板
await page.keyboard.press('d');
await page.waitForTimeout(400);
console.log('关闭后仍有面板:', await page.evaluate(() => Boolean(document.querySelector('.lil-gui'))));
console.log('ERRORS:', errors.length ? errors.slice(0, 5) : 'none');
await browser.close();
