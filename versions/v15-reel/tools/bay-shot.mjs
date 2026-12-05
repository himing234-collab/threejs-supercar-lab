// 整车 Lexan 舱下引擎实拍：冷机 / 点火热态 / 侧面
import { chromium } from 'playwright-core';
import { mkdirSync } from 'node:fs';

const OUT = 'public/_cmp/engine';
mkdirSync(OUT, { recursive: true });
const b = await chromium.launch({ args: ['--use-angle=default', '--ignore-gpu-blocklist'] });
const p = await b.newPage({ viewport: { width: 1440, height: 900 } });
const errs = [];
p.on('pageerror', (e) => errs.push(e.message));
p.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });

await p.goto('http://127.0.0.1:4173/?nointro', { waitUntil: 'domcontentloaded' });
await p.waitForFunction(() => document.documentElement.dataset.ready === 'true', null, { timeout: 180000 });
await p.waitForTimeout(900);

const settle = async (ms = 14000) => {
  await p.waitForFunction(() => !window.__F8_LAB__.shotActive(), null, { timeout: ms }).catch(() => {});
  await p.waitForTimeout(260);
};

await p.evaluate(() => window.__F8_LAB__.focus('engine.cover'));
await settle();
await p.waitForTimeout(600);
await p.screenshot({ path: `${OUT}/bay-cold.png` });
console.log('cold', JSON.stringify(await p.evaluate(() => window.__F8_LAB__.getState().calls)));

// 点火：热态随转速上升
await p.evaluate(() => document.querySelector('#start-button').click());
await p.waitForTimeout(3600);
await p.screenshot({ path: `${OUT}/bay-hot.png` });
const heat = await p.evaluate(() => window.__F8_LAB__.getState().engine);
console.log('engine', JSON.stringify(heat));

// 轰一脚油门看回火
await p.keyboard.down('Space');
await p.waitForTimeout(1200);
await p.keyboard.up('Space');
await p.waitForTimeout(500);
await p.screenshot({ path: `${OUT}/bay-rev.png` });

console.log('errors', errs.length ? errs.slice(0, 6) : 'none');
await b.close();
