// 点火 / 声浪 / 尾管喷火的验收
//   · 用 AnalyserNode 实测合成出来的波形，而不是"看起来没报错"
//   · 逐段读引擎状态，确认 起动机 → 冲高 → 回落 → 断油 → 回火 都真的发生了

import { chromium } from 'playwright-core';

const URL = process.argv[2] || 'http://127.0.0.1:5173/?nointro';
const browser = await chromium.launch({ args: ['--use-angle=default', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });

await page.goto(URL, { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => document.documentElement.dataset.ready === 'true', null, { timeout: 180000 });
await page.waitForTimeout(1200);

// 在 master 上挂一个分析器，用它测真实输出的 RMS
await page.evaluate(() => {
  const a = window.__AUDIO__();
  a.initialize();
  const ctx = a.context;
  const an = ctx.createAnalyser();
  an.fftSize = 2048;
  a.master.connect(an);
  window.__AN__ = an;
  window.__BUF__ = new Float32Array(an.fftSize);
});
const rms = () => page.evaluate(() => {
  const an = window.__AN__;
  an.getFloatTimeDomainData(window.__BUF__);
  let s = 0;
  for (let i = 0; i < window.__BUF__.length; i++) s += window.__BUF__[i] * window.__BUF__[i];
  return +Math.sqrt(s / window.__BUF__.length).toFixed(4);
});
const state = () => page.evaluate(() => window.__F8_LAB__.getState().engine);

await page.evaluate(() => { const s = window.__STUDIO__(); s.controls.enableDamping = false; s.setView('rear', true); });
await page.waitForTimeout(600);
console.log('初始', JSON.stringify(await state()), 'RMS', await rms());

// —— 点火 ——
await page.click('#start-button');
await page.waitForTimeout(300);
console.log('拖转中', JSON.stringify(await state()), 'RMS', await rms());
await page.screenshot({ path: 'ign-crank.png' });

// 等点火完成，采样转速冲高
let peak = 0;
for (let i = 0; i < 30; i++) {
  const s = await state();
  peak = Math.max(peak, s.rpm);
  await page.waitForTimeout(50);
}
console.log('着车后峰值转速', Math.round(peak), '当前', JSON.stringify(await state()));

await page.waitForTimeout(900);
const idle = await state();
console.log('怠速', JSON.stringify(idle), 'RMS', await rms());

// —— 按住空格轰油门 ——
await page.keyboard.down('Space');
let maxRpm = 0;
let limiterSeen = false;
for (let i = 0; i < 46; i++) {
  const s = await state();
  maxRpm = Math.max(maxRpm, s.rpm);
  if (s.limiter) limiterSeen = true;
  await page.waitForTimeout(60);
}
console.log('全油门 最高', Math.round(maxRpm), '断油触发', limiterSeen, 'RMS', await rms());
await page.screenshot({ path: 'ign-rev.png' });

// —— 松油：回火 ——
await page.keyboard.up('Space');
await page.waitForTimeout(180);
await page.screenshot({ path: 'ign-overrun.png' });
await page.waitForTimeout(600);
console.log('收油后', JSON.stringify(await state()), 'RMS', await rms());

// —— 尾管特写（着车怠速 + 轰油） ——
await page.evaluate(() => {
  const s = window.__STUDIO__();
  s.camera.position.set(0.5, 0.66, 3.1);
  s.controls.target.set(0, 0.5, 2.1);
  s.controls.update();
});
await page.waitForTimeout(400);
await page.screenshot({ path: 'ign-tips-idle.png' });
await page.keyboard.down('Space');
await page.waitForTimeout(700);
await page.screenshot({ path: 'ign-tips-rev.png' });
await page.keyboard.up('Space');

// 帧率（火焰 + 烟雾 + 抖动同时在跑）
const fps = await page.evaluate(async () => {
  const f = [];
  let last = performance.now();
  await new Promise((r) => {
    let n = 0;
    const t = () => { const now = performance.now(); f.push(now - last); last = now; if (++n < 150) requestAnimationFrame(t); else r(); };
    requestAnimationFrame(t);
  });
  const s = f.slice(6).sort((a, b) => a - b);
  return { p50: +s[Math.floor(s.length * 0.5)].toFixed(2), p95: +s[Math.floor(s.length * 0.95)].toFixed(2), max: +s[s.length - 1].toFixed(1) };
});
console.log('轰油时帧率', JSON.stringify(fps));

// 熄火
await page.click('#start-button');
await page.waitForTimeout(900);
console.log('熄火后', JSON.stringify(await state()), 'RMS', await rms());
console.log('ERRORS', errors.length ? errors.slice(0, 4) : 'none');
await browser.close();
