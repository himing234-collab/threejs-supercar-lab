// 探针：车门/门玻璃/车身的真实包围盒
import { chromium } from 'playwright-core';

const b = await chromium.launch({ args: ['--use-angle=default', '--ignore-gpu-blocklist'] });
const p = await b.newPage({ viewport: { width: 1440, height: 900 } });
await p.goto('http://127.0.0.1:5173/?nointro', { waitUntil: 'domcontentloaded' });
await p.waitForFunction(() => document.documentElement.dataset.ready === 'true', null, { timeout: 180000 });

const out = await p.evaluate(() => ({
  bounds: window.__F8_LAB__.bounds([
    'body_left_door', 'body_right_door', 'glass_left_door', 'glass_right_door',
    'body_shell', 'glass_shell',
  ]),
  diag: window.__F8_LAB__.getState().doorDiagnostics,
  nodes: window.__F8_LAB__.nodes(),
  state: window.__F8_LAB__.getState().car?.doorsOpen,
}));
console.log(out.nodes.map(n=>`${n.parent} / ${n.name} (${n.tris})`).join("\n"));
await b.close();
