// 引擎盖视觉勘察：多机位 + 逐层隐藏，判断后甲板结构与玻璃覆盖范围。
//   node tools/probe-hood-shots.mjs
import { chromium } from 'playwright-core';
import fs from 'node:fs';

const OUT = 'probe-shots';
fs.mkdirSync(OUT, { recursive: true });

const browser = await chromium.launch({
  args: ['--use-angle=default', '--enable-gpu-rasterization', '--ignore-gpu-blocklist'],
});
const page = await browser.newPage({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 2 });
await page.goto('http://127.0.0.1:5173/?nointro', { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => document.documentElement.dataset.ready === 'true', null, { timeout: 90000 });
await page.waitForTimeout(1500);
await page.evaluate(() => document.querySelectorAll('.hud,.control-console,.side-panel,.system-footer').forEach((e) => { e.style.display = 'none'; }));

const shot = async (name) => {
  await page.waitForTimeout(650);
  await page.screenshot({ path: `${OUT}/${name}.png` });
  console.log('  →', `${OUT}/${name}.png`);
};

const view = async (name) => {
  await page.evaluate((n) => window.__STUDIO__().setView(n, true), name);
  await page.waitForTimeout(900);
};

const hide = async (names, visible) => {
  await page.evaluate(({ ns, v }) => {
    const car = window.__CAR__();
    for (const n of ns) {
      const o = car.vehicle.getObjectByName(n);
      if (o) o.visible = v;
    }
  }, { ns: names, v: visible });
  await page.waitForTimeout(400);
};

console.log('1. 默认机位');
await shot('00-default');

console.log('2. 顶部视角（看后甲板）');
await view('top');
await shot('01-top');

console.log('3. 顶部视角 + 隐藏玻璃');
await hide(['glass_shell', 'glass_left_door', 'glass_right_door'], false);
await shot('02-top-noglass');

console.log('4. 顶部视角 + 隐藏玻璃 + 隐藏车身（看骨架/引擎舱）');
await hide(['body_shell'], false);
await shot('03-top-noglass-nobody');

console.log('5. 恢复车身，看动力总成机位');
await hide(['body_shell'], true);
await view('engine');
await shot('04-engine-view');

console.log('6. 动力总成机位 + 隐藏玻璃');
await shot('05-engine-noglass');

console.log('7. 恢复玻璃，车尾 3/4');
await hide(['glass_shell', 'glass_left_door', 'glass_right_door'], true);
await view('rear');
await shot('06-rear');

console.log('8. 车尾 3/4 + 隐藏玻璃（看引擎舱）');
await hide(['glass_shell', 'glass_left_door', 'glass_right_door'], false);
await shot('07-rear-noglass');

// 顺便量一下 z 方向各层的高度：后甲板中线 y 与玻璃 y
const layers = await page.evaluate(() => {
  const THREE = window.__THREE__;
  const car = window.__CAR__();
  const pick = (name) => car.vehicle.getObjectByName(name);
  const rows = [];
  for (const name of ['body_shell', 'glass_shell', 'interior_dark', 'chrome', 'lights_red']) {
    const m = pick(name);
    if (!m) continue;
    const pos = m.geometry.attributes.position;
    const mw = m.matrixWorld;
    const v = new THREE.Vector3();
    const bins = new Map();
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i).applyMatrix4(mw);
      if (Math.abs(v.x) > 0.12) continue; // 只看中线附近
      const k = Math.round(v.z * 5) / 5;
      const b = bins.get(k) ?? { yMax: -9, yMin: 9, n: 0 };
      if (v.y > b.yMax) b.yMax = v.y;
      if (v.y < b.yMin) b.yMin = v.y;
      b.n++;
      bins.set(k, b);
    }
    rows.push({
      name,
      mid: [...bins.entries()].filter(([, b]) => b.n > 4).sort((a, b) => a[0] - b[0])
        .map(([z, b]) => ({ z, yTop: +b.yMax.toFixed(3), yBot: +b.yMin.toFixed(3), n: b.n })),
    });
  }
  return rows;
});
fs.writeFileSync('probe-layers.json', JSON.stringify(layers, null, 2));
console.log('\n=== 中线各层高度（z 步长 0.2）===');
for (const r of layers) {
  console.log('\n[' + r.name + ']');
  console.log('z:    ' + r.mid.map((o) => String(o.z).padStart(6)).join(''));
  console.log('top:  ' + r.mid.map((o) => String(o.yTop).padStart(6)).join(''));
  console.log('bot:  ' + r.mid.map((o) => String(o.yBot).padStart(6)).join(''));
  console.log('n:    ' + r.mid.map((o) => String(o.n).padStart(6)).join(''));
}
await browser.close();
