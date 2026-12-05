// ISOLATE 单件研究台验收：进入、五层拆解、自由旋转、精确复原、窄屏
// 用法：node tools/isolate.mjs [shotTag]
import { chromium } from 'playwright-core';
import { mkdirSync, writeFileSync } from 'node:fs';

const tag = process.argv[2] || 'iso';
mkdirSync('public/_cmp', { recursive: true });
const browser = await chromium.launch({ args: ['--use-angle=default', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const errs = [];
page.on('pageerror', (e) => errs.push(e.message));
page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });

await page.goto('http://127.0.0.1:5173/?nointro', { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => document.documentElement.dataset.ready === 'true', null, { timeout: 180000 });
await page.waitForTimeout(900);

const results = {};
const snap = () => page.evaluate(() => {
  const s = window.__STUDIO__();
  return {
    pos: s.camera.position.toArray().map((n) => +n.toFixed(3)),
    target: s.controls.target.toArray().map((n) => +n.toFixed(3)),
    fov: +s.camera.fov.toFixed(2),
    enabled: s.controls.enabled,
    minDistance: +s.controls.minDistance.toFixed(2),
  };
});
const isoState = () => page.evaluate(() => window.__F8_LAB__.isolate.state());
const panel = () => page.evaluate(() => {
  const el = document.getElementById('isolation');
  return {
    hidden: el.hidden,
    layers: [...document.querySelectorAll('[data-iso-layer]')].map((b) => b.classList.contains('active')),
    state: document.getElementById('iso-layer-state')?.textContent,
    name: document.getElementById('iso-readout-name')?.textContent,
    dockHidden: getComputedStyle(document.querySelector('.command-dock')).display === 'none',
    hintHidden: document.getElementById('isolation-hint').hidden,
    overflowX: document.documentElement.scrollWidth > innerWidth,
  };
});

// 0) 初始：面板关闭、无提示
results.initial = { state: await isoState(), panel: await panel(), camera: await snap() };

// 0.5) 目录入口：动力系统必须在第一小节，且不出现滚动（否则用户找不到发动机）
results.catalogue = await page.evaluate(() => {
  const list = document.getElementById('parts-list');
  return {
    count: document.getElementById('component-count')?.textContent,
    sections: [...list.querySelectorAll('section h3')].map((h) => h.textContent.replace(/\s+/g, ' ').trim()),
    entries: [...list.querySelectorAll('[data-focus],[data-isolate]')].map((b) => ({
      text: b.querySelector('span')?.textContent,
      focus: b.dataset.focus || null,
      isolate: b.dataset.isolate || null,
    })),
    noScroll: list.scrollHeight <= list.clientHeight + 1,
  };
});

// 1) 聚焦动力总成 → 入口提示出现
await page.evaluate(() => window.__F8_LAB__.focus('engine.cover'));
await page.waitForTimeout(1800);
results.focusEngine = { panel: await panel(), state: await isoState() };

// 2) 进入研究台：整车退场、制图台出现、镜头到位
await page.evaluate(() => window.__F8_LAB__.isolate.enter());
await page.waitForTimeout(2000);
results.enter = { state: await isoState(), camera: await snap(), panel: await panel() };
await page.screenshot({ path: `public/_cmp/${tag}-closed.png` });

// 3) 单层：进气（03）
await page.evaluate(() => window.__F8_LAB__.isolate.layer(3));
await page.waitForTimeout(1100);
results.layerIntake = { state: await isoState(), panel: await panel() };
await page.screenshot({ path: `public/_cmp/${tag}-layer-intake.png` });

// 4) 全展开
await page.evaluate(() => window.__F8_LAB__.isolate.all());
await page.waitForTimeout(1200);
results.explodeAll = { state: await isoState(), panel: await panel() };
await page.screenshot({ path: `public/_cmp/${tag}-explode.png` });

// 5) 自由旋转：拖拽应改变机位，且 controls 保持可用
const beforeDrag = await snap();
await page.mouse.move(720, 430);
await page.mouse.down();
await page.mouse.move(900, 400, { steps: 14 });
await page.mouse.up();
await page.waitForTimeout(600);
const afterDrag = await snap();
results.rotate = {
  before: beforeDrag.pos, after: afterDrag.pos, enabled: afterDrag.enabled,
  moved: +Math.hypot(afterDrag.pos[0] - beforeDrag.pos[0], afterDrag.pos[2] - beforeDrag.pos[2]).toFixed(3),
};
await page.screenshot({ path: `public/_cmp/${tag}-rotate.png` });

// 6) 键盘 1–5 逐层（含合拢再点）
results.layers = [];
for (const i of [1, 2, 4, 5]) {
  await page.keyboard.press(String(i));
  await page.waitForTimeout(700);
  const s = await isoState();
  const p = s.progress || {};
  results.layers.push({ i, focus: s.focus, mode: s.mode, self: +((p[s.focus] ?? 0).toFixed(2)) });
}

// 7) 退出：相机 / 车辆 / 材质精确复原
await page.evaluate(() => window.__F8_LAB__.isolate.exit());
await page.waitForTimeout(1500);
results.exit = {
  state: await isoState(),
  camera: await snap(),
  panel: await panel(),
  residue: await page.evaluate(() => {
    const car = window.__CAR__();
    const study = window.__F8_LAB__.isolate.state();
    return {
      focusSaved: car.selectable.filter((o) => o.userData.focusSaved).length,
      carVisible: car.group.visible,
      studyMounted: study.mounted,
      headlightMode: car.getState().headlightMode,
    };
  }),
};
await page.screenshot({ path: `public/_cmp/${tag}-restored.png` });

// 8) 二次进入再退出，验证复原可重复
await page.evaluate(() => window.__F8_LAB__.focus('engine.bay'));
await page.waitForTimeout(1700);
await page.evaluate(() => window.__F8_LAB__.isolate.enter());
await page.waitForTimeout(1900);
const second = await isoState();
await page.evaluate(() => window.__F8_LAB__.isolate.exit());
await page.waitForTimeout(1400);
results.repeat = { entered: second.active, exited: await isoState(), camera: await snap() };

// 9) 帧率
results.fps = await page.evaluate(async () => {
  let frames = 0;
  const t0 = performance.now();
  await new Promise((resolve) => {
    const tick = () => {
      frames++;
      if (performance.now() - t0 > 1600) resolve();
      else requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
  return Math.round(frames * 1000 / (performance.now() - t0));
});

// 10) 窄屏：面板不溢出、不与底栏冲突
await page.setViewportSize({ width: 1024, height: 768 });
await page.waitForTimeout(400);
await page.evaluate(() => window.__F8_LAB__.focus('engine.cover'));
await page.waitForTimeout(1700);
await page.evaluate(() => window.__F8_LAB__.isolate.enter());
await page.waitForTimeout(1900);
results.narrow = await panel();
await page.screenshot({ path: `public/_cmp/${tag}-1024.png` });
await page.evaluate(() => window.__F8_LAB__.isolate.exit());
await page.waitForTimeout(1200);

results.errors = errs.slice(0, 8);
writeFileSync(`public/_cmp/${tag}-result.json`, JSON.stringify(results, null, 2));
console.log(JSON.stringify(results, null, 2));
await browser.close();
