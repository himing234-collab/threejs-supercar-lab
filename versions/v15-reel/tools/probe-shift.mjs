// 探测方向盘换挡灯几何 + studio 可用接口，为逐件拆解/换挡灯/顶部开关提供事实依据
import { chromium } from 'playwright-core';
const browser = await chromium.launch({ args: ['--use-angle=default'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
await page.goto('http://127.0.0.1:5173/?nointro', { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => document.documentElement.dataset.ready === 'true', null, { timeout: 90000 });
await page.waitForTimeout(1500);
const out = await page.evaluate(() => {
  const THREE = window.__THREE__;
  const car = window.__CAR__();
  const studio = window.__STUDIO__();
  const find = (n) => car.group.getObjectByName(n);
  const bb = (o) => { const b = new THREE.Box3().setFromObject(o); return [b.min.x,b.min.y,b.min.z,b.max.x,b.max.y,b.max.z].map(v=>+v.toFixed(3)); };
  const o = find('steering_red_lights');
  const w = find('steering_wheel');
  const res = {
    steering_red_lights: o ? { bb: bb(o), verts: o.geometry.attributes.position.count, mat: o.material.name, part: o.userData.part } : null,
    steering_wheel: w ? { bb: bb(w), pos: w.position.toArray().map(v=>+v.toFixed(3)), children: w.children?.length } : null,
    studioKeys: Object.keys(studio),
    rendererKeys: Object.keys(studio.renderer || {}).slice(0, 6),
  };
  if (o) {
    const p = o.geometry.attributes.position;
    const xs = [], ys = [], zs = [];
    for (let i=0;i<p.count;i++){ xs.push(p.getX(i)); ys.push(p.getY(i)); zs.push(p.getZ(i)); }
    const uniq = (a)=>[...new Set(a.map(v=>+v.toFixed(2)))].sort((x,y)=>x-y);
    res.ledXClusters = uniq(xs).slice(0, 30);
    res.ledYRange = [Math.min(...ys).toFixed(3), Math.max(...ys).toFixed(3)];
    res.ledZRange = [Math.min(...zs).toFixed(3), Math.max(...zs).toFixed(3)];
  }
  return res;
});
console.log(JSON.stringify(out, null, 2));
await browser.close();
