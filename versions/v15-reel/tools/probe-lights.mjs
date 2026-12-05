// 大灯灯罩精确测量：左右灯中心、宽度、朝向、法线。
//   node tools/probe-lights.mjs
import { chromium } from 'playwright-core';

const browser = await chromium.launch({
  args: ['--use-angle=default', '--enable-gpu-rasterization', '--ignore-gpu-blocklist'],
});
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
await page.goto('http://127.0.0.1:5173/?nointro', { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => document.documentElement.dataset.ready === 'true', null, { timeout: 90000 });
await page.waitForTimeout(1200);

const out = await page.evaluate(() => {
  const THREE = window.__THREE__;
  const car = window.__CAR__();
  const res = {};

  const analyse = (name) => {
    const m = car.vehicle.getObjectByName(name);
    if (!m) return null;
    const g = m.geometry;
    const pos = g.attributes.position;
    const nor = g.attributes.normal;
    const mw = m.matrixWorld;
    const v = new THREE.Vector3();
    const n = new THREE.Vector3();
    const nm = new THREE.Matrix3().getNormalMatrix(mw);

    // x 分桶（2cm）
    const bins = new Map();
    let nx = 0, ny = 0, nz = 0;
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i).applyMatrix4(mw);
      const k = Math.round(v.x * 50) / 50;
      let b = bins.get(k);
      if (!b) { b = { n: 0, yMin: 9, yMax: -9, zMin: 9, zMax: -9 }; bins.set(k, b); }
      b.n++;
      b.yMin = Math.min(b.yMin, v.y); b.yMax = Math.max(b.yMax, v.y);
      b.zMin = Math.min(b.zMin, v.z); b.zMax = Math.max(b.zMax, v.z);
      if (nor) {
        n.fromBufferAttribute(nor, i).applyMatrix3(nm).normalize();
        nx += n.x; ny += n.y; nz += n.z;
      }
    }
    const rows = [...bins.entries()].sort((a, b) => a[0] - b[0]);
    const total = pos.count;
    return {
      name, verts: total, tris: g.index ? g.index.count / 3 : total / 3,
      avgNormal: [+(nx / total).toFixed(3), +(ny / total).toFixed(3), +(nz / total).toFixed(3)],
      rows: rows.map(([x, b]) => ({ x, n: b.n, y: [+b.yMin.toFixed(3), +b.yMax.toFixed(3)], z: [+b.zMin.toFixed(3), +b.zMax.toFixed(3)] })),
      // 找出连续区间（灯口分段）
      spans: (() => {
        const out = []; let cur = null;
        for (const [x, b] of rows) {
          if (!cur || x - cur.x1 > 0.05) { if (cur) out.push(cur); cur = { x0: x, x1: x, n: b.n }; }
          else { cur.x1 = x; cur.n += b.n; }
        }
        if (cur) out.push(cur);
        return out.map((s) => ({ x0: +s.x0.toFixed(3), x1: +s.x1.toFixed(3), center: +((s.x0 + s.x1) / 2).toFixed(3), width: +(s.x1 - s.x0).toFixed(3), verts: s.n }));
      })(),
    };
  };

  res.lights = analyse('lights');
  res.leds = analyse('leds');

  // 车头方向射线：从正前方往里打，看命中的第一个件
  const ray = new THREE.Raycaster();
  const dir = new THREE.Vector3(0, 0, 1);
  const hits = [];
  for (const x of [-0.62, -0.55, -0.45, -0.3, 0, 0.3, 0.45, 0.55, 0.62]) {
    for (const y of [0.62, 0.67, 0.72]) {
      ray.set(new THREE.Vector3(x, y, -4), dir);
      const h = ray.intersectObject(car.vehicle, true)[0];
      hits.push({ x, y, hit: h ? h.object.name : null, z: h ? +h.point.z.toFixed(3) : null, dist: h ? +h.distance.toFixed(3) : null });
    }
  }
  res.rayHits = hits;

  return res;
});

const dump = (a) => {
  if (!a) return console.log('  未找到');
  console.log(`\n[${a.name}] verts ${a.verts} · tris ${a.tris} · 平均法线 (${a.avgNormal.join(', ')})`);
  console.log('连续区间：');
  for (const s of a.spans) console.log(`   x ${s.x0} → ${s.x1}  中心 ${s.center}  宽 ${s.width}m  (${s.verts} verts)`);
  console.log('x 分桶（只列有顶点的）：');
  console.log('   x      n    y范围            z范围');
  for (const r of a.rows) if (r.n > 2) console.log(`  ${String(r.x).padStart(6)} ${String(r.n).padStart(5)}   [${r.y[0]}, ${r.y[1]}]   [${r.z[0]}, ${r.z[1]}]`);
};

dump(out.lights);
dump(out.leds);
console.log('\n车头方向射线：');
for (const h of out.rayHits) console.log(`  x=${String(h.x).padStart(5)} y=${h.y}  → ${String(h.hit).padEnd(18)} z=${h.z}`);
await browser.close();
