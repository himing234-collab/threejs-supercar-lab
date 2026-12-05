// 验证：逐件拆解错峰 + 换挡灯随转速逐格点亮
import { chromium } from 'playwright-core';
import fs from 'node:fs';
fs.mkdirSync('feature-shots', { recursive: true });
const browser = await chromium.launch({ args: ['--use-angle=default', '--enable-gpu-rasterization', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 });
const errors = [];
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
page.on('pageerror', (e) => errors.push(`PAGEERROR: ${e.message}`));
await page.goto('http://127.0.0.1:5173/?nointro', { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => document.documentElement.dataset.ready === 'true', null, { timeout: 90000 });
await page.waitForTimeout(1800);

// —— A. 拆解错峰：采样各部件位移比例，看是否分批起飞 ——
const sample = () => page.evaluate(() => {
  const THREE = window.__THREE__;
  const car = window.__CAR__();
  const v = car.group;
  const pick = ['glass_shell', 'body_shell', 'body_left_door', 'wheel_fl', 'interior_dark', 'steering_wheel'];
  const out = {};
  for (const n of pick) {
    const o = v.getObjectByName(n);
    out[n] = o ? +o.position.y.toFixed(3) : null;
  }
  out.__progress = +car.getState().explodeAmount.toFixed(3);
  return out;
});
console.log('=== 拆解错峰（y 位移，越早起飞越早离开 0）===');
await page.evaluate(() => window.__CAR__().setExploded(true));
for (const t of [0, 120, 260, 450, 900]) {
  await page.waitForTimeout(t === 0 ? 30 : t - (t === 120 ? 30 : 0));
  const s = await sample();
  console.log(String(t).padStart(4) + 'ms', JSON.stringify(s));
}
await page.waitForTimeout(1800);
console.log('final ', JSON.stringify(await sample()));
await page.evaluate(() => window.__CAR__().setExploded(false));
await page.waitForTimeout(2200);

// —— B. 换挡灯 ——
const readLeds = () => page.evaluate(() => {
  const g = window.__CAR__().group.getObjectByName('__shift_lights');
  if (!g) return null;
  return { colors: g.children.map((m) => m.material.color.getHexString()), rpm: Math.round(window.__MAIN_ENGINE__?.rpm ?? -1) };
});
console.log('\n=== 换挡灯 ===');
console.log('熄火   ', JSON.stringify(await readLeds()));
await page.keyboard.press('e');                 // 点火
await page.waitForTimeout(1700);
console.log('怠速   ', JSON.stringify(await readLeds()));
await page.keyboard.down('Space');
await page.waitForTimeout(700);
console.log('给油中 ', JSON.stringify(await readLeds()));
await page.waitForTimeout(900);
console.log('红线   ', JSON.stringify(await readLeds()));
await page.keyboard.up('Space');
await page.waitForTimeout(1000);

// —— C. 座舱机位截图（关掉 HUD，看方向盘） ——
await page.evaluate(() => {
  document.querySelectorAll('.hud,.control-console,.side-panel,.system-footer,.director').forEach((e) => { e.style.display = 'none'; });
  const s = window.__STUDIO__();
  s.setView('interior', true);
});
await page.waitForTimeout(900);
await page.keyboard.down('Space');
await page.waitForTimeout(1100);
await page.screenshot({ path: 'feature-shots/F1-interior-shift.png' });
await page.keyboard.up('Space');
console.log('\n错误', errors.length ? errors.slice(0, 5) : '无');
await browser.close();
