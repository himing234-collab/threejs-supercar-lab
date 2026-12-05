import { chromium } from 'playwright-core';

const url = process.argv[2] || 'http://127.0.0.1:5173/?nointro';
const tag = process.argv[3] || 'base';

const browser = await chromium.launch({ args: ['--use-angle=default', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const errs = [];
page.on('pageerror', (e) => errs.push(e.message));
page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });

const t0 = Date.now();
await page.goto(url, { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => document.documentElement.dataset.ready === 'true', null, { timeout: 180000 });
const readyMs = Date.now() - t0;
await page.waitForTimeout(1500);

// 每帧累计 draw call：info 每帧会被自动重置，所以在 studio.render 前后取差值
await page.evaluate(() => {
  const s = window.__STUDIO__();
  const r = s.renderer.info;
  r.autoReset = false;
  const orig = s.render.bind(s);
  window.__CALLS__ = 0;
  window.__FRAME_TRIS__ = 0;
  s.render = () => {
    r.reset();
    orig();
    window.__CALLS__ = r.render.calls;
    window.__FRAME_TRIS__ = r.render.triangles;
  };
});
await page.waitForTimeout(400);

const info = () => page.evaluate(() => {
  const s = window.__STUDIO__();
  const r = s.renderer.info;
  const car = window.__CAR__();
  let meshes = 0;
  let tris = 0;
  car?.vehicle?.traverse?.((o) => {
    if (!o.isMesh || o.name.startsWith('__bp')) return;
    meshes++;
    const g = o.geometry;
    tris += g.index ? g.index.count / 3 : (g.attributes.position?.count || 0) / 3;
  });
  return {
    mode: window.__F8_LAB__?.getState?.().mode,
    calls: window.__CALLS__,
    frameTris: window.__FRAME_TRIS__,
    programs: r.programs?.length ?? null,
    geometries: r.memory.geometries,
    textures: r.memory.textures,
    carMeshes: meshes,
    carTris: Math.round(tris),
  };
});

const solid = await info();

// 帧率
const fps = await page.evaluate(async () => {
  const frames = [];
  let last = performance.now();
  await new Promise((resolve) => {
    let n = 0;
    const tick = () => {
      const now = performance.now();
      frames.push(now - last);
      last = now;
      if (++n < 120) requestAnimationFrame(tick); else resolve();
    };
    requestAnimationFrame(tick);
  });
  const f = frames.slice(5).sort((a, b) => a - b);
  const pick = (p) => f[Math.floor(f.length * p)];
  return { p50: +pick(0.5).toFixed(2), p95: +pick(0.95).toFixed(2), fps: Math.round(1000 / pick(0.5)) };
});

await page.keyboard.press('g');
await page.waitForTimeout(1600);
const bp = await info();
await page.keyboard.press('r');
await page.waitForTimeout(1600);

const res = { tag, readyMs, solid, blueprint: bp, fps, errs };
console.log(JSON.stringify(res, null, 1));
await browser.close();
