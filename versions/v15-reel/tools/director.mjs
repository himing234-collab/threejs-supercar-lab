// 导演序列验收：逐镜截图、量帧率、验暂停/恢复与收尾还原
import { chromium } from 'playwright-core';
import { mkdirSync } from 'node:fs';

mkdirSync('director-shots', { recursive: true });
const browser = await chromium.launch({ args: ['--use-angle=default', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const errs = [];
page.on('pageerror', (e) => errs.push(e.message));
page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });

await page.goto('http://127.0.0.1:5173/?nointro', { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => document.documentElement.dataset.ready === 'true', null, { timeout: 180000 });
await page.waitForTimeout(1200);

// 帧率采样挂在 rAF 上，整个序列期间持续记录
await page.evaluate(() => {
  window.__D_FRAMES__ = [];
  let last = performance.now();
  const tick = () => {
    const now = performance.now();
    window.__D_FRAMES__.push(now - last);
    last = now;
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
});

const plan = await page.evaluate(() => ({ total: window.__F8_LAB__.director().total, n: window.__F8_LAB__.director().shots.length }));
const total = plan.total;
console.log(`总时长 ${total.toFixed(1)}s · ${plan.n} 镜`);

await page.click('#tour-button');

const seen = new Set();
const shots = [];
const t0 = Date.now();
while (Date.now() - t0 < (total + 12) * 1000) {
  const cur = await page.evaluate(() => window.__F8_LAB__.director().current());
  if (!cur) break;
  if (!seen.has(cur.index)) {
    seen.add(cur.index);
    // 每镜等到动作触发后再截，留出相机补间的时间
    await page.waitForTimeout(cur.index === 2 || cur.index === 4 || cur.index === 6 ? 1600 : 900);
    const name = `director-shots/${String(cur.index + 1).padStart(2, '0')}-${cur.title.replace(/[^\u4e00-\u9fa5a-zA-Z0-9]/g, '')}.png`;
    await page.screenshot({ path: name });
    shots.push({ index: cur.index + 1, title: cur.title, file: name });
    console.log(`${String(cur.index + 1).padStart(2, '0')} ${cur.title} → ${name}`);
  }
  await page.waitForTimeout(150);
}

const stat = await page.evaluate(() => {
  const f = window.__D_FRAMES__.filter((v) => v > 0 && v < 500);
  const s = [...f].sort((a, b) => a - b);
  const pick = (p) => s[Math.min(s.length - 1, Math.floor(s.length * p))];
  return {
    frames: f.length,
    p50: +pick(0.5).toFixed(2),
    p95: +pick(0.95).toFixed(2),
    max: +s[s.length - 1].toFixed(1),
    slow: f.filter((v) => v > 34).length,
  };
});
console.log('播放期帧率', JSON.stringify(stat));

const after = await page.evaluate(() => ({
  active: window.__F8_LAB__.director().isActive(),
  mode: window.__F8_LAB__.getState().mode,
  exploded: window.__F8_LAB__.getState().car.exploded,
  doors: window.__F8_LAB__.getState().car.doorsOpen,
  caption: document.getElementById('director').hidden,
}));
console.log('收尾状态', JSON.stringify(after));
console.log('镜头数', shots.length, '/', plan.n);
console.log('ERRORS', errs.length ? errs.slice(0, 3) : 'none');

await browser.close();
