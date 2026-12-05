// ISO-02 轮毂剖解台验收
// 覆盖：目录入口 → 聚焦 → 进入研究台 → 五层抽出 → 全展开 → 自由旋转 → 精确复原
import { chromium } from 'playwright-core';
import { mkdirSync, writeFileSync } from 'node:fs';

const tag = process.argv[2] || 'wheel';
const OUT = 'public/_cmp';
mkdirSync(OUT, { recursive: true });

const browser = await chromium.launch({ channel: 'msedge', args: ['--disable-gpu-sandbox'] });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const errs = [];
page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
page.on('pageerror', (e) => errs.push(String(e)));

// 首屏 GLB 冷载在本机实测 DCL 后约 30s 才触发 load，默认 30s 超时会误判失败。
// 下面已显式等 __F8_LAB__ 就绪，所以用 domcontentloaded + 放宽超时即可。
await page.goto('http://127.0.0.1:5173/?nointro', { waitUntil: 'domcontentloaded', timeout: 120000 });
await page.waitForFunction(() => !!(window.__F8_LAB__ && window.__CAR__?.()?.group), { timeout: 90000 });
await page.waitForTimeout(2400);

const state = () => page.evaluate(() => window.__F8_LAB__.getState());
const iso = () => page.evaluate(() => window.__F8_LAB__.isolate.state());
const cam = () => page.evaluate(() => ({
  pos: window.__STUDIO__().camera.position.toArray().map((v) => +v.toFixed(3)),
  fov: +window.__STUDIO__().camera.fov.toFixed(2),
  target: window.__STUDIO__().controls.target.toArray().map((v) => +v.toFixed(3)),
}));
const panel = () => page.evaluate(() => ({
  hidden: document.querySelector('#isolation').hidden,
  title: document.querySelector('#iso-title').textContent,
  accent: document.querySelector('#iso-accent').textContent,
  layers: [...document.querySelectorAll('[data-iso-layer]')].map((b) => ({
    on: b.classList.contains('active'),
    text: b.textContent.replace(/\s+/g, ' ').trim(),
  })),
  state: document.querySelector('#iso-layer-state').textContent,
  name: document.querySelector('#iso-readout-name').textContent,
  specs: document.querySelectorAll('#iso-specs-list > div').length,
  bars: document.querySelectorAll('#iso-bar > div').length,
  tip: document.querySelector('#iso-tip').textContent,
  overflowX: document.documentElement.scrollWidth > innerWidth,
}));

const results = {};

// 0) 目录入口
results.catalogue = await page.evaluate(() => {
  const entry = document.querySelector('[data-isolate="wheel"]');
  const focus = document.querySelector('[data-focus="wheel.FR"]');
  return {
    isolate: Boolean(entry),
    focus: Boolean(focus),
    count: document.querySelector('#component-count').textContent,
    sections: [...document.querySelectorAll('#parts-list h3')].map((h) => h.textContent.replace(/\s+/g, ' ').trim()),
  };
});

// 1) 聚焦右前轮 → 提示浮出
await page.evaluate(() => window.__F8_LAB__.focus('wheel.FR'));
await page.waitForTimeout(2100);
results.focus = {
  state: await state(),
  camera: await cam(),
  hint: await page.evaluate(() => ({
    hidden: document.querySelector('#isolation-hint').hidden,
    title: document.querySelector('#isolate-hint-title').textContent,
    sub: document.querySelector('#isolate-hint-sub').textContent,
  })),
};

// 2) 进入研究台
const before = await cam();
await page.evaluate(() => window.__F8_LAB__.isolate.enter('wheel'));
await page.waitForTimeout(2500);
results.enter = { state: await iso(), camera: await cam(), panel: await panel() };
await page.screenshot({ path: `${OUT}/${tag}-closed.png` });

// 3) 单层：03 中心锁 / 05 轮胎
await page.evaluate(() => window.__F8_LAB__.isolate.layer(3));
await page.waitForTimeout(1500);
results.layer3 = { state: await iso(), panel: await panel() };
await page.screenshot({ path: `${OUT}/${tag}-layer-hub.png` });

await page.evaluate(() => window.__F8_LAB__.isolate.layer(5));
await page.waitForTimeout(1500);
results.layer5 = { state: await iso(), panel: await panel() };
await page.screenshot({ path: `${OUT}/${tag}-layer-tire.png` });

// 4) 全展开
await page.evaluate(() => window.__F8_LAB__.isolate.all());
await page.waitForTimeout(1600);
results.explode = { state: await iso(), panel: await panel() };
await page.screenshot({ path: `${OUT}/${tag}-explode.png` });

// 5) 自由旋转
const moved = await page.evaluate(async () => {
  const studio = window.__STUDIO__();
  const before = studio.camera.position.toArray();
  studio.controls.enabled = true;
  studio.camera.position.set(2.1, 0.9, 0.4);
  studio.controls.target.set(0, 0.46, 0);
  studio.controls.update();
  await new Promise((r) => setTimeout(r, 300));
  const after = studio.camera.position.toArray();
  return { before, after, enabled: studio.controls.enabled };
});
results.rotate = moved;

// 6) 退出：相机 / 车辆 / 残留
await page.evaluate(() => window.__F8_LAB__.isolate.exit());
await page.waitForTimeout(2200);
results.exit = {
  state: await iso(),
  camera: await cam(),
  before,
  panel: await panel(),
  residue: await page.evaluate(() => {
    const car = window.__CAR__();
    return {
      carVisible: car.group.visible,
      focusSaved: car.selectable.filter((o) => o.userData.focusSaved).length,
      studyMounted: Boolean(window.__F8_LAB__.isolate.state().mounted),
      carStudyHidden: document.documentElement.dataset.isolate === 'false',
    };
  }),
};
await page.screenshot({ path: `${OUT}/${tag}-restored.png` });

// 7) 帧率
const fps = await page.evaluate(async () => {
  let frames = 0;
  const start = performance.now();
  await new Promise((resolve) => {
    const tick = () => {
      frames += 1;
      if (performance.now() - start > 1800) resolve();
      else requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
  return Math.round((frames * 1000) / (performance.now() - start));
});

results.fps = fps;
results.errors = errs;
writeFileSync(`${OUT}/${tag}-result.json`, JSON.stringify(results, null, 2));
console.log(JSON.stringify({
  enter: results.enter.state,
  layers: results.enter.panel.layers.length,
  title: results.enter.panel.title + results.enter.panel.accent,
  explode: results.explode.state.progress,
  exitCam: results.exit.camera,
  exitResidue: results.exit.residue,
  fps,
  errors: errs,
}, null, 1));
await browser.close();
