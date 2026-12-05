// 读真实 draw call：composer 多 pass 会重置 info，这里关掉 autoReset 单独渲染一帧。
import { chromium } from 'playwright-core';
const browser = await chromium.launch({ args: ['--use-angle=default', '--enable-gpu-rasterization', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
await page.goto('http://127.0.0.1:5173/?nointro', { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => document.documentElement.dataset.ready === 'true', null, { timeout: 90000 });
await page.waitForTimeout(2000);
const measure = () => page.evaluate(() => {
  const s = window.__STUDIO__();
  const r = s.renderer;
  r.info.autoReset = false;
  r.info.reset();
  s.render();
  const out = { calls: r.info.render.calls, tris: r.info.render.triangles };
  r.info.autoReset = true;
  return out;
});
console.log('关灯  ', JSON.stringify(await measure()));
await page.keyboard.press('l'); await page.waitForTimeout(900);
console.log('近光  ', JSON.stringify(await measure()));
await page.keyboard.press('l'); await page.waitForTimeout(900);
console.log('远光  ', JSON.stringify(await measure()));
await page.keyboard.press('l'); await page.waitForTimeout(600);
await browser.close();
