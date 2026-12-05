import { chromium } from 'playwright-core';

const URL = process.argv[2] || 'http://127.0.0.1:4173/?nointro';
const browser = await chromium.launch({ args: ['--use-angle=default', '--ignore-gpu-blocklist'] });
const errors = [];

async function session(label, viewport, opts = {}) {
  const page = await browser.newPage({ viewport, deviceScaleFactor: opts.scale || 1 });
  page.on('console', (m) => { if (m.type() === 'error') errors.push(`[${label}] ${m.text()}`); });
  page.on('pageerror', (e) => errors.push(`[${label}] ${e.message}`));
  if (opts.mobile) await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.goto(URL, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => document.documentElement.dataset.ready === 'true', null, { timeout: 120000 });
  await page.waitForTimeout(1500);
  const boot = await page.evaluate(() => ({
    bvh: window.__BVH__,
    mode: window.__F8_LAB__.getState().mode,
  }));

  const seq = opts.mobile ? ['g', 'r'] : ['g', 'r', 'x', 'r'];
  for (const key of seq) {
    await page.keyboard.press(key);
    await page.waitForTimeout(1400);
  }
  // 连点压力：不等待，直接连切
  for (const key of seq) {
    await page.keyboard.press(key);
    await page.waitForTimeout(70);
  }
  await page.waitForTimeout(1500);
  const state = await page.evaluate(() => ({
    mode: window.__F8_LAB__.getState().mode,
    applied: window.__F8_LAB__.getState().applied,
    revealActive: window.__F8_LAB__.getState().revealActive,
    calls: window.__F8_LAB__.getState().calls,
  }));
  console.log(label, JSON.stringify({ bvh: boot.bvh?.meshes, triangles: boot.bvh?.triangles, ...state }));
  await page.screenshot({ path: `final-${label}.png` });
  await page.close();
}

await session('desktop', { width: 1440, height: 900 });
await session('mobile', { width: 390, height: 844 }, { mobile: true, scale: 2 });

// reduced-motion 降级
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
page.on('pageerror', (e) => errors.push(`[calm] ${e.message}`));
await page.emulateMedia({ reducedMotion: 'reduce' });
await page.goto(URL, { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => document.documentElement.dataset.ready === 'true', null, { timeout: 120000 });
await page.waitForTimeout(1200);
await page.keyboard.press('g');
await page.waitForTimeout(900);
console.log('calm', JSON.stringify(await page.evaluate(() => ({
  mode: window.__F8_LAB__.getState().mode,
  root: document.querySelector('#mode-fx')?.className || '',
}))));
await page.screenshot({ path: 'final-calm.png' });

console.log('ERRORS:', errors.length ? errors.slice(0, 6) : 'none');
await browser.close();
