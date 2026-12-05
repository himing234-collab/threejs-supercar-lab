// BVH 接入后的回归检查：
//   node tools/verify.mjs            → 统计 + 性能 + 帧率
//   node tools/verify.mjs --shots    → 额外输出截图
// 需要先起 npm run dev。
import { chromium } from 'playwright-core';
import fs from 'node:fs';

const SHOTS = process.argv.includes('--shots');
const URL = 'http://127.0.0.1:5173/?nointro';

const browser = await chromium.launch({
  args: ['--use-angle=default', '--enable-gpu-rasterization', '--ignore-gpu-blocklist'],
});
const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
const errors = [];
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
page.on('pageerror', (e) => errors.push(`PAGEERROR: ${e.message}`));

await page.goto(URL, { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => document.documentElement.dataset.ready === 'true', null, { timeout: 90000 });
await page.waitForTimeout(1500);

// —— 1. 启动期统计 ——
const boot = await page.evaluate(() => ({
  bvh: window.__BVH__,
  warmupMs: window.__MODE_WARMUP__,
  indexed: window.__CAR__().selectable.filter((o) => o.geometry.boundsTree).length,
}));
console.log('BVH 构建  ', JSON.stringify(boot.bvh));
console.log('模式预热  ', `${boot.warmupMs}ms · ${boot.indexed} 个网格已挂 BVH`);

// —— 2. 拾取 A/B ——
const pick = await page.evaluate(() => {
  const car = window.__CAR__();
  const studio = window.__STUDIO__();
  const THREE = window.__THREE__;
  const ray = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  const meshes = car.selectable;
  const cast = (times) => {
    let hits = 0;
    const t0 = performance.now();
    for (let i = 0; i < times; i++) {
      const a = (i / times) * 6.283;
      ndc.set(Math.cos(a) * 0.16, Math.sin(a) * 0.1);
      ray.setFromCamera(ndc, studio.camera);
      if (ray.intersectObjects(meshes, false)[0]) hits++;
    }
    return { per: +((performance.now() - t0) / times).toFixed(3), hits };
  };
  ndc.set(0, 0);
  ray.setFromCamera(ndc, studio.camera);
  const first = ray.intersectObjects(meshes, false)[0];
  const withBVH = cast(60);
  const saved = meshes.map((m) => m.geometry?.boundsTree ?? null);
  meshes.forEach((m) => { if (m.geometry) m.geometry.boundsTree = null; });
  const without = cast(60);
  meshes.forEach((m, i) => { if (m.geometry && saved[i]) m.geometry.boundsTree = saved[i]; });
  return {
    centerHit: first ? `${first.object.name}/${first.object.userData.part}` : 'miss',
    withBVH, without,
    speedup: +(without.per / withBVH.per).toFixed(0),
  };
});
console.log('拾取      ', `BVH ${pick.withBVH.per}ms/次 · 原生 ${pick.without.per}ms/次 · ${pick.speedup}× · 中心命中 ${pick.centerHit}`);

// —— 3. 剖面求解耗时 ——
const cut = await page.evaluate(() => {
  const car = window.__CAR__();
  const studio = window.__STUDIO__();
  const THREE = window.__THREE__;
  const box = new THREE.Box3().setFromObject(car.vehicle);
  const times = [];
  let empty = 0;
  for (let i = 1; i <= 24; i++) {
    const y = box.min.y + (box.max.y - box.min.y) * (i / 25);
    const t0 = performance.now();
    const profile = car.cutProfile(studio.camera, y);
    times.push(performance.now() - t0);
    if (!profile) empty++;
    else if (profile.includes(null)) empty++;
  }
  times.sort((a, b) => a - b);
  return {
    avg: +(times.reduce((a, b) => a + b, 0) / times.length).toFixed(2),
    p95: +times[Math.floor(times.length * 0.95)].toFixed(2),
    max: +times[times.length - 1].toFixed(2),
    emptyCalls: empty,
    total: times.length,
  };
});
console.log('剖面求解  ', `平均 ${cut.avg}ms · p95 ${cut.p95}ms · 24 个高度中 ${cut.emptyCalls} 次无解（走直线兜底）`);

// —— 4. 帧率 A/B ——
async function measure(key, waitMs) {
  await page.evaluate(() => {
    window.__FPS__ = window.__FPS__ || { frames: [], last: 0 };
    window.__FPS__.frames.length = 0;
    window.__FPS__.last = performance.now();
    if (!window.__FPS_HOOK__) {
      window.__FPS_HOOK__ = true;
      const tick = () => {
        const st = window.__FPS__;
        if (st.last) st.frames.push(performance.now() - st.last);
        st.last = performance.now();
        requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    }
  });
  await page.keyboard.press(key);
  await page.waitForTimeout(waitMs);
  return page.evaluate(() => {
    const f = window.__FPS__.frames.filter((v) => v > 0 && v < 900).sort((a, b) => a - b);
    const avg = f.reduce((a, b) => a + b, 0) / f.length;
    return {
      p50: +f[Math.floor(f.length * 0.5)].toFixed(1),
      p95: +f[Math.floor(f.length * 0.95)].toFixed(1),
      max: +f[f.length - 1].toFixed(1),
      fps: +(1000 / avg).toFixed(0),
    };
  });
}
// 头两次切换包含一次性预热开销，先跑两轮丢掉
await measure('g', 1300); await measure('r', 1300);
const curveOn = [
  ['g', '→ 蓝图'], ['r', '→ 实体'], ['x', '→ 透视'], ['r', '→ 实体'],
];
console.log('帧率（曲线开）');
for (const [key, label] of curveOn) {
  const s = await measure(key, 1300);
  console.log(`   ${label.padEnd(6)} p50 ${s.p50}ms · p95 ${s.p95}ms · max ${s.max}ms · ${s.fps}fps`);
  if (SHOTS) await page.screenshot({ path: `bvh-${label.replace(/[^\u4e00-\u9fa5]/g, '')}.png` });
}
await page.evaluate(() => { window.__FX_CURVE__ = false; });
const curveOff = [];
for (const [key, label] of curveOn) {
  const s = await measure(key, 1300);
  curveOff.push(`${label} p50 ${s.p50} · p95 ${s.p95}`);
}
console.log('帧率（曲线关）', curveOff.join(' | '));
await page.evaluate(() => { window.__FX_CURVE__ = true; });

console.log('控制台错误', errors.length ? errors.slice(0, 5) : '无');
await browser.close();
