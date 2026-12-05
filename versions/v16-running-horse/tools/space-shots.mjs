// 四空间实拍：逐个进入，等镜头收稳后截图。产出 public/_cmp/space-*.png
import { chromium } from 'playwright-core';
const OUT = 'public/_cmp';
const b = await chromium.launch({ args: ['--use-angle=default', '--ignore-gpu-blocklist'] });
const p = await b.newPage({ viewport: { width: 1440, height: 900 } });
const errs = [];
p.on('pageerror', (e) => errs.push(e.message));
p.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
await p.goto('http://127.0.0.1:4173/?nointro', { waitUntil: 'domcontentloaded' });
await p.waitForFunction(() => document.documentElement.dataset.ready === 'true', null, { timeout: 180000 });
await p.waitForTimeout(1200);

for (const id of ['showroom', 'engineering', 'cockpit', 'aero']) {
  await p.evaluate((s) => window.__F8_LAB__.enterSpace(s), id);
  await p.waitForFunction(() => !window.__F8_LAB__.shotActive(), null, { timeout: 14000 }).catch(() => {});
  await p.waitForTimeout(900);
  await p.screenshot({ path: `${OUT}/space-${id}.png` });
  const st = await p.evaluate(() => ({
    space: window.__F8_LAB__.space(),
    mode: document.documentElement.dataset.mode,
    env: window.__STUDIO__().currentSpaceEnv(),
    rig: window.__F8_LAB__.cine.rig(),
  }));
  console.log(id, JSON.stringify(st));
}
console.log('errors', errs.length ? errs.slice(0, 5) : 'none');
await b.close();
