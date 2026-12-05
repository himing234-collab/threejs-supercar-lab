// 诊断：入场贴片 mask 是否生效 + 左右边界像素跳变
import { chromium } from 'playwright-core';

const b = await chromium.launch({ args: ['--use-angle=default', '--ignore-gpu-blocklist'] });
const p = await b.newPage({ viewport: { width: 1440, height: 900 } });
await p.goto('http://127.0.0.1:5173/?intro=horse', { waitUntil: 'domcontentloaded' });
await p.waitForFunction(() => (window.__F8_LAB__.introHorse()?.progress || 0) > 0.35, null, { timeout: 30000 });
await p.waitForTimeout(120);

const info = await p.evaluate(() => {
  const img = document.querySelector('.hi-solid');
  const root = document.getElementById('horse-intro');
  const cs = getComputedStyle(img);
  const r = img.getBoundingClientRect();
  const rootCs = getComputedStyle(root);
  return {
    rect: { w: Math.round(r.width), h: Math.round(r.height), x: Math.round(r.x), y: Math.round(r.y) },
    natural: { w: img.naturalWidth, h: img.naturalHeight },
    maskImage: cs.maskImage.slice(0, 90),
    maskSize: cs.maskSize,
    maskPosition: cs.maskPosition,
    webkitMaskSize: cs.webkitMaskSize,
    varW: rootCs.getPropertyValue('--hi-img-w'),
    varH: rootCs.getPropertyValue('--hi-img-h'),
    zoom: cs.zoom,
  };
});

const scan = await p.evaluate(async () => {
  const canvas = document.querySelector('.hi-particles');
  return null;
});

console.log(JSON.stringify(info, null, 2));

// 用截图像素扫描左右边界
const shot = await p.screenshot();
const fs = await import('node:fs');
fs.writeFileSync('public/_cmp/horse-v16b/_probe.png', shot);
await b.close();
