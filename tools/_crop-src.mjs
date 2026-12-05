// 裁出粒子态素材底部 25%，看清蹄线与地光的关系
import { chromium } from 'playwright-core';

const SRC = 'file:///D:/AI%E9%A1%B9%E7%9B%AE/WorkBuddy/%E4%BC%9A%E8%AF%9D%E8%AE%B0%E5%BD%95/2026-11-28-09-21-40/public/intro/04_particle_state.png';
const b = await chromium.launch();
const p = await b.newPage({ viewport: { width: 1122, height: 1402 } });
await p.goto(SRC, { waitUntil: 'load' });
await p.screenshot({
  path: 'public/_cmp/_src-bottom.png',
  clip: { x: 0, y: 1402 * 0.72, width: 1122, height: 1402 * 0.28 },
});
await b.close();
console.log('ok');
