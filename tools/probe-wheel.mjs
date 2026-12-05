// 实测四个轮组的包围盒 / 层级 / 轴心，给程序化轮毂对位用
import { chromium } from 'playwright-core';

const browser = await chromium.launch({ channel: 'msedge', args: ['--disable-gpu-sandbox'] });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const errs = [];
page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
await page.goto('http://127.0.0.1:5173/?nointro', { waitUntil: 'load' });
await page.waitForFunction(() => window.__F8_LAB__ && window.__CAR__ && window.__CAR__().group, { timeout: 60000 });
await page.waitForTimeout(1500);

const info = await page.evaluate(() => {
  const T = window.__THREE__;
  const car = window.__CAR__();
  const out = [];
  ['wheel_fl', 'wheel_fr', 'wheel_rl', 'wheel_rr'].forEach((name) => {
    const g = car.vehicle.getObjectByName(name);
    if (!g) { out.push({ name, missing: true }); return; }
    g.updateMatrixWorld(true);
    const box = new T.Box3().setFromObject(g);
    const size = box.getSize(new T.Vector3());
    const center = box.getCenter(new T.Vector3());
    const wpos = new T.Vector3();
    g.getWorldPosition(wpos);
    const wq = new T.Quaternion();
    g.getWorldQuaternion(wq);
    const kids = [];
    g.traverse((o) => {
      if (!o.isMesh) return;
      const b = new T.Box3().setFromObject(o);
      const s = b.getSize(new T.Vector3());
      kids.push({ n: o.name, part: o.userData.part, vis: o.visible, size: [+s.x.toFixed(3), +s.y.toFixed(3), +s.z.toFixed(3)], dist: +(b.getCenter(new T.Vector3()).distanceTo(center)).toFixed(3) });
    });
    out.push({
      name,
      groupPos: wpos.toArray().map((v) => +v.toFixed(3)),
      quat: wq.toArray().map((v) => +v.toFixed(4)),
      boxMin: box.min.toArray().map((v) => +v.toFixed(3)),
      boxMax: box.max.toArray().map((v) => +v.toFixed(3)),
      size: size.toArray().map((v) => +v.toFixed(3)),
      center: center.toArray().map((v) => +v.toFixed(3)),
      kids,
    });
  });
  // 独立出来的卡钳/刹车盘
  const calipers = [];
  car.vehicle.traverse((o) => {
    if (o.isMesh && /^brake/.test(o.name)) {
      const b = new T.Box3().setFromObject(o);
      const s = b.getSize(new T.Vector3());
      const c = b.getCenter(new T.Vector3());
      calipers.push({ n: o.name, size: [+s.x.toFixed(3), +s.y.toFixed(3), +s.z.toFixed(3)], at: c.toArray().map((v) => +v.toFixed(3)) });
    }
  });
  return { wheels: out, calipers, scale: car.vehicle.scale.x, position: car.vehicle.position.toArray() };
});

console.log(JSON.stringify(info, null, 1));
console.log('ERRORS', errs.slice(0, 4));
await browser.close();
