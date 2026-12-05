import { chromium } from 'playwright-core';

const browser = await chromium.launch({ args: ['--use-angle=default', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const logs = [];
page.on('console', (m) => { if (m.type() !== 'log') logs.push(`${m.type()}: ${m.text()}`); });
page.on('pageerror', (e) => logs.push('PAGEERROR: ' + e.message));
await page.goto('http://127.0.0.1:5173/?nointro' + (process.argv[2] || ''), { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => document.documentElement.dataset.ready === 'true', null, { timeout: 120000 });
await page.waitForTimeout(1400);

await page.evaluate(() => {
  window.__FPS__ = { frames: [], slow: [], last: performance.now(), t0: performance.now() };
  const tick = () => {
    const now = performance.now();
    const st = window.__FPS__;
    const dt = now - st.last;
    st.frames.push(dt);
    if (dt > 30) st.slow.push([Math.round(st.last - st.t0), Math.round(dt)]);
    st.last = now;
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
});

const seq = [['g', '首切 实体→蓝图'], ['r', '蓝图→实体'], ['g', '再切 实体→蓝图'], ['x', '实体→透视']];
for (const [key, label] of seq) {
  await page.evaluate(() => {
    window.__FPS__.frames.length = 0;
    window.__FPS__.slow.length = 0;
    window.__FPS__.last = performance.now();
    window.__FPS__.t0 = performance.now();
  });
  await page.keyboard.press(key);
  await page.waitForTimeout(1700);
  const s = await page.evaluate(() => {
    const f = window.__FPS__.frames.filter((v) => v > 0 && v < 900).sort((a, b) => a - b);
    const avg = f.reduce((a, b) => a + b, 0) / f.length;
    return {
      fps: +(1000 / avg).toFixed(0),
      p50: +f[Math.floor(f.length * 0.5)].toFixed(1),
      p95: +f[Math.floor(f.length * 0.95)].toFixed(1),
      max: +f[f.length - 1].toFixed(1),
      slow: window.__FPS__.slow.slice(0, 4),
    };
  });
  console.log(label.padEnd(14), JSON.stringify(s));
}
console.log('WARNINGS/ERRORS:', logs.length ? logs.slice(0, 6) : 'none');
await browser.close();
