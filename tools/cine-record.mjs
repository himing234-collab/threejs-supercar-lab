// 电影相机 V2.0 · 实机录屏 + 逐帧轨迹
// 用法：node tools/cine-record.mjs [url]
// 产出：public/_cmp/cine/*.webm / *.mp4 / trace.json
import { chromium } from 'playwright-core';
import { mkdirSync, writeFileSync } from 'node:fs';

const URL = process.argv[2] || 'http://127.0.0.1:5173/?trace=1';
const OUT = 'public/_cmp/cine';
mkdirSync(OUT, { recursive: true });

const browser = await chromium.launch({ args: ['--use-angle=default', '--ignore-gpu-blocklist', '--force-device-scale-factor=1'] });
const context = await browser.newContext({
  viewport: { width: 1440, height: 900 },
  recordVideo: { dir: OUT, size: { width: 1440, height: 900 } },
});
const page = await context.newPage();
const errs = [];
page.on('pageerror', (e) => errs.push(`PAGE ${e.message}`));
page.on('console', (m) => { if (m.type() === 'error') errs.push(`CONSOLE ${m.text()}`); });

await page.goto(URL, { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => document.documentElement.dataset.ready === 'true', null, { timeout: 180000 });
const t0 = Date.now();
const at = () => ((Date.now() - t0) / 1000).toFixed(2);

// 1) 完整开场（自动播放）
const marks = [];
async function mark(name) { marks.push({ name, at: +at() }); }
await mark('ready');
await page.waitForTimeout(14500);
await mark('opening-done');
await page.screenshot({ path: `${OUT}/f-opening-end.png` });

// 2) 六段验收镜头：大灯 / 轮毂 / 座舱 / 发动机独立展示 / 连续切换
// 走用户真实路径：目录/点击 → focusPart（含幽灵化、动作 cue、HUD 聚焦态）。
// 等 rig 真正收镜再截图，否则截到的是半路，验收表里的"停靠"也没被验证。
const settle = async (ms = 12000) => {
  await page.waitForFunction(() => !window.__F8_LAB__.shotActive(), null, { timeout: ms }).catch(() => {});
  await page.waitForTimeout(200);
};
async function shot(partId, hold, name) {
  await page.evaluate((s) => window.__F8_LAB__.focus(s), partId);
  await settle();
  await page.waitForTimeout(hold);
  await mark(name);
  await page.screenshot({ path: `${OUT}/f-${name}.png` });
  await page.evaluate(() => window.__F8_LAB__.exitFocus());
  await settle();
}
await shot('headlight.right', 700, 'headlight');
await shot('wheel.FR', 700, 'wheel');
await shot('brake.front', 700, 'brake');
await shot('duct.front', 700, 'duct');
await shot('door.left', 700, 'door');
await shot('cockpit.seat', 700, 'cockpit');
await shot('steering.wheel', 700, 'steering');
await shot('diffuser.rear', 1200, 'exhaust');

// 3) 发动机独立展示：先聚焦动力总成，再进研究台
await page.evaluate(() => window.__F8_LAB__.focus('engine.cover'));
await settle();
await page.waitForTimeout(700);
await page.screenshot({ path: `${OUT}/f-engine-close.png` });
await mark('engine-close');
await page.evaluate(() => window.__F8_LAB__.isolate.enter('engine'));
await page.waitForFunction(() => window.__F8_LAB__.isolate.state().active, null, { timeout: 12000 }).catch(() => {});
await settle();
await page.waitForTimeout(600);
await page.screenshot({ path: `${OUT}/f-study-enter.png` });
await mark('study-enter');
await page.waitForTimeout(1400);
await page.screenshot({ path: `${OUT}/f-study.png` });
await mark('study-hold');
await page.evaluate(() => window.__F8_LAB__.isolate.exit());
await page.waitForFunction(() => !window.__F8_LAB__.isolate.state().active, null, { timeout: 12000 }).catch(() => {});
await settle();
await page.screenshot({ path: `${OUT}/f-study-exit.png` });
await mark('study-exit');

// 4) 连续点击不同零件（打断 + 无回弹）
await page.evaluate(() => window.__F8_LAB__.focus('headlight.left'));
await page.waitForTimeout(600);
await page.evaluate(() => window.__F8_LAB__.focus('wheel.FR'));
await page.waitForTimeout(450);
await page.evaluate(() => window.__F8_LAB__.focus('door.right'));
await page.waitForTimeout(420);
await page.evaluate(() => window.__F8_LAB__.focus('steering.wheel'));
await page.waitForTimeout(3800);
await page.screenshot({ path: `${OUT}/f-rapid.png` });
await mark('rapid');
await page.evaluate(() => window.__F8_LAB__.exitFocus());
await settle();

// 5) 打断：镜头中途拖拽接管
await page.evaluate(() => window.__F8_LAB__.focus('wheel.FL'));
await page.waitForTimeout(700);
await page.mouse.move(720, 420);
await page.mouse.down();
await page.mouse.move(820, 440, { steps: 8 });
await page.mouse.up();
await page.waitForTimeout(500);
const takeover = await page.evaluate(() => ({
  rig: window.__F8_LAB__.cine.rig(),
  controls: window.__F8_LAB__.getState().controlsEnabled,
}));
await mark('takeover');

// 6) 调试台
await page.keyboard.press('c');
await page.waitForTimeout(700);
await page.screenshot({ path: `${OUT}/f-studio.png` });
await mark('studio');
await page.keyboard.press('c');

const trace = await page.evaluate(() => window.__F8_LAB__.cine.trace());
const state = await page.evaluate(() => ({
  fps: document.getElementById('fps-counter')?.textContent,
  calls: window.__F8_LAB__.getState().calls,
  safe: window.__F8_LAB__.cine.safeRect(),
}));
writeFileSync(`${OUT}/trace.json`, JSON.stringify({ marks, trace, state, takeover, errors: errs }, null, 0));
console.log('marks', JSON.stringify(marks));
console.log('state', JSON.stringify(state), 'takeover', JSON.stringify(takeover));
console.log('frames', trace.length, 'errors', errs.length ? errs.slice(0, 6) : 'none');

await context.close();
await browser.close();
