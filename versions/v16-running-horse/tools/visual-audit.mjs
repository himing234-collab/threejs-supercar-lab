// 视觉验收：10 个电影级机位 + 构图安全区测量 + 性能采样
// 用法：node tools/visual-audit.mjs <tag>   （需要 dev 服务器 5173）
import { chromium } from 'playwright-core';
import { mkdirSync, writeFileSync } from 'node:fs';

const tag = process.argv[2] || 'v10';
const OUT = 'public/_cmp';
mkdirSync(OUT, { recursive: true });

const browser = await chromium.launch({ channel: 'msedge', args: ['--use-angle=default', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
const errs = [];
page.on('pageerror', (e) => errs.push(e.message));
page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });

await page.goto('http://127.0.0.1:5173/?nointro', { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => document.documentElement.dataset.ready === 'true', null, { timeout: 180000 });
await page.waitForTimeout(1600);
await page.evaluate(() => { window.__STUDIO__().controls.enableDamping = false; });

// HUD 隐藏（纯净摄影画面）
const HIDE = () => {
  const sel = ['.side-panel', '.command-dock', '.hero-title', '.system-footer', '.feature-toggles', '.model-caption', '.isolation-hint', '.part-label'];
  const st = document.createElement('style');
  st.id = '__audit_hide';
  st.textContent = sel.map((s) => `${s}{display:none!important}`).join('');
  document.head.appendChild(st);
};
const SHOW = () => document.getElementById('__audit_hide')?.remove();

// 车模在屏幕上的占比 + 是否落在安全区内（左右面板内侧、控制台上沿以上）
const measure = () => {
  const T = window.__THREE__;
  const car = window.__CAR__();
  const studio = window.__STUDIO__();
  const cam = studio.camera;
  // 只用真实车身网格：group 里还有拾取代理、体积光束等辅助体，会把包围盒撑爆
  const box = new T.Box3();
  const tmp = new T.Box3();
  car.selectable.forEach((o) => {
    if (!o.visible || !o.geometry) return;
    if (!o.geometry.boundingBox) o.geometry.computeBoundingBox();
    tmp.copy(o.geometry.boundingBox).applyMatrix4(o.matrixWorld);
    box.union(tmp);
  });
  const v = new T.Vector3();
  let minX = 1e9, minY = 1e9, maxX = -1e9, maxY = -1e9, any = false;
  for (let i = 0; i < 8; i++) {
    v.set(i & 1 ? box.max.x : box.min.x, i & 2 ? box.max.y : box.min.y, i & 4 ? box.max.z : box.min.z);
    v.project(cam);
    if (v.z > 1) continue;                       // 相机背后，投影会翻转
    any = true;
    const x = (v.x * 0.5 + 0.5) * innerWidth;
    const y = (-v.y * 0.5 + 0.5) * innerHeight;
    minX = Math.min(minX, x); maxX = Math.max(maxX, x);
    minY = Math.min(minY, y); maxY = Math.max(maxY, y);
  }
  const rect = (s) => { const e = document.querySelector(s); if (!e) return null; const r = e.getBoundingClientRect(); return { l: Math.round(r.left), r: Math.round(r.right), t: Math.round(r.top), b: Math.round(r.bottom) }; };
  const dock = rect('.command-dock');
  const left = rect('.components-panel') || rect('.side-panel');
  const right = rect('.specs-panel');
  const safe = { l: left ? left.r : 0, r: right ? right.l : innerWidth, t: 64, b: dock ? dock.t : innerHeight };
  if (!any) return { error: 'car behind camera' };
  return {
    carRect: { l: Math.round(minX), r: Math.round(maxX), t: Math.round(minY), b: Math.round(maxY) },
    safe,
    widthRatio: +((maxX - minX) / (safe.r - safe.l)).toFixed(3),
    heightRatio: +((maxY - minY) / (safe.b - safe.t)).toFixed(3),
    inside: minX >= safe.l - 2 && maxX <= safe.r + 2 && minY >= safe.t - 2 && maxY <= safe.b + 2,
    camY: +cam.position.y.toFixed(2),
    fov: +cam.fov.toFixed(1),
    dist: +cam.position.distanceTo(studio.controls.target).toFixed(2),
  };
};

const shot = async (name) => { await page.waitForTimeout(700); await page.screenshot({ path: `${OUT}/${tag}-${name}.png` }); };
const view = async (v) => { await page.evaluate((x) => window.__STUDIO__().setView(x, true), v); await page.waitForTimeout(650); };

const report = { tag, shots: {}, perf: {}, errors: [] };

// —— 1/2/3 三个整车机位 ——
for (const v of ['front', 'rear', 'side']) {
  await view(v);
  report.shots[v] = await page.evaluate(measure);
  await shot(v);
}

// —— 10 纯净画面（无 HUD）——
await view('front');
await page.evaluate(HIDE);
await shot('clean-hero');
await page.evaluate(SHOW);

// —— 4 大灯特写 / 5 轮毂 / 6 座舱 / 7 引擎舱 / 8 研究台 / 9 拆解 ——
// V2.0：镜头时长随距离自适应，等 rig 收镜再截图（最多 9s）
const settle = async (ms = 9000) => {
  await page.waitForFunction(() => !window.__F8_LAB__.shotActive(), null, { timeout: ms }).catch(() => {});
  await page.waitForTimeout(220);
};
const focus = async (id, name) => {
  await page.evaluate((x) => window.__F8_LAB__.focus(x), id);
  await settle();
  await shot(name);
};
await focus('headlight.left', 'headlight');
await focus('wheel.FR', 'wheel');
await focus('steering.wheel', 'cockpit');
await focus('engine.bay', 'engine');
await page.evaluate(() => window.__F8_LAB__.exitFocus());
await settle();

await page.evaluate(() => window.__F8_LAB__.openStudy('engine'));
await page.waitForFunction(() => window.__F8_LAB__.isolate.state().active, null, { timeout: 20000 }).catch(() => {});
await settle();
await page.waitForTimeout(600);
await shot('isolate-engine');
await page.evaluate(() => window.__F8_LAB__.isolate.exit());
await page.waitForFunction(() => !window.__F8_LAB__.isolate.state().active, null, { timeout: 12000 }).catch(() => {});
await settle();

await page.click('#explode-button');
await page.waitForTimeout(1800);
await shot('explode');
await page.click('#explode-button');
await page.waitForTimeout(1200);

// —— 性能与绘制 ——
report.perf = await page.evaluate(async () => {
  const s = window.__STUDIO__();
  const r = s.renderer;
  r.info.autoReset = false;
  r.info.reset();
  s.render();
  const frames = { calls: r.info.render.calls, tris: r.info.render.triangles };
  r.info.autoReset = true;
  const t0 = performance.now();
  let n = 0;
  await new Promise((res) => {
    const loop = () => { n++; if (performance.now() - t0 > 1500) return res(); requestAnimationFrame(loop); };
    requestAnimationFrame(loop);
  });
  return { ...frames, fps: Math.round(n / ((performance.now() - t0) / 1000)), pixelRatio: r.getPixelRatio(), exposure: r.toneMappingExposure };
});

report.errors = errs.slice(0, 6);
writeFileSync(`${OUT}/${tag}-audit.json`, JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, null, 2));
await browser.close();
