// 把一组抽帧拼成联系表，一次看全片
import { chromium } from 'playwright-core';
import { readdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const dir = process.argv[2] || 'public/_cmp/run1';
const out = process.argv[3] || `${dir}/sheet.png`;
const files = readdirSync(dir).filter((f) => f.endsWith('.png') && f !== 'sheet.png').sort();
const cols = 4;
const cw = 480;
const ch = 300;

const b = await chromium.launch();
const p = await b.newPage({ viewport: { width: cols * cw, height: Math.ceil(files.length / cols) * ch } });
const html = `<body style="margin:0;background:#000;display:grid;grid-template-columns:repeat(${cols},${cw}px)">${
  files.map((f) => `<div style="position:relative;width:${cw}px;height:${ch}px">
    <img src="./${f}" style="width:100%;height:100%;object-fit:contain">
    <span style="position:absolute;left:6px;top:4px;color:#0f8;font:12px monospace">${f.replace('.png', '')}</span>
  </div>`).join('')
}</body>`;
const htmlPath = path.resolve(dir, 'sheet.html');
writeFileSync(htmlPath, html);
await p.goto(`file:///${htmlPath.replace(/\\/g, '/')}`, { waitUntil: 'load' });
await p.waitForTimeout(500);
await p.screenshot({ path: out });
console.log('sheet', out, files.length);
await b.close();
