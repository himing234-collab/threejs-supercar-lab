import { chromium } from 'playwright-core';
const browser = await chromium.launch({ args: ['--use-angle=default'] });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 });
await page.goto('http://127.0.0.1:5173/?nointro', { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => document.documentElement.dataset.ready === 'true', null, { timeout: 90000 });
await page.waitForTimeout(1800);
const read = () => page.evaluate(() => {
  const b = document.querySelector('#lights-button');
  return { text: b.querySelector('span')?.textContent, beam: b.dataset.beam, pressed: b.getAttribute('aria-pressed') };
});
console.log('初始   ', JSON.stringify(await read()));
for (const step of ['近光', '远光', '关闭']) {
  await page.keyboard.press('l');
  await page.waitForTimeout(600);
  console.log(step.padEnd(6), JSON.stringify(await read()));
}
// 截按钮特写
await page.keyboard.press('l'); await page.waitForTimeout(400);
await page.keyboard.press('l'); await page.waitForTimeout(800);
const box = await page.locator('.action-controls').boundingBox();
if (box) await page.screenshot({ path: 'lights-shots/U1-buttons-high.png', clip: { x: box.x - 6, y: box.y - 6, width: box.width + 12, height: box.height + 12 } });
await browser.close();
