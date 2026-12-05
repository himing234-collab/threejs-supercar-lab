// 大灯系统综合验收：三档状态、draw call 增量、四态隔离、BOOST 恢复。
//   node tools/lights-accept.mjs
import { chromium } from 'playwright-core';

const browser = await chromium.launch({ args: ['--use-angle=default', '--enable-gpu-rasterization', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const errors = [];
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
page.on('pageerror', (e) => errors.push(`PAGEERROR: ${e.message}`));
await page.goto('http://127.0.0.1:5173/?nointro', { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => document.documentElement.dataset.ready === 'true', null, { timeout: 90000 });
await page.waitForTimeout(2200);

const snap = () => page.evaluate(() => {
  const car = window.__CAR__();
  const studio = window.__STUDIO__();
  const group = car.group.getObjectByName('__headlight_beams');
  const s = car.getState();
  return {
    mode: s.headlightMode,
    label: s.headlightLabel,
    beamGroup: group?.visible,
    calls: studio.renderer.info.render.calls,
    tris: studio.renderer.info.render.triangles,
    spot: group ? undefined : undefined,
  };
});

console.log('关灯      ', JSON.stringify(await snap()));

await page.keyboard.press('l');
await page.waitForTimeout(700);
console.log('近光      ', JSON.stringify(await snap()));

await page.keyboard.press('l');
await page.waitForTimeout(700);
console.log('远光      ', JSON.stringify(await snap()));

// 四态隔离
for (const [key, name] of [['g', '蓝图'], ['x', '透视'], ['h', '全息']]) {
  await page.keyboard.press(key);
  await page.waitForTimeout(1600);
  const st = await page.evaluate(() => {
    const car = window.__CAR__();
    const group = car.group.getObjectByName('__headlight_beams');
    return { beamGroup: group?.visible, mode: car.getState().headlightMode, docMode: document.documentElement.dataset.mode };
  });
  console.log(`${name}模式下  `, JSON.stringify(st));
  await page.keyboard.press(key);
  await page.waitForTimeout(1600);
}
const back = await page.evaluate(() => {
  const car = window.__CAR__();
  const g = car.group.getObjectByName('__headlight_beams');
  const lights = [];
  car.group.traverse((o) => { if (o.isSpotLight) lights.push(+o.intensity.toFixed(1)); });
  return { beamGroup: g?.visible, spotlights: lights, mode: car.getState().headlightMode };
});
console.log('回到实体  ', JSON.stringify(back));

// BOOST 爆闪后是否按当前档位（远光）还原
await page.evaluate(() => window.__CAR__().boostFlash());
await page.waitForTimeout(1800);
const afterBoost = await page.evaluate(() => {
  const car = window.__CAR__();
  const s = car.getState();
  const group = car.group.getObjectByName('__headlight_beams');
  const spots = [];
  car.group.traverse((o) => { if (o.isSpotLight) spots.push(+o.intensity.toFixed(1)); });
  return { mode: s.headlightMode, label: s.headlightLabel, beamGroup: group?.visible, spots };
});
console.log('BOOST 后  ', JSON.stringify(afterBoost));

// 回位到关灯
await page.keyboard.press('l');
await page.waitForTimeout(500);
console.log('循环回位  ', JSON.stringify(await snap()));

console.log('控制台错误', errors.length ? errors.slice(0, 5) : '无');
await browser.close();
