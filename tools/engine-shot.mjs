// 研究台引擎实拍：默认 / 五层展开 / 单层进气 / 单层排气
// 产出 public/_cmp/engine/*.png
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

await p.evaluate(() => window.__F8_LAB__.openStudy('engine'));
await p.waitForFunction(() => window.__F8_LAB__.isolate.state().active, null, { timeout: 20000 }).catch(() => {});
await settle();
await p.waitForTimeout(500);
await p.screenshot({ path: `${OUT}/engine-closed.png` });

const stats = async (tag) => {
  const s = await p.evaluate(() => {
    const st = window.__F8_LAB__.getState();
    return {
      calls: st.calls,
      fps: document.getElementById('fps-counter')?.textContent || '',
      state: window.__F8_LAB__.isolate.state(),
    };
  });
  console.log(tag, JSON.stringify(s));
};

await stats('closed');

await p.evaluate(() => window.__F8_LAB__.isolate.all());
await p.waitForTimeout(1600);
await p.screenshot({ path: `${OUT}/engine-all.png` });
await stats('all');

await p.evaluate(() => window.__F8_LAB__.isolate.layer(4));
await p.waitForTimeout(1500);
await p.screenshot({ path: `${OUT}/engine-exhaust.png` });
await stats('exhaust');

await p.evaluate(() => window.__F8_LAB__.isolate.layer(3));
await p.waitForTimeout(1500);
await p.screenshot({ path: `${OUT}/engine-intake.png` });
await stats('intake');

// 热态对照：满负荷
await p.evaluate(() => {
  window.__F8_LAB__.isolate.layer(0);
  window.__STUDIO__?.();
});
await p.waitForTimeout(1400);
await p.screenshot({ path: `${OUT}/engine-closed-cold.png` });
const heat = await p.evaluate(() => {
  const study = window.__F8_LAB__.study?.() || null;
  return study;
});
console.log('heat probe', JSON.stringify(heat));
console.log('errors', errs.length ? errs.slice(0, 6) : 'none');
await b.close();
