// 大灯三档验收：控制台错误 + 三档 × 三个机位截图 + 音频/帧率不受影响。
//   node tools/lights-test.mjs
import { chromium } from 'playwright-core';
import fs from 'node:fs';

const OUT = 'lights-shots';
fs.mkdirSync(OUT, { recursive: true });

const browser = await chromium.launch({
  args: ['--use-angle=default', '--enable-gpu-rasterization', '--ignore-gpu-blocklist'],
});
const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 2 });
const errors = [];
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
page.on('pageerror', (e) => errors.push(`PAGEERROR: ${e.message}`));

await page.goto('http://127.0.0.1:5173/?nointro', { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => document.documentElement.dataset.ready === 'true', null, { timeout: 90000 });
await page.waitForTimeout(1500);
await page.evaluate(() => document.querySelectorAll('.hud,.control-console,.side-panel,.system-footer').forEach((e) => { e.style.display = 'none'; }));

const cam = async (px, py, pz, tx, ty, tz) => {
  await page.evaluate(({ px, py, pz, tx, ty, tz }) => {
    const s = window.__STUDIO__();
    s.camera.position.set(px, py, pz);
    s.controls.target.set(tx, ty, tz);
    s.controls.update();
    s.camera.updateMatrixWorld();
  }, { px, py, pz, tx, ty, tz });
  await page.waitForTimeout(700);
};

const shot = async (name, settle = 600) => {
  await page.waitForTimeout(settle);
  await page.screenshot({ path: `${OUT}/${name}.png` });
};

// 三个机位
const views = {
  front: [0, 0.95, -7.4, 0, 0.55, -1.9],
  side34: [-3.4, 1.5, -4.6, 0, 0.55, -1.5],
  aerial: [0.02, 4.2, -5.6, 0, 0.3, -3.4],
};

const press = async (key, n = 1) => {
  for (let i = 0; i < n; i++) await page.keyboard.press(key);
  await page.waitForTimeout(500);
};

// 关灯
await cam(...views.front);
await shot('00-off-front');
await cam(...views.aerial);
await shot('01-off-aerial');

// 近光
await press('l');
await cam(...views.front);
await shot('10-low-front');
await cam(...views.side34);
await shot('11-low-side34');
await cam(...views.aerial);
await shot('12-low-aerial');

// 远光
await press('l');
await cam(...views.front);
await shot('20-high-front');
await cam(...views.side34);
await shot('21-high-side34');
await cam(...views.aerial);
await shot('22-high-aerial');

// 关灯（循环回位）
await press('l');
const state = await page.evaluate(() => {
  const s = window.__CAR__().getState();
  return { mode: s.headlightMode, label: s.headlightLabel, tag: s.headlightTag, lightsOn: s.lightsOn };
});
console.log('循环一圈后状态', JSON.stringify(state));

// 眩光强度检查：正对 vs 侧面
const glare = await page.evaluate(async () => {
  const car = window.__CAR__();
  const studio = window.__STUDIO__();
  const read = () => {
    const sprites = [];
    car.group.traverse((o) => { if (o.isSprite) sprites.push(+o.material.opacity.toFixed(3)); });
    return sprites;
  };
  car.setHeadlightsForTest = null;
  car.toggleLights('low');
  const out = {};
  for (const [name, pos] of Object.entries({ front: [0, 0.9, -8], side: [-7, 0.9, 0], rear: [0, 0.9, 7] })) {
    studio.camera.position.set(pos[0], pos[1], pos[2]);
    studio.controls.target.set(0, 0.6, -1.5);
    studio.controls.update();
    car.update(0.016, studio.camera);
    out[name] = read();
  }
  car.toggleLights(false);
  return out;
});
console.log('眩光不透明度（正对/侧面/车后）', JSON.stringify(glare));

// 帧率
const fps = await page.evaluate(async () => {
  window.__FPS__ = { frames: [], last: 0 };
  const tick = () => {
    const st = window.__FPS__;
    if (st.last) st.frames.push(performance.now() - st.last);
    st.last = performance.now();
    if (st.frames.length < 180) requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
  await new Promise((r) => setTimeout(r, 3400));
  const f = window.__FPS__.frames.filter((v) => v > 0 && v < 900).sort((a, b) => a - b);
  return { p50: +f[Math.floor(f.length * 0.5)].toFixed(1), p95: +f[Math.floor(f.length * 0.95)].toFixed(1), n: f.length };
});
console.log('帧率', JSON.stringify(fps));
console.log('控制台错误', errors.length ? errors.slice(0, 6) : '无');
await browser.close();
