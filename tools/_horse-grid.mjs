// 给粒子马素材叠 10% 网格，用来定义骨骼分区
import { chromium } from 'playwright-core';
import { mkdirSync } from 'node:fs';

mkdirSync('public/_cmp/horse-rig', { recursive: true });
const SRC = 'file:///D:/AI%E9%A1%B9%E7%9B%AE/WorkBuddy/%E4%BC%9A%E8%AF%9D%E8%AE%B0%E5%BD%95/2026-11-28-09-21-40/public/intro/04_particle_state.png';

const b = await chromium.launch();
const p = await b.newPage({ viewport: { width: 1122, height: 1402 } });
await p.goto(SRC, { waitUntil: 'load' });
await p.addStyleTag({
  content: `
    html,body{margin:0;background:#000;position:relative;width:1122px;height:1402px}
    img{position:absolute;inset:0;width:1122px;height:1402px}
    .g{position:absolute;inset:0;pointer-events:none}
    .gl{position:absolute;background:rgba(0,255,180,.55)}
    .lbl{position:absolute;color:#0f8;font:12px monospace;text-shadow:0 0 3px #000}
  `,
});
await p.evaluate(() => {
  const g = document.createElement('div');
  g.className = 'g';
  for (let i = 0; i <= 10; i++) {
    const x = document.createElement('div');
    x.className = 'gl';
    x.style.cssText = `left:${i * 10}% ; top:0; width:1px; height:100%`;
    g.appendChild(x);
    const y = document.createElement('div');
    y.className = 'gl';
    y.style.cssText = `top:${i * 10}%; left:0; height:1px; width:100%`;
    g.appendChild(y);
  }
  for (let i = 0; i <= 10; i++) {
    const lx = document.createElement('div');
    lx.className = 'lbl';
    lx.style.cssText = `left:${i * 10 + 0.4}%; top:2px`;
    lx.textContent = `x${i * 10}`;
    g.appendChild(lx);
    const ly = document.createElement('div');
    ly.className = 'lbl';
    ly.style.cssText = `top:${i * 10 + 0.4}%; left:2px`;
    ly.textContent = `y${i * 10}`;
    g.appendChild(ly);
  }
  document.body.appendChild(g);
});
await p.waitForTimeout(300);
await p.screenshot({ path: 'public/_cmp/horse-rig/grid.png' });
console.log('ok');
await b.close();
