// 多机位拍标签，确认锚点位置与可读性
import { chromium } from 'playwright-core';
import fs from 'node:fs';
fs.mkdirSync('feature-shots', { recursive: true });
const browser = await chromium.launch({ args: ['--use-angle=default', '--enable-gpu-rasterization', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 });
await page.goto('http://127.0.0.1:5173/?nointro', { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => document.documentElement.dataset.ready === 'true', null, { timeout: 90000 });
await page.waitForTimeout(1800);
await page.click('#labels-toggle');
await page.waitForTimeout(400);
// 关掉部分 HUD 让画面干净
await page.evaluate(() => document.querySelectorAll('.side-panel,.control-console,.hero-title,.model-caption,.system-footer').forEach(e=>e.style.display='none'));
const cam = async (p, t) => {
  await page.evaluate(({p,t}) => { const s=window.__STUDIO__(); s.camera.position.set(...p); s.controls.target.set(...t); s.controls.update(); }, {p,t});
  await page.waitForTimeout(700);
};
await cam([0.01, 8.5, -0.01], [0,0,0]); await page.screenshot({ path: 'feature-shots/L1-top.png' });
await cam([7.3, 1.4, 0], [0,0.65,0]); await page.screenshot({ path: 'feature-shots/L2-side.png' });
await cam([5.5, 2.45, -6.2], [0,0.72,0]); await page.screenshot({ path: 'feature-shots/L3-front.png' });
// 打印每个标签的世界坐标
const info = await page.evaluate(() => {
  const s = window.__STUDY__ || window.__STUDIO__();
  const g = s.labelGroup; const arr = s._labels || [];
  return arr.map((l, i) => {
    const p = new (window.__THREE__).Vector3();
    l.getWorldPosition(p);
    return { i, title: l.element.textContent, x: +p.x.toFixed(2), y: +p.y.toFixed(2), z: +p.z.toFixed(2) };
  });
});
console.log(JSON.stringify(info, null, 2));
await browser.close();
