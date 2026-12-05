// 固定机位截图，用于优化前后像素级比对：node tools/shot-views.mjs <tag>
import { chromium } from 'playwright-core';
import { mkdirSync } from 'node:fs';

const tag = process.argv[2] || 'a';
const VIEWS = (process.env.VIEWS || 'front,side,interior,top').split(',');
const MODES = (process.env.MODES || 'solid,blueprint').split(',');

mkdirSync('public/_cmp', { recursive: true });
const browser = await chromium.launch({ args: ['--use-angle=default', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const errs = [];
page.on('pageerror', (e) => errs.push(e.message));

await page.goto('http://127.0.0.1:5173/?nointro', { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => document.documentElement.dataset.ready === 'true', null, { timeout: 180000 });
await page.waitForTimeout(1200);

// 关掉阻尼与自动运镜，保证机位完全一致
await page.evaluate(() => {
  const s = window.__STUDIO__();
  s.controls.enableDamping = false;
});

for (const mode of MODES) {
  const key = mode === 'solid' ? 'r' : mode === 'blueprint' ? 'g' : 'x';
  await page.keyboard.press(key);
  await page.waitForTimeout(1500);
  for (const view of VIEWS) {
    await page.evaluate((v) => window.__STUDIO__().setView(v, true), view);
    await page.waitForTimeout(700);
    await page.screenshot({ path: `public/_cmp/${tag}-${mode}-${view}.png` });
  }
}

console.log(`${tag} 完成，错误 ${errs.length ? errs.slice(0, 2) : '无'}`);
await browser.close();
