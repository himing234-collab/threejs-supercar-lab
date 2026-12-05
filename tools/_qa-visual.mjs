// 视觉验收：跃马入场动画三视口关键帧
// 用法：node tools/_qa-visual.mjs（dev server 需已在 5173 运行）
import { chromium } from 'playwright-core';
import { mkdirSync } from 'node:fs';
import path from 'node:path';

const END = 10.75;
const TIMES = [0.6, 1.8, 3.0, 4.4, 5.3, 6.4, 7.8, 8.8, 9.8];
const VIEWPORTS = [
  { id: '1440x900', width: 1440, height: 900 },
  { id: '430x860', width: 430, height: 860 },
  { id: '1024x768', width: 1024, height: 768 },
];
const OUT_ROOT = path.resolve(process.env.QA_OUT || 'public/_cmp/qa-visual');

const browser = await chromium.launch({
  args: ['--use-angle=default', '--ignore-gpu-blocklist'],
});

const report = [];

for (const vp of VIEWPORTS) {
  const dir = path.join(OUT_ROOT, vp.id);
  mkdirSync(dir, { recursive: true });

  const page = await browser.newPage({
    viewport: { width: vp.width, height: vp.height },
    deviceScaleFactor: 1,
  });
  const errs = [];
  page.on('pageerror', (e) => errs.push(`pageerror: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error') errs.push(`console: ${m.text()}`); });

  await page.goto('http://127.0.0.1:5173/?intro=horse', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => !!window.__F8_LAB__?.introHorse?.(), null, { timeout: 90000 });
  await page.waitForFunction(
    () => (window.__F8_LAB__?.introHorse?.()?.progress || 0) > 0.005,
    null,
    { timeout: 90000 },
  );

  const env = await page.evaluate(() => {
    const el = document.querySelector('.hi-solid');
    const cs = el ? getComputedStyle(el) : null;
    return {
      dpr: window.devicePixelRatio,
      inner: [window.innerWidth, window.innerHeight],
      maskSize: cs?.maskSize ?? null,
      maskImage: cs?.maskImage?.slice(0, 120) ?? null,
      objFit: cs?.objectFit ?? null,
    };
  });

  const shots = [];
  for (const t of TIMES) {
    const target = t / END;
    // 轮询到进度达标；若已越过则立即拍（记录实际进度便于判断偏差）
    await page.waitForFunction(
      (k) => {
        const i = window.__F8_LAB__?.introHorse?.();
        if (!i) return true;
        return i.progress >= k;
      },
      target,
      { timeout: 30000, polling: 16 },
    ).catch(() => {});

    const p0 = await page.evaluate(() => window.__F8_LAB__?.introHorse?.()?.progress ?? -1);
    const file = path.join(dir, `${t}.png`);
    await page.screenshot({ path: file, animations: 'allow' });
    const p1 = await page.evaluate(() => window.__F8_LAB__?.introHorse?.()?.progress ?? -1);
    shots.push({ t, target: +target.toFixed(4), p0: +p0.toFixed(4), p1: +p1.toFixed(4), file });
    console.log(`[${vp.id}] t=${t}s progress ${p0.toFixed(3)} -> ${p1.toFixed(3)}  ${file}`);
  }

  const env2 = await page.evaluate(() => {
    const i = window.__F8_LAB__?.introHorse?.();
    return {
      afterDone: !i || !i.active,
      rootExists: !!document.querySelector('#horse-intro'),
    };
  });

  report.push({ vp: vp.id, shots, errs, env, env2 });
  await page.close();
}

console.log(JSON.stringify(report, null, 2));
await browser.close();
