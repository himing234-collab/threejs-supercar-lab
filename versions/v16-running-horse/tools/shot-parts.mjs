// 逐一截图所有专属机位，供构图验收：node tools/shot-parts.mjs [tag]
import { chromium } from 'playwright-core';
import { mkdirSync } from 'node:fs';

const tag = process.argv[2] || 'parts';
const IDS = [
  'headlight.left', 'headlight.right', 'wheel.FL', 'wheel.RR',
  'door.left', 'engine.cover', 'steering.wheel', 'diffuser.rear',
];
mkdirSync('public/_cmp', { recursive: true });
const browser = await chromium.launch({ args: ['--use-angle=default', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const errs = [];
page.on('pageerror', (e) => errs.push(e.message));
await page.goto('http://127.0.0.1:5173/?nointro', { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => document.documentElement.dataset.ready === 'true', null, { timeout: 180000 });
await page.waitForTimeout(900);

for (const id of IDS) {
  await page.evaluate((x) => window.__F8_LAB__.focus(x, { force: true }), id);
  await page.waitForTimeout(2250);   // 1.5s 镜头 + 车门 damp 开到位
  await page.screenshot({ path: `public/_cmp/${tag}-${id.replace('.', '-')}.png` });
  await page.evaluate(() => window.__F8_LAB__.exitFocus());
  await page.waitForTimeout(1000);
  console.log('shot', id);
}
console.log('ERRORS', errs.length ? errs.slice(0, 4) : 'none');
await browser.close();
