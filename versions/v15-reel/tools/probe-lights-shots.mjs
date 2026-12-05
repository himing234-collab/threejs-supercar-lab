// 大灯取证截图：把各灯网格染色，正/侧/3-4 机位，判断灯罩视觉边界。
//   node tools/probe-lights-shots.mjs
import { chromium } from 'playwright-core';
import fs from 'node:fs';

const OUT = 'probe-shots';
fs.mkdirSync(OUT, { recursive: true });

const browser = await chromium.launch({
  args: ['--use-angle=default', '--enable-gpu-rasterization', '--ignore-gpu-blocklist'],
});
const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 2 });
await page.goto('http://127.0.0.1:5173/?nointro', { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => document.documentElement.dataset.ready === 'true', null, { timeout: 90000 });
await page.waitForTimeout(1500);
await page.evaluate(() => document.querySelectorAll('.hud,.control-console,.side-panel,.system-footer').forEach((e) => { e.style.display = 'none'; }));

// 染色：lights=品红, leds=青绿, grills=黄
await page.evaluate(() => {
  const THREE = window.__THREE__;
  const car = window.__CAR__();
  const paint = (name, hex) => {
    const o = car.vehicle.getObjectByName(name);
    if (!o) return;
    o.userData.__origMat = o.material;
    o.material = new THREE.MeshBasicMaterial({ color: hex });
  };
  paint('lights', 0xff00ff);
  paint('leds', 0x00ffaa);
  paint('grills', 0xffee00);
});

const cam = async (px, py, pz, tx, ty, tz) => {
  await page.evaluate(({ px, py, pz, tx, ty, tz }) => {
    const s = window.__STUDIO__();
    s.camera.position.set(px, py, pz);
    s.controls.target.set(tx, ty, tz);
    s.controls.update();
    s.camera.updateMatrixWorld();
  }, { px, py, pz, tx, ty, tz });
  await page.waitForTimeout(800);
};
const shot = async (n) => {
  await page.screenshot({ path: `${OUT}/${n}.png` });
  console.log('  →', `${OUT}/${n}.png`);
};

console.log('染色后车头正视');
await cam(0, 0.72, -5.2, 0, 0.72, 0);
await shot('L1-front-painted');

console.log('车头正视特写');
await cam(0, 0.70, -3.1, 0, 0.70, -1.9);
await shot('L2-front-close-painted');

console.log('前 3/4');
await cam(-2.6, 1.35, -3.4, -0.2, 0.68, -1.6);
await shot('L3-front34-painted');

console.log('左侧近观（看灯罩厚度）');
await cam(-3.2, 0.78, -1.6, 0, 0.70, -1.95);
await shot('L4-side-painted');

// 恢复材质，再拍原貌
await page.evaluate(() => {
  const car = window.__CAR__();
  for (const n of ['lights', 'leds', 'grills']) {
    const o = car.vehicle.getObjectByName(n);
    if (o?.userData.__origMat) { o.material = o.userData.__origMat; delete o.userData.__origMat; }
  }
});
await page.waitForTimeout(600);
console.log('恢复后车头正视');
await cam(0, 0.72, -5.2, 0, 0.72, 0);
await shot('L5-front-original');
console.log('恢复后前 3/4');
await cam(-2.6, 1.35, -3.4, -0.2, 0.68, -1.6);
await shot('L6-front34-original');

await browser.close();
