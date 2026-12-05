// 几何勘察：为「Lexan 引擎盖」和「换挡灯」找数据。
//   node tools/probe-geo.mjs
// 需要先起 npm run dev。
import { chromium } from 'playwright-core';
import fs from 'node:fs';

const browser = await chromium.launch({
  args: ['--use-angle=default', '--enable-gpu-rasterization', '--ignore-gpu-blocklist'],
});
const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
await page.goto('http://127.0.0.1:5173/?nointro', { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => document.documentElement.dataset.ready === 'true', null, { timeout: 90000 });
await page.waitForTimeout(1200);

const data = await page.evaluate(() => {
  const car = window.__CAR__();
  const THREE = window.__THREE__;
  const all = [];
  car.vehicle.traverse((o) => { if (o.isMesh) all.push(o); });

  const fmt = (b) => [
    +b.min.x.toFixed(3), +b.min.y.toFixed(3), +b.min.z.toFixed(3),
    +b.max.x.toFixed(3), +b.max.y.toFixed(3), +b.max.z.toFixed(3),
  ];

  const whole = new THREE.Box3().setFromObject(car.vehicle);

  const meshes = all.map((m) => {
    const b = new THREE.Box3().setFromObject(m);
    const g = m.geometry;
    return {
      name: m.name || '(anon)',
      parent: m.parent?.name || null,
      part: m.userData.part ?? null,
      mat: m.material?.name ?? null,
      verts: g?.attributes?.position?.count ?? 0,
      tris: g?.index ? g.index.count / 3 : (g?.attributes?.position?.count ?? 0) / 3,
      bb: fmt(b),
    };
  });

  // —— body 上表面轮廓（z 向分桶，取每桶最高点与中线最高点）——
  const body = all.find((m) => /body/.test(m.name)) || null;
  let profile = null;
  if (body) {
    const pos = body.geometry.attributes.position;
    const mw = body.matrixWorld;
    const v = new THREE.Vector3();
    const bins = new Map();
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i).applyMatrix4(mw);
      const k = Math.round(v.z * 10) / 10;
      let b = bins.get(k);
      if (!b) { b = { yMax: -99, yMid: -99, xMin: 99, xMax: -99, xAtYMax: 0, n: 0 }; bins.set(k, b); }
      b.n++;
      if (v.y > b.yMax) { b.yMax = v.y; b.xAtYMax = v.x; }
      if (v.y > b.yMid && Math.abs(v.x) < 0.07) b.yMid = v.y;
      if (v.x < b.xMin) b.xMin = v.x;
      if (v.x > b.xMax) b.xMax = v.x;
    }
    profile = {
      mesh: body.name,
      verts: pos.count,
      mat: body.material?.name,
      rows: [...bins.entries()].sort((a, b) => a[0] - b[0]).map(([z, b]) => ({
        z, yMax: +b.yMax.toFixed(3), yMid: +b.yMid.toFixed(3),
        xAtYMax: +b.xAtYMax.toFixed(3),
        xMin: +b.xMin.toFixed(3), xMax: +b.xMax.toFixed(3), n: b.n,
      })),
    };
  }

  // —— steering_red_lights 细节 ——
  const sl = all.find((m) => /steering_red_lights/.test(m.name));
  let leds = null;
  if (sl) {
    const g = sl.geometry;
    const pos = g.attributes.position;
    const mw = sl.matrixWorld;
    const v = new THREE.Vector3();
    // 局部包围盒（未变换）→ 判断沿哪根轴排布
    g.computeBoundingBox();
    const lb = g.boundingBox;
    const localSize = [+(lb.max.x - lb.min.x).toFixed(3), +(lb.max.y - lb.min.y).toFixed(3), +(lb.max.z - lb.min.z).toFixed(3)];
    // 世界空间：按 12 段分桶统计（用于分段点亮）
    const worldPts = [];
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i).applyMatrix4(mw);
      worldPts.push([+v.x.toFixed(3), +v.y.toFixed(3), +v.z.toFixed(3)]);
    }
    const wb = new THREE.Box3().setFromObject(sl);
    leds = {
      name: sl.name, verts: pos.count, tris: g.index ? g.index.count / 3 : pos.count / 3,
      mat: sl.material?.name, part: sl.userData.part,
      localBox: [lb.min.toArray().map((n) => +n.toFixed(3)), lb.max.toArray().map((n) => +n.toFixed(3))],
      localSize, worldBox: fmt(wb),
      // 连通性线索：顶点在局部空间的分布范围
      sample: worldPts.slice(0, 6),
    };
  }

  // —— 座舱/引擎舱相关件 ——
  const hints = meshes.filter((m) => /grill|interior_dark|chrome|lights_red|interior_light|carpet|glass/.test(m.name));

  return {
    whole: fmt(whole),
    meshCount: all.length,
    meshes,
    bodyProfile: profile,
    leds,
    hints,
  };
});

fs.writeFileSync('probe-geo.json', JSON.stringify(data, null, 2));
console.log('整车包围盒', data.whole);
console.log('网格数', data.meshCount);
console.log('\n=== body 上表面轮廓（z / 最高y / 中线最高y / 最高点x）===');
if (data.bodyProfile) {
  for (const r of data.bodyProfile.rows) {
    if (r.n < 20) continue;
    console.log(`z=${String(r.z).padStart(6)}  yMax=${String(r.yMax).padStart(6)}  yMid=${String(r.yMid).padStart(6)}  xAtYMax=${String(r.xAtYMax).padStart(6)}  x∈[${r.xMin}, ${r.xMax}]  n=${r.n}`);
  }
  console.log('body mesh:', data.bodyProfile.mesh, '| verts', data.bodyProfile.verts, '| mat', data.bodyProfile.mat);
} else console.log('未找到 body');
console.log('\n=== steering_red_lights ===');
console.log(JSON.stringify(data.leds, null, 2));
console.log('\n=== 相关件 ===');
for (const h of data.hints) console.log(h.name.padEnd(22), 'bb', h.bb.join(','), '| verts', h.verts, '| mat', h.mat);
console.log('\n完整数据 → probe-geo.json');
await browser.close();
