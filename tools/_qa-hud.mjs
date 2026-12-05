// 界面收放回归 + 沉浸截图
import { chromium } from 'playwright-core';
import { mkdirSync } from 'node:fs';

mkdirSync('public/_cmp/hud', { recursive: true });
const b = await chromium.launch({ args: ['--use-angle=default', '--ignore-gpu-blocklist'] });
const out = [];
const push = (ok, name, detail) => out.push(`${ok ? 'PASS' : 'FAIL'} | ${name} | ${detail}`);

const p = await b.newPage({ viewport: { width: 1440, height: 900 } });
const errs = [];
p.on('pageerror', (e) => errs.push(e.message));
p.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
await p.goto('http://127.0.0.1:5173/?nointro', { waitUntil: 'domcontentloaded' });
await p.waitForFunction(() => document.documentElement.dataset.ready === 'true', null, { timeout: 180000 });

const before = await p.evaluate(() => ({
  top: getComputedStyle(document.querySelector('.topbar')).opacity,
  restore: getComputedStyle(document.querySelector('#hud-restore')).display,
}));
push(before.top === '1' && before.restore === 'none', '默认：界面可见、恢复入口隐藏', JSON.stringify(before));

await p.locator('#hud-toggle').click();
await p.waitForTimeout(500);
const hidden = await p.evaluate(() => ({
  cls: document.body.classList.contains('hud-hidden'),
  top: getComputedStyle(document.querySelector('.topbar')).opacity,
  dock: getComputedStyle(document.querySelector('.command-dock')).opacity,
  panel: getComputedStyle(document.querySelector('.components-panel')).opacity,
  restore: getComputedStyle(document.querySelector('#hud-restore')).display,
}));
push(hidden.cls && Number(hidden.top) < 0.02 && Number(hidden.dock) < 0.02 && Number(hidden.panel) < 0.02, '收起：顶栏/侧栏/控制台全部透明', JSON.stringify(hidden));
push(hidden.restore !== 'none', '收起后出现「显示界面」入口', `display=${hidden.restore}`);
await p.screenshot({ path: 'public/_cmp/hud/immersive.png' });

await p.locator('#hud-restore').click();
await p.waitForTimeout(450);
const back = await p.evaluate(() => ({
  cls: document.body.classList.contains('hud-hidden'),
  top: getComputedStyle(document.querySelector('.topbar')).opacity,
}));
push(!back.cls && back.top === '1', '点「显示界面」恢复', JSON.stringify(back));

await p.keyboard.press('h');
await p.waitForTimeout(400);
const k1 = await p.evaluate(() => document.body.classList.contains('hud-hidden'));
await p.keyboard.press('h');
await p.waitForTimeout(400);
const k2 = await p.evaluate(() => document.body.classList.contains('hud-hidden'));
push(k1 === true && k2 === false, 'H 键来回切换', `按一次=${k1} 再按=${k2}`);

// 开场按钮仍在、且能触发
await p.locator('#intro-button').click();
await p.waitForSelector('#horse-intro', { timeout: 8000 });
push(true, '开场按钮仍可用', 'mounted');
await p.keyboard.press('Escape');
await p.waitForTimeout(600);
push(errs.length === 0, '零 console/pageerror', errs.length ? JSON.stringify(errs.slice(0, 3)) : 'none');
await p.close();

// 移动端
{
  const m = await b.newPage({ viewport: { width: 430, height: 860 } });
  await m.goto('http://127.0.0.1:5173/?nointro', { waitUntil: 'domcontentloaded' });
  await m.waitForFunction(() => document.documentElement.dataset.ready === 'true', null, { timeout: 180000 });
  const o = await m.evaluate(() => ({ sw: document.documentElement.scrollWidth, iw: window.innerWidth }));
  push(o.sw <= o.iw, '手机无横向溢出', `sw=${o.sw} iw=${o.iw}`);
  const vis = await m.locator('#hud-toggle').isVisible();
  push(vis, '手机「界面」按钮可见', '#hud-toggle visible');
  await m.locator('#hud-toggle').click();
  await m.waitForTimeout(400);
  const hid = await m.evaluate(() => document.body.classList.contains('hud-hidden'));
  const rest = await m.locator('#hud-restore').isVisible();
  push(hid && rest, '手机可收起并可恢复', `hidden=${hid} restore=${rest}`);
  await m.close();
}

console.log(out.join('\n'));
console.log(`=== ${out.filter((l) => l.startsWith('PASS')).length}/${out.length} ===`);
await b.close();
