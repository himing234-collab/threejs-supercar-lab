// 四种光照氛围实拍 + 夜战远光体积光束。产出 public/_cmp/mood-*.png
// 用法：先 npm run build，再 node tools/mood-shots.mjs
import { chromium } from 'playwright-core';
const OUT = 'public/_cmp';
const b = await chromium.launch({ args: ['--use-angle=default', '--ignore-gpu-blocklist'] });
const p = await b.newPage({ viewport: { width: 1440, height: 900 } });
const errs = [];
p.on('pageerror', (e) => errs.push(e.message));
p.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
await p.goto('http://127.0.0.1:4173/?nointro', { waitUntil: 'domcontentloaded' });
await p.waitForFunction(() => document.documentElement.dataset.ready === 'true', null, { timeout: 180000 });
await p.waitForTimeout(1600);
for (const id of ['gallery', 'night', 'studio', 'furnace']) {
  await p.evaluate((m) => window.__F8_LAB__.setMood(m), id);
  await p.waitForTimeout(2100);
  await p.screenshot({ path: `${OUT}/mood-${id}.png` });
  const info = await p.evaluate(() => ({
    mood: window.__F8_LAB__.mood(),
    reflect: +window.__STUDIO__().scene.children.find((o) => o.isReflector).material.uniforms.uReflect.value.toFixed(2),
    exposure: +window.__STUDIO__().renderer.toneMappingExposure.toFixed(3),
    bloom: +window.__STUDIO__().bloom.strength.toFixed(3),
  }));
  console.log(id, JSON.stringify(info));
}
// 夜战 + 远光：验证体积光束与氛围增益同时成立
await p.evaluate(() => { window.__CAR__().toggleLights('high'); });
await p.waitForTimeout(900);
await p.screenshot({ path: `${OUT}/mood-night-beam.png` });
console.log('errors', errs.length ? errs.slice(0, 6) : 'none');
await b.close();
