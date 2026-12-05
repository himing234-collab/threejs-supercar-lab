// 引擎盖裁切检查：三角面数、包围盒、渲染效果
import { chromium } from 'playwright-core';
import fs from 'node:fs';
fs.mkdirSync('cover-shots', { recursive: true });
const browser = await chromium.launch({ args: ['--use-angle=default', '--enable-gpu-rasterization', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 2 });
const errors = [];
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
page.on('pageerror', (e) => errors.push(`PAGEERROR: ${e.message}`));
await page.goto('http://127.0.0.1:5173/?nointro', { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => document.documentElement.dataset.ready === 'true', null, { timeout: 90000 });
await page.waitForTimeout(1800);
await page.evaluate(() => document.querySelectorAll('.hud,.control-console,.side-panel,.system-footer').forEach((e) => { e.style.display = 'none'; }));

const info = await page.evaluate(() => {
  const THREE = window.__THREE__;
  const car = window.__CAR__();
  const cover = car.group.getObjectByName('engine_cover');
  const shell = car.group.getObjectByName('body_shell');
  const out = { found: !!cover, errors: [] };
  if (!cover) return out;
  const b = new THREE.Box3().setFromObject(cover);
  out.cover = {
    tris: cover.geometry.attributes.position.count / 3,
    bb: [b.min.x, b.min.y, b.min.z, b.max.x, b.max.y, b.max.z].map((v) => +v.toFixed(2)),
    mat: cover.material.name,
    opacity: cover.material.opacity,
    part: cover.userData.part,
    inSelectable: car.selectable.includes(cover),
  };
  const sb = new THREE.Box3().setFromObject(shell);
  out.shell = { tris: shell.geometry.attributes.position.count / 3, bb: [sb.min.x, sb.min.y, sb.min.z, sb.max.x, sb.max.y, sb.max.z].map((v) => +v.toFixed(2)) };
  return out;
});
console.log(JSON.stringify(info, null, 2));

const cam = async (p, t) => {
  await page.evaluate(({ p, t }) => {
    const s = window.__STUDIO__();
    s.camera.position.set(...p); s.controls.target.set(...t); s.controls.update();
  }, { p, t });
  await page.waitForTimeout(800);
};
const shot = async (n) => { await page.waitForTimeout(400); await page.screenshot({ path: `cover-shots/${n}.png` }); };

await cam([0.02, 4.4, 3.4], [0, 0.5, 1.4]); await shot('C1-top-rear');
await cam([-3.4, 1.5, 4.2], [0, 0.7, 1.3]); await shot('C2-rear34');
await cam([2.9, 1.9, 3.0], [0, 0.7, 1.2]); await shot('C3-rear34-r');
console.log('错误', errors.length ? errors.slice(0, 4) : '无');
await browser.close();
