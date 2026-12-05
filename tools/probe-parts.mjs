// 实测零件锚点的世界坐标，供 parts.js 的专属镜头预设校准：node tools/probe-parts.mjs
import { chromium } from 'playwright-core';

const browser = await chromium.launch({ args: ['--use-angle=default', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const errs = [];
page.on('pageerror', (e) => errs.push(e.message));
await page.goto('http://127.0.0.1:5173/?nointro', { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => document.documentElement.dataset.ready === 'true', null, { timeout: 180000 });

const out = await page.evaluate(() => {
  const T = window.__THREE__;
  const car = window.__CAR__();
  car.group.updateMatrixWorld(true);
  const names = [
    'lights', 'lights_red', 'leds', 'engine_cover', '__engine_bay',
    'steering_red_lights', 'steering_wheel', 'wheel_fl', 'wheel_fr', 'wheel_rl', 'wheel_rr',
    'left_door', 'right_door', 'body_shell', 'glass_shell', 'yellow_trim', 'brakes',
  ];
  const rows = names.map((name) => {
    const o = car.group.getObjectByName(name);
    if (!o) return { name, missing: true };
    const b = new T.Box3().setFromObject(o);
    const c = b.getCenter(new T.Vector3());
    const s = b.getSize(new T.Vector3());
    return {
      name, type: o.type, part: o.userData?.part ?? null,
      center: [c.x, c.y, c.z].map((v) => +v.toFixed(3)),
      size: [s.x, s.y, s.z].map((v) => +v.toFixed(3)),
    };
  });
  const v = car.vehicle;
  return {
    rows,
    vehicle: { scale: +v.scale.x.toFixed(4), position: v.position.toArray().map((n) => +n.toFixed(3)) },
    camera: window.__STUDIO__().camera.position.toArray().map((n) => +n.toFixed(3)),
  };
});
console.log(JSON.stringify(out, null, 2));
console.log('ERRORS', errs.length ? errs.slice(0, 4) : 'none');
await browser.close();
