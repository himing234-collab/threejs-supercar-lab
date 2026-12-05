// 隐藏车门，检查 base 是否仍完整（三角形是否重复）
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
  const out = {
    mats: v.matInfo(['body_shell', 'body_left_door', 'body_right_door']),
    tintBase: v.tintMesh('body_shell', 0x00aa44),
    hideDoor: v.setVisible('body_left_door', false),
  };
  return out;
});

await p.locator('[data-view="side"]').first().click();
await p.waitForTimeout(1000);
await p.evaluate(() => document.querySelectorAll('#app > *:not(#scene)').forEach((e) => { e.style.visibility = 'hidden'; }));
await p.waitForTimeout(200);
await p.screenshot({ path: 'public/_cmp/door-tint3/base-no-door.png', clip: { x: 250, y: 180, width: 900, height: 380 } });
console.log(JSON.stringify(info, null, 2));
await b.close();
