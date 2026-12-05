// 地面光带调试：确认 pool 是否渲染、覆盖范围、颜色。
//   node tools/debug-pool.mjs
import { chromium } from 'playwright-core';
import fs from 'node:fs';

fs.mkdirSync('lights-shots', { recursive: true });
const browser = await chromium.launch({ args: ['--use-angle=default', '--enable-gpu-rasterization', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1100, height: 700 }, deviceScaleFactor: 1.5 });
const errors = [];
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
page.on('pageerror', (e) => errors.push(`PAGEERROR: ${e.message}`));
await page.goto('http://127.0.0.1:5173/?nointro', { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => document.documentElement.dataset.ready === 'true', null, { timeout: 90000 });
await page.waitForTimeout(1500);
await page.evaluate(() => document.querySelectorAll('.hud,.control-console,.side-panel,.system-footer').forEach((e) => { e.style.display = 'none'; }));

// 开近光
await page.evaluate(() => window.__CAR__().toggleLights('low'));

const info = await page.evaluate(() => {
  const car = window.__CAR__();
  const beamGroup = car.group.getObjectByName('__headlight_beams');
  const out = { groupVisible: beamGroup?.visible, children: [] };
  beamGroup.traverse((o) => {
    if (!o.isMesh && !o.isSprite) return;
    const g = o.geometry;
    out.children.push({
      type: o.isSprite ? 'sprite' : 'mesh',
      geo: g?.type,
      pos: o.position.toArray().map((v) => +v.toFixed(3)),
      scale: o.scale.toArray().map((v) => +v.toFixed(3)),
      rotX: +o.rotation.x.toFixed(3),
      visible: o.visible,
      renderOrder: o.renderOrder,
      matType: o.material?.type,
      opacity: o.material?.opacity,
      uniforms: o.material?.uniforms
        ? Object.fromEntries(Object.entries(o.material.uniforms).map(([k, v]) => [k, Array.isArray(v.value) || typeof v.value === 'number' ? v.value : (v.value?.isVector2 || v.value?.isColor) ? v.value.toArray?.() ?? String(v.value) : String(v.value)]))
        : null,
    });
  });
  return out;
});
console.log('beamGroup.visible =', info.groupVisible);
for (const c of info.children) console.log(JSON.stringify(c));

// 把 pool 染成纯红、alpha 1，看覆盖范围
await page.evaluate(() => {
  const car = window.__CAR__();
  const group = car.group.getObjectByName('__headlight_beams');
  group.traverse((o) => {
    if (o.isMesh && o.geometry?.type === 'PlaneGeometry' && o.material.uniforms?.uLampA) {
      o.material.uniforms.uColor.value.setRGB(1, 0, 0);
      o.material.uniforms.uAlpha.value = 1.0;
      o.material.uniforms.uCut.value = 0;
      o.material.needsUpdate = true;
    }
  });
});

await page.evaluate(() => {
  const s = window.__STUDIO__();
  s.camera.position.set(0.02, 5.0, -6.5);
  s.controls.target.set(0, 0.2, -4.0);
  s.controls.update();
});
await page.waitForTimeout(900);
await page.screenshot({ path: 'lights-shots/D1-pool-red-aerial.png' });

// 斜侧看
await page.evaluate(() => {
  const s = window.__STUDIO__();
  s.camera.position.set(-5.5, 2.2, -5.5);
  s.controls.target.set(0, 0.4, -4.0);
  s.controls.update();
});
await page.waitForTimeout(900);
await page.screenshot({ path: 'lights-shots/D2-pool-red-side.png' });

console.log('错误', errors.length ? errors.slice(0, 5) : '无');
await browser.close();
