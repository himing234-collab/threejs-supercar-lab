// 光带着色器可视化：把 w（前方距离）与 lateral（横向光型）分别输出成色阶。
//   node tools/debug-pool2.mjs
import { chromium } from 'playwright-core';
import fs from 'node:fs';

fs.mkdirSync('lights-shots', { recursive: true });
const browser = await chromium.launch({ args: ['--use-angle=default', '--enable-gpu-rasterization', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1000, height: 640 }, deviceScaleFactor: 1.5 });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
await page.goto('http://127.0.0.1:5173/?nointro', { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => document.documentElement.dataset.ready === 'true', null, { timeout: 90000 });
await page.waitForTimeout(1400);
await page.evaluate(() => document.querySelectorAll('.hud,.control-console,.side-panel,.system-footer').forEach((e) => { e.style.display = 'none'; }));
await page.evaluate(() => window.__CAR__().toggleLights('low'));

const setPoolShader = async (code) => {
  await page.evaluate((c) => {
    const car = window.__CAR__();
    const group = car.group.getObjectByName('__headlight_beams');
    group.traverse((o) => {
      if (o.isMesh && o.material.uniforms?.uLampA) {
        o.material.fragmentShader = c;
        o.material.needsUpdate = true;
      }
    });
  }, code);
  await page.waitForTimeout(700);
};

const cam = async (px, py, pz, tx, ty, tz) => {
  await page.evaluate(({ px, py, pz, tx, ty, tz }) => {
    const s = window.__STUDIO__();
    s.camera.position.set(px, py, pz);
    s.controls.target.set(tx, ty, tz);
    s.controls.update();
  }, { px, py, pz, tx, ty, tz });
  await page.waitForTimeout(700);
};

// 顶视，覆盖整个光带范围
await cam(0.02, 11, -13, 0, 0, -13);

// A: 输出 w（前方距离），红=近 绿=远
await setPoolShader(`
  varying vec3 vWorld;
  void main() {
    float w = -1.95 - vWorld.z;
    float a = clamp(w / 26.0, 0.0, 1.0);
    gl_FragColor = vec4(a, 1.0 - a, 0.0, 1.0);
  }
`);
await page.screenshot({ path: 'lights-shots/E1-w-gradient.png' });

// B: 输出横向 u 的正负（红=右 绿=左）
await setPoolShader(`
  varying vec3 vWorld;
  void main() {
    float u = vWorld.x + 0.715;
    gl_FragColor = vec4(clamp(u * 0.4 + 0.5, 0.0, 1.0), clamp(-u * 0.4 + 0.5, 0.0, 1.0), 0.2, 1.0);
  }
`);
await page.screenshot({ path: 'lights-shots/E2-u-gradient.png' });

// C: 输出 lateral（横向光型遮罩），白=亮
await setPoolShader(`
  uniform vec2 uLampA;
  uniform vec2 uLampB;
  uniform float uCut;
  varying vec3 vWorld;
  float sidePattern(vec2 lamp, vec2 p) {
    float u = p.x - lamp.x;
    float w = lamp.y - p.y;
    if (w < 0.30) return 0.0;
    float leftEdge = w * 0.155;
    float rightEdge = w * 0.155 + (uCut > 0.5 ? max(0.0, w - 3.0) * 0.268 : 0.0);
    float mL = 1.0 - smoothstep(leftEdge * 0.58, leftEdge, -u);
    float mR = 1.0 - smoothstep(rightEdge * 0.58, rightEdge, u);
    return mL * mR;
  }
  void main() {
    vec2 p = vec2(vWorld.x, vWorld.z);
    float a = max(sidePattern(uLampA, p), sidePattern(uLampB, p));
    gl_FragColor = vec4(vec3(a), 1.0);
  }
`);
await page.screenshot({ path: 'lights-shots/E3-lateral.png' });

// D: 恢复原 shader（重新加载页面）
await page.reload({ waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => document.documentElement.dataset.ready === 'true', null, { timeout: 90000 });
console.log('错误', errors.length ? errors.slice(0, 4) : '无');
await browser.close();
