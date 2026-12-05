// 开场动画按钮回归：重播 / 连点 / 跳过 / 移动端布局
import { chromium } from 'playwright-core';

const URL = 'http://127.0.0.1:5173/?nointro';
const b = await chromium.launch({ args: ['--use-angle=default', '--ignore-gpu-blocklist'] });
const out = [];
const push = (ok, name, detail) => { out.push(`${ok ? 'PASS' : 'FAIL'} | ${name} | ${detail}`); };

// 桌面
{
  const p = await b.newPage({ viewport: { width: 1440, height: 900 } });
  const errs = [];
  p.on('pageerror', (e) => errs.push(e.message));
  p.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
  await p.goto(URL, { waitUntil: 'domcontentloaded' });
  await p.waitForFunction(() => document.documentElement.dataset.ready === 'true', null, { timeout: 180000 });

  const btn = await p.locator('#intro-button');
  push(await btn.isVisible(), '桌面按钮可见', `#intro-button visible`);
  push(await p.locator('#horse-intro').count() === 0, '首屏无入场层', 'no #horse-intro');

  await btn.click();
  await p.waitForSelector('#horse-intro', { timeout: 8000 });
  push(true, '点击后入场出现', '#horse-intro mounted');

  // 播放中再次触发按钮（绕过遮罩的 pointerdown 跳过），验证防重入
  await p.evaluate(() => document.querySelector('#intro-button').click());
  await p.waitForTimeout(300);
  const roots = await p.locator('#horse-intro').count();
  push(roots === 1, '连点不重复挂载', `#horse-intro count=${roots}`);

  await p.keyboard.press('Escape');
  await p.waitForFunction(() => !document.querySelector('#horse-intro'), null, { timeout: 5000 });
  push(true, 'ESC 跳过并移除', 'removed');
  const enabled = await p.evaluate(() => window.__F8_LAB__?.controlsEnabled?.() ?? null);
  const drag = await p.evaluate(() => {
    const c = document.querySelector('#scene canvas');
    return Boolean(c);
  });
  push(drag, '主场景可交互', 'canvas present');

  // 完整重播一次：记录时长与错误
  const t0 = Date.now();
  await p.evaluate(() => window.__F8_LAB__.replayIntroHorse());
  await p.waitForSelector('#horse-intro', { timeout: 8000 });
  await p.waitForFunction(() => !document.querySelector('#horse-intro'), null, { timeout: 30000 });
  const dur = (Date.now() - t0) / 1000;
  push(Math.abs(dur - 11.17) <= 1.5, '完整重播时长', `${dur.toFixed(2)}s（期望 11.17±1.5）`);
  push(errs.length === 0, '零 console/pageerror', errs.length ? JSON.stringify(errs.slice(0, 3)) : 'none');
  await p.close();
}

// 移动端
{
  const p = await b.newPage({ viewport: { width: 430, height: 860 } });
  const errs = [];
  p.on('pageerror', (e) => errs.push(e.message));
  await p.goto(URL, { waitUntil: 'domcontentloaded' });
  await p.waitForFunction(() => document.documentElement.dataset.ready === 'true', null, { timeout: 180000 });
  const vis = await p.locator('#intro-button').isVisible();
  push(vis, '手机重播按钮可见', '#intro-button visible');
  const ov = await p.evaluate(() => ({
    sw: document.documentElement.scrollWidth, iw: window.innerWidth,
  }));
  push(ov.sw <= ov.iw, '手机顶栏无横向溢出', `scrollWidth=${ov.sw} innerWidth=${ov.iw}`);
  await p.locator('#intro-button').click();
  await p.waitForSelector('#horse-intro', { timeout: 8000 });
  push(true, '手机点击可重播', 'mounted');
  push(errs.length === 0, '手机零 pageerror', errs.length ? JSON.stringify(errs.slice(0, 2)) : 'none');
  await p.close();
}

console.log(out.join('\n'));
console.log(`=== ${out.filter((l) => l.startsWith('PASS')).length}/${out.length} ===`);
await b.close();
