// 验证：顶部特性开关（特效/标签）+ CSS2D 空间标注
import { chromium } from 'playwright-core';
import fs from 'node:fs';
fs.mkdirSync('feature-shots', { recursive: true });
const browser = await chromium.launch({ args: ['--use-angle=default', '--enable-gpu-rasterization', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 });
const errors = [];
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
page.on('pageerror', (e) => errors.push(`PAGEERROR: ${e.message}`));
await page.goto('http://127.0.0.1:5173/?nointro', { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => document.documentElement.dataset.ready === 'true', null, { timeout: 90000 });
await page.waitForTimeout(1800);

const read = () => page.evaluate(() => {
  const fx = document.querySelector('#fx-toggle');
  const lb = document.querySelector('#labels-toggle');
  const s = window.__STUDIO__();
  const labelGroup = s.labelGroup;
  return {
    fxPressed: fx.getAttribute('aria-pressed'),
    labelsPressed: lb.getAttribute('aria-pressed'),
    labelCount: labelGroup ? labelGroup.children.length : 0,
    labelVisible: labelGroup ? labelGroup.visible : null,
    bloomEnabled: s.bloom.enabled,
    bloomStrength: +s.bloom.strength.toFixed(3),
  };
});

console.log('初始   ', JSON.stringify(await read()));

// 开标签
await page.click('#labels-toggle');
await page.waitForTimeout(500);
console.log('开标签 ', JSON.stringify(await read()));
await page.waitForTimeout(400);
await page.screenshot({ path: 'feature-shots/T1-labels-on.png' });

// 关特效
await page.click('#fx-toggle');
await page.waitForTimeout(500);
console.log('关特效 ', JSON.stringify(await read()));
await page.screenshot({ path: 'feature-shots/T2-fx-off.png' });

// 再开特效、关标签
await page.click('#fx-toggle');
await page.click('#labels-toggle');
await page.waitForTimeout(500);
console.log('恢复   ', JSON.stringify(await read()));

console.log('错误', errors.length ? errors.slice(0, 5) : '无');
await browser.close();
