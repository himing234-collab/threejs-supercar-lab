// 只留门：隐藏车身，看门的真实切割轮廓
import { chromium } from 'playwright-core';
import { mkdirSync } from 'node:fs';

mkdirSync('public/_cmp/door-tint3', { recursive: true });
const b = await chromium.launch({ args: ['--use-angle=default', '--ignore-gpu-blocklist'] });
const p = await b.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
await p.goto('http://127.0.0.1:5173/?nointro', { waitUntil: 'domcontentloaded' });
await p.waitForFunction(() => document.documentElement.dataset.ready === 'true', null, { timeout: 180000 });
await p.waitForTimeout(400);

const info = await p.evaluate(() => {
  const v = window.__F8_LAB__;
  return {
    hideBase: v.setVisible('body_shell', false),
    tint: v.tintMesh('body_left_door', 0xff2200),
  };
});

await p.locator('[data-view="side"]').first().click();
await p.waitForTimeout(900);
await p.evaluate(() => document.querySelectorAll('#app > *:not(#scene)').forEach((e) => { e.style.visibility = 'hidden'; }));
await p.waitForTimeout(200);
await p.screenshot({ path: 'public/_cmp/door-tint3/door-only.png', clip: { x: 250, y: 160, width: 900, height: 420 } });
console.log(JSON.stringify(info));
await b.close();
