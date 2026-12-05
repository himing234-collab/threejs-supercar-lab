import { chromium } from 'playwright-core';
const b = await chromium.launch({ args: ['--use-angle=default', '--ignore-gpu-blocklist'] });
for (const [w, h] of [[1440, 900], [1280, 800], [1100, 760], [1024, 720], [820, 700], [430, 860]]) {
  const p = await b.newPage({ viewport: { width: w, height: h } });
  await p.goto('http://127.0.0.1:4173/?nointro', { waitUntil: 'domcontentloaded' });
  await p.waitForFunction(() => document.documentElement.dataset.ready === 'true', null, { timeout: 180000 });
  await p.waitForTimeout(900);
  const m = await p.evaluate(() => {
    const rail = document.querySelector('.dock-spaces');
    const dock = document.querySelector('.command-dock');
    const title = document.querySelector('.hero-title');
    const r = rail.getBoundingClientRect(); const d = dock.getBoundingClientRect();
    const t = title.getBoundingClientRect();
    return {
      overflowX: document.documentElement.scrollWidth - innerWidth,
      rail: [Math.round(r.left), Math.round(r.right), Math.round(r.top)],
      dock: [Math.round(d.left), Math.round(d.right), Math.round(d.top)],
      titleBottom: Math.round(t.bottom), titleVisible: getComputedStyle(title).display !== 'none' && getComputedStyle(title).opacity !== '0',
      tabs: [...document.querySelectorAll('.space-tab')].map((b) => Math.round(b.getBoundingClientRect().width)),
    };
  });
  console.log(`${w}x${h}`, JSON.stringify(m));
  await p.screenshot({ path: `public/_cmp/space-r-${w}.png` });
  await p.close();
}
await b.close();
