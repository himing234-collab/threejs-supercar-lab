// 定位车头正视图里的竖直白条：逐个隐藏 + 射线拾取。
//   node tools/debug-stripe.mjs
import { chromium } from 'playwright-core';
import fs from 'node:fs';

fs.mkdirSync('lights-shots', { recursive: true });
const browser = await chromium.launch({ args: ['--use-angle=default', '--enable-gpu-rasterization', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1.5 });
await page.goto('http://127.0.0.1:5173/?nointro', { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => document.documentElement.dataset.ready === 'true', null, { timeout: 90000 });
await page.waitForTimeout(1400);
await page.evaluate(() => document.querySelectorAll('.hud,.control-console,.side-panel,.system-footer').forEach((e) => { e.style.display = 'none'; }));
await page.evaluate(() => window.__CAR__().toggleLights('low'));

await page.evaluate(() => {
  const s = window.__STUDIO__();
  s.camera.position.set(0, 0.95, -7.4);
  s.controls.target.set(0, 0.55, -1.9);
  s.controls.update();
});
await page.waitForTimeout(900);
await page.screenshot({ path: 'lights-shots/S0-base.png' });

// 射线拾取竖条位置
const hits = await page.evaluate(() => {
  const THREE = window.__THREE__;
  const car = window.__CAR__();
  const studio = window.__STUDIO__();
  const ray = new THREE.Raycaster();
  const out = [];
  // 竖条大约在画面 x=0.39 / 0.63，y=0.5
  for (const u of [0.36, 0.39, 0.42, 0.60, 0.63, 0.66]) {
    for (const v of [0.3, 0.5, 0.7]) {
      ray.setFromCamera(new THREE.Vector2(u * 2 - 1, 1 - v * 2), studio.camera);
      const list = ray.intersectObject(studio.scene, true).slice(0, 3);
      out.push({ u, v, hits: list.map((h) => `${h.object.name || h.object.type}@${h.distance.toFixed(2)}`) });
    }
  }
  return out;
});
for (const h of hits) console.log(`u=${h.u} v=${h.v}`, h.hits.join(' | '));

const hide = async (fn) => {
  await page.evaluate(fn);
  await page.waitForTimeout(500);
};
await hide(() => { window.__CAR__().group.getObjectByName('__headlight_beams').visible = false; });
await page.screenshot({ path: 'lights-shots/S1-nobeam.png' });

await hide(() => {
  const car = window.__CAR__();
  car.group.getObjectByName('__headlight_beams').visible = true;
  const g = car.group.getObjectByName('__headlight_beams');
  g.children.forEach((o) => { if (o.isMesh && o.material.uniforms?.uLampA) o.visible = false; });
});
await page.screenshot({ path: 'lights-shots/S2-nopool.png' });

await hide(() => {
  const car = window.__CAR__();
  const g = car.group.getObjectByName('__headlight_beams');
  g.children.forEach((o) => { if (o.isMesh && o.material.uniforms?.uLampA) o.visible = true; });
  g.children.forEach((o) => { if (o.isSprite) o.visible = false; });
});
await page.screenshot({ path: 'lights-shots/S3-noglare.png' });

await browser.close();
