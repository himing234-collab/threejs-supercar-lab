// 自动演示 v3 验收：起播 / 章节跳过 / 拖动交还 / 自然收尾 / 零 console
// 用法：先 npm run build，再 node tools/reel.mjs
import { chromium } from 'playwright-core';
const b = await chromium.launch({ args: ['--use-angle=default', '--ignore-gpu-blocklist'] });
const p = await b.newPage({ viewport: { width: 1440, height: 900 } });
const errs = [];
p.on('pageerror', (e) => errs.push(e.message));
p.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
const load = async () => {
  await p.goto('http://127.0.0.1:4173/?nointro', { waitUntil: 'domcontentloaded' });
  await p.waitForFunction(() => document.documentElement.dataset.ready === 'true', null, { timeout: 180000 });
  await p.waitForTimeout(800);
};
await load();
await p.click('#tour-button');
await p.waitForTimeout(1600);
console.log('start', await p.evaluate(() => ({
  active: window.__F8_LAB__.director?.()?.isActive(),
  c: window.__F8_LAB__.director?.()?.current?.(),
  space: window.__F8_LAB__.space(),
  mode: document.documentElement.dataset.mode,
})));

for (let i = 0; i < 3; i++) {
  await p.click('#dc-skip');
  await p.waitForTimeout(420);
}
console.log('skip3', await p.evaluate(() => ({
  c: window.__F8_LAB__.director?.()?.current?.(),
  space: window.__F8_LAB__.space(),
  mode: document.documentElement.dataset.mode,
  door: window.__CAR__()?.getState().doorsOpen,
  engine: window.__F8_LAB__.getState().engineOn,
})));

await p.mouse.move(700, 400);
await p.mouse.down();
await p.mouse.move(760, 430, { steps: 8 });
await p.mouse.up();
await p.waitForTimeout(700);
console.log('handoff', await p.evaluate(() => ({
  active: window.__F8_LAB__.director?.()?.isActive(),
  rig: window.__STUDIO__().rig.isActive(),
  controls: window.__STUDIO__().controls.enabled,
  space: window.__F8_LAB__.space(),
  mode: document.documentElement.dataset.mode,
})));

await load();
await p.click('#tour-button');
await p.waitForFunction(() => !window.__F8_LAB__.director?.()?.isActive(), null, { timeout: 70000 });
await p.waitForTimeout(450);
console.log('end', await p.evaluate(() => ({
  active: window.__F8_LAB__.director?.()?.isActive(),
  controls: window.__STUDIO__().controls.enabled,
  space: window.__F8_LAB__.space(),
  mode: document.documentElement.dataset.mode,
  engine: window.__F8_LAB__.getState().engineOn,
  door: window.__CAR__()?.getState().doorsOpen,
  exploded: window.__CAR__()?.getState().exploded,
})));
console.log('errors', errs.length ? errs.slice(0, 8) : 'none');
await b.close();
