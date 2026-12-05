// 光照氛围验收：空间让位、连点复位、特效保底、体积光束、六档布局。
// 用法：先 npm run build，再 node tools/mood-check.mjs
import { chromium } from 'playwright-core';
const b = await chromium.launch({ args: ['--use-angle=default', '--ignore-gpu-blocklist'] });
const p = await b.newPage({ viewport: { width: 1440, height: 900 } });
const errs = [];
p.on('pageerror', (e) => errs.push(e.message));
p.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
await p.goto('http://127.0.0.1:4173/?nointro', { waitUntil: 'domcontentloaded' });
await p.waitForFunction(() => document.documentElement.dataset.ready === 'true', null, { timeout: 180000 });
await p.waitForTimeout(1400);

const backdropLevel = () => p.evaluate(() => window.__STUDIO__().scene.getObjectByName('__hall').children[0].material.color.r);
await p.evaluate(() => window.__F8_LAB__.setMood('night'));
await p.waitForTimeout(1200);
const nightBackdrop = await backdropLevel();
await p.evaluate(() => window.__F8_LAB__.enterSpace('cockpit'));
await p.waitForTimeout(900);
const cockpitBackdrop = await backdropLevel();
await p.evaluate(() => window.__F8_LAB__.enterSpace('showroom'));
await p.waitForTimeout(1800);
const backBackdrop = await backdropLevel();

for (let i = 0; i < 5; i++) {
  await p.evaluate(() => document.querySelector('#reset-button').click());
  await p.waitForTimeout(260);
}
await p.waitForTimeout(500);
const afterReset = await p.evaluate(() => ({
  mood: window.__F8_LAB__.mood(),
  exposure: +window.__STUDIO__().renderer.toneMappingExposure.toFixed(3),
  bloom: +window.__STUDIO__().bloom.strength.toFixed(3),
  paint: window.__CAR__().getState().paint,
  mode: document.documentElement.dataset.mode,
}));

await p.evaluate(() => window.__F8_LAB__.setMood('night'));
await p.waitForTimeout(900);
await p.evaluate(() => window.__STUDIO__().setFx(false));
await p.waitForTimeout(300);
const fxOff = await p.evaluate(() => ({
  bloom: +window.__STUDIO__().bloom.strength.toFixed(3),
  enabled: window.__STUDIO__().bloom.enabled,
}));
await p.evaluate(() => { window.__CAR__().toggleLights('high'); });
await p.waitForTimeout(500);
const beams = await p.evaluate(() => ({
  visible: window.__CAR__().group.getObjectByName('__headlight_beams').visible,
  gain: window.__CAR__().beamGain(),
}));

const layout = [];
for (const [w, h] of [[1440, 900], [1280, 800], [1100, 760], [1024, 720], [820, 700], [430, 860]]) {
  await p.setViewportSize({ width: w, height: h });
  await p.waitForTimeout(320);
  layout.push(await p.evaluate(([w, h]) => {
    const head = document.querySelector('.dock-head');
    const bank = document.querySelector('.light-bank');
    return {
      size: `${w}x${h}`,
      overflowX: document.documentElement.scrollWidth - innerWidth,
      headOverflow: head.scrollWidth - head.clientWidth,
      bankOverflow: bank.scrollWidth - bank.clientWidth,
    };
  }, [w, h]));
}

console.log(JSON.stringify({
  backdrop: { night: nightBackdrop, cockpit: cockpitBackdrop, back: backBackdrop },
  afterReset, fxOff, beams, layout,
}, null, 1));
console.log('errors', errs.length ? errs.slice(0, 8) : 'none');
await b.close();
