// 大灯三档 × 两机位对比图（给用户看的效果图）
import { chromium } from 'playwright-core';
import fs from 'node:fs';
fs.mkdirSync('lights-gallery', { recursive: true });
const browser = await chromium.launch({ args: ['--use-angle=default', '--enable-gpu-rasterization', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1440, height: 810 }, deviceScaleFactor: 2 });
await page.goto('http://127.0.0.1:5173/?nointro', { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => document.documentElement.dataset.ready === 'true', null, { timeout: 90000 });
await page.waitForTimeout(1800);
await page.evaluate(() => document.querySelectorAll('.hud,.control-console,.side-panel,.system-footer').forEach((e) => { e.style.display = 'none'; }));
const cam = async (p, t) => {
  await page.evaluate(({ p, t }) => {
    const s = window.__STUDIO__();
    s.camera.position.set(...p); s.controls.target.set(...t); s.controls.update();
  }, { p, t });
  await page.waitForTimeout(800);
};
const set = async (mode) => {
  await page.evaluate((m) => window.__CAR__().toggleLights(m), mode);
  await page.waitForTimeout(700);
};
const shot = async (n) => { await page.waitForTimeout(400); await page.screenshot({ path: `lights-gallery/${n}.png` }); };

for (const [mode, tag] of [[0, 'off'], [1, 'low'], [2, 'high']]) {
  await set(mode === 0 ? false : mode === 1 ? 'low' : 'high');
  await cam([-3.0, 1.35, -5.2], [0, 0.6, -1.6]);
  await shot(`front34-${tag}`);
  await cam([0.02, 4.6, -6.2], [0, 0.25, -3.6]);
  await shot(`aerial-${tag}`);
}
await browser.close();
console.log('done');
