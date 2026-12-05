// 多次冷加载取中位数：node tools/load-time.mjs <次数> <标签>
import { chromium } from 'playwright-core';

const rounds = Number(process.argv[2] || 3);
const tag = process.argv[3] || 'run';
const times = [];

for (let i = 0; i < rounds; i++) {
  // 必须每次起新进程：同一浏览器内多个 context 会复用 GPU 着色器缓存，
  // 第二轮以后只剩 800ms，根本测不到冷启动。
  const browser = await chromium.launch({ args: ['--use-angle=default', '--ignore-gpu-blocklist'] });
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();
  const t0 = Date.now();
  await page.goto('http://127.0.0.1:5173/?nointro', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => document.documentElement.dataset.ready === 'true', null, { timeout: 180000 });
  const ms = Date.now() - t0;
  const warm = await page.evaluate(() => window.__MODE_WARMUP__ ?? null);
  times.push(ms);
  console.log(`  ${tag} #${i + 1}: ${ms}ms  预热 ${typeof warm === 'number' ? Math.round(warm) + 'ms' : JSON.stringify(warm)}`);
  await browser.close();
}

const sorted = [...times].sort((a, b) => a - b);
console.log(`${tag} 中位数 ${sorted[Math.floor(sorted.length / 2)]}ms · 最快 ${sorted[0]}ms · 最慢 ${sorted[sorted.length - 1]}ms`);
