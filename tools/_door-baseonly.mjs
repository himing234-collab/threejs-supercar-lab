// 只染车身，验证命名与可见性
import { chromium } from 'playwright-core';
const b = await chromium.launch({ args: ['--use-angle=default', '--ignore-gpu-blocklist'] });
const p = await b.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
await p.goto('http://127.0.0.1:5173/?nointro', { waitUntil: 'domcontentloaded' });
await p.waitForFunction(() => document.documentElement.dataset.ready === 'true', null, { timeout: 180000 });
await p.waitForTimeout(400);
const info = await p.evaluate(() => {
  const out = {};
  const car = window.__F8_LAB__;
  out.base = car.tintMesh('body_shell', 0x00aa44);
  const mesh = [];
  // 用 nodes() 找同名节点的所有实例
  out.matches = car.nodes().filter((n) => n.name === 'body_shell' || n.name === 'body_left_door');
  return out;
});
console.log(JSON.stringify(info));
await p.locator('[data-view="side"]').first().click();
await p.waitForTimeout(1000);
await p.evaluate(() => document.querySelectorAll('#app > *:not(#scene)').forEach((e) => { e.style.visibility = 'hidden'; }));
await p.waitForTimeout(200);
await p.screenshot({ path: 'public/_cmp/door-tint3/base-only.png', clip: { x: 250, y: 180, width: 900, height: 380 } });
await b.close();
