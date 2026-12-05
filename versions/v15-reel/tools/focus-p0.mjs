// AETHER–01 P0 验收：真实点击聚焦闭环、专属镜头、取消/复原、四态联动
// 用法：node tools/focus-p0.mjs [shotTag]
import { chromium } from 'playwright-core';
import { mkdirSync, writeFileSync } from 'node:fs';

const tag = process.argv[2] || 'p0';
mkdirSync('public/_cmp', { recursive: true });
const browser = await chromium.launch({ args: ['--use-angle=default', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const errs = [];
page.on('pageerror', (e) => errs.push(e.message));
page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });

await page.goto('http://127.0.0.1:5173/?nointro', { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => document.documentElement.dataset.ready === 'true', null, { timeout: 180000 });
await page.waitForTimeout(900);

// V2.0 之后镜头时长随距离自适应（1–5s），固定 sleep 不再可靠：
// 统一等 rig 收镜，最多 8s。
const settle = async () => {
  await page.waitForFunction(() => !window.__F8_LAB__.shotActive(), null, { timeout: 8000 }).catch(() => {});
  await page.waitForTimeout(160);
};
const results = {};
const state = () => page.evaluate(() => window.__F8_LAB__.getState());
const snap = () => page.evaluate(() => {
  const s = window.__STUDIO__();
  return {
    pos: s.camera.position.toArray().map((n) => +n.toFixed(3)),
    target: s.controls.target.toArray().map((n) => +n.toFixed(3)),
    fov: +s.camera.fov.toFixed(2),
    enabled: s.controls.enabled,
  };
});

// 1) 注册表 / 代理 / 实例对象集合
results.registry = await page.evaluate(() => {
  const lab = window.__F8_LAB__;
  const car = window.__CAR__();
  return {
    proxies: lab.proxies(),
    proxyHidden: car.pickProxies.every((o) => o.material.visible === false),
    objectCounts: Object.fromEntries(
      ['headlight.left', 'wheel.FL', 'door.left', 'engine.cover', 'steering.wheel', 'diffuser.rear']
        .map((id) => [id, lab.partObjects(id)])
    ),
  };
});

// 2) 点击即聚焦：左大灯，1.5s 镜头到位 + 单侧点亮
const before = await snap();
await page.evaluate(() => window.__F8_LAB__.focus('headlight.left'));
await settle();
results.headlight = {
  shot: await snap(),
  state: await state(),
  beams: await page.evaluate(() => {
    const car = window.__CAR__();
    const lights = car.group.children.filter((o) => o.isSpotLight).map((o) => +o.intensity.toFixed(1));
    return { lights, mode: car.getState().headlightMode };
  }),
};
await page.screenshot({ path: `public/_cmp/${tag}-headlight.png` });

// 3) 连点同一部件 → 退出，弧线回程后精确复原
await page.evaluate(() => window.__F8_LAB__.focus('headlight.left'));
await settle();
results.restore = {
  camera: await snap(), before,
  state: await state(),
  materials: await page.evaluate(() => {
    const car = window.__CAR__();
    return {
      ghostLeft: car.selectable.filter((o) => o.material?.name === 'Ghost' || o.userData.focusSaved).length,
      savedKeys: car.selectable.filter((o) => o.userData.focusSaved).length,
      headlightMode: car.getState().headlightMode,
    };
  }),
};

// 4) 点不同部件可靠取消前一个镜头
await page.evaluate(() => window.__F8_LAB__.focus('engine.cover'));
await page.waitForTimeout(160);
await page.evaluate(() => window.__F8_LAB__.focus('wheel.FR'));
await settle();
results.switch = { state: await state(), camera: await snap() };
await page.screenshot({ path: `public/_cmp/${tag}-wheel.png` });

// 5) ESC 退出聚焦
await page.keyboard.press('Escape');
await settle();
results.esc = await state();

// 6) 四态在聚焦特写里可切，镜头不动
await page.evaluate(() => window.__F8_LAB__.focus('engine.cover'));
await settle();
const camBeforeMode = await snap();
await page.keyboard.press('g');
await page.waitForTimeout(500);
results.modeInFocus = {
  camBeforeMode,
  camAfterMode: await snap(),
  state: await state(),
};
await page.screenshot({ path: `public/_cmp/${tag}-blueprint-focus.png` });
await page.keyboard.press('g');
await page.waitForTimeout(400);
await page.keyboard.press('Escape');
await settle();

// 7) 拖拽打断镜头导演
await page.evaluate(() => window.__F8_LAB__.focus('door.left'));
await page.waitForTimeout(260);
await page.mouse.move(720, 400);
await page.mouse.down();
await page.mouse.move(840, 430, { steps: 6 });
await page.mouse.up();
await page.waitForTimeout(200);
results.dragCancel = { state: await state(), camera: await snap() };
await page.evaluate(() => window.__F8_LAB__.exitFocus());
await settle();

// 8) 真实鼠标点击：挑一个投影落在 canvas 上的拾取代理，验证代理命中
results.realClick = await page.evaluate(() => {
  const T = window.__THREE__;
  const s = window.__STUDIO__();
  const car = window.__CAR__();
  car.group.updateMatrixWorld(true);
  const rect = s.renderer.domElement.getBoundingClientRect();
  // 代理之间会互相遮挡（制动盒在轮毂盒里），按离相机的距离从近到远试
  const sorted = car.pickProxies
    .map((o) => ({ o, d: o.getWorldPosition(new T.Vector3()).distanceTo(s.camera.position) }))
    .sort((a, b) => a.d - b.d)
    .map((x) => x.o);
  for (const proxy of sorted) {
    const p = proxy.getWorldPosition(new T.Vector3()).project(s.camera);
    const x = rect.left + (p.x + 1) * 0.5 * rect.width;
    const y = rect.top + (1 - p.y) * 0.5 * rect.height;
    const el = document.elementFromPoint(x, y);
    if (el && el.tagName === 'CANVAS' && p.z < 1) {
      return { id: proxy.userData.partId, x: Math.round(x), y: Math.round(y), hit: el.tagName };
    }
  }
  return null;
});
if (results.realClick) {
  await page.mouse.click(results.realClick.x, results.realClick.y);
  await settle();
  results.realClick.focused = (await state()).focused;
  await page.screenshot({ path: `public/_cmp/${tag}-realclick.png` });
}

// 9) 帧率（聚焦态稳定后 1 秒）
const fps = await page.evaluate(() => new Promise((resolve) => {
  let n = 0; const t0 = performance.now();
  const tick = () => { n++; if (performance.now() - t0 < 1000) requestAnimationFrame(tick); else resolve(n); };
  requestAnimationFrame(tick);
}));
results.fps = fps;

// 10) 窄屏构图
await page.setViewportSize({ width: 1024, height: 768 });
await page.waitForTimeout(600);
results.narrow = await page.evaluate(() => ({
  overflowX: document.documentElement.scrollWidth > innerWidth,
  dockWidth: Math.round(document.querySelector('.command-dock').getBoundingClientRect().width),
}));
await page.screenshot({ path: `public/_cmp/${tag}-1024.png` });

results.errors = errs.slice(0, 8);
writeFileSync(`public/_cmp/${tag}-result.json`, JSON.stringify(results, null, 2));
console.log(JSON.stringify(results, null, 2));
console.log('ERRORS', errs.length ? errs.slice(0, 6) : 'none');
await browser.close();
