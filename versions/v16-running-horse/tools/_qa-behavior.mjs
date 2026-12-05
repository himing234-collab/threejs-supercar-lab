// 行为回归验收：跃马入场（?intro=horse）
// 只读验收，不改源码。运行：node tools/_qa-behavior.mjs
import { chromium } from 'playwright-core';

const BASE = 'http://127.0.0.1:5173/';
const READY_TIMEOUT = 180000;

const browser = await chromium.launch({
  args: ['--use-angle=default', '--enable-gpu-rasterization', '--ignore-gpu-blocklist'],
});

const report = [];
function push(item, pass, evidence) {
  report.push({ item, pass, evidence });
  console.log(`[${pass ? 'PASS' : 'FAIL'}] ${item} :: ${evidence}`);
}

function watch(page, bag) {
  page.on('console', (msg) => {
    if (msg.type() === 'error') bag.consoleErrors.push(msg.text());
  });
  page.on('pageerror', (err) => bag.pageErrors.push(String(err && err.message ? err.message : err)));
}

async function newPage(viewport = { width: 1440, height: 900 }, reducedMotion = null) {
  const page = await browser.newPage({ viewport });
  if (reducedMotion) await page.emulateMedia({ reducedMotion });
  const bag = { consoleErrors: [], pageErrors: [] };
  watch(page, bag);
  return { page, bag };
}

// 安装观测：记录 #horse-intro 的移除次数 / 透明度变化 / 存活时长
async function installIntroObserver(page) {
  await page.evaluate(() => {
    window.__QA__ = { removals: 0, addedAt: 0, doneAt: 0, opacityLog: [] };
    const obs = new MutationObserver((records) => {
      for (const r of records) {
        for (const n of r.removedNodes) {
          if (n.id === 'horse-intro') window.__QA__.removals++;
        }
        if (r.type === 'attributes' && r.target.id === 'horse-intro') {
          if (r.target.classList.contains('is-done') && !window.__QA__.doneAt) {
            window.__QA__.doneAt = performance.now();
          }
        }
      }
    });
    obs.observe(document.body, { childList: true, subtree: false, attributes: true, attributeFilter: ['class'], attributeOldValue: false });
    window.__QA_OBS__ = obs;
  });
}

async function waitReady(page) {
  await page.waitForFunction(() => document.documentElement.dataset.ready === 'true', null, {
    timeout: READY_TIMEOUT,
    polling: 100,
  });
}

// ---------- 1. 默认流程未受影响 ----------
for (const [label, url] of [
  ['默认 /', BASE],
  ['/?nointro', BASE + '?nointro'],
]) {
  const { page, bag } = await newPage();
  const t0 = Date.now();
  await page.goto(url, { waitUntil: 'domcontentloaded' });
  let readyOk = true;
  try {
    await waitReady(page);
  } catch {
    readyOk = false;
  }
  const readyMs = Date.now() - t0;
  await page.waitForTimeout(2500);
  const snap = await page.evaluate(() => ({
    hasIntro: Boolean(document.getElementById('horse-intro')),
    ready: document.documentElement.dataset.ready,
    introCount: document.querySelectorAll('#horse-intro').length,
  }));
  const pass = readyOk && snap.ready === 'true' && !snap.hasIntro && bag.consoleErrors.length === 0 && bag.pageErrors.length === 0;
  push(
    `1. ${label}：无 #horse-intro、ready=true、零错误`,
    pass,
    `ready=${snap.ready} (${readyMs}ms)，#horse-intro=${snap.hasIntro}，consoleErrors=${bag.consoleErrors.length}${bag.consoleErrors.length ? ' ' + JSON.stringify(bag.consoleErrors.slice(0, 3)) : ''}，pageErrors=${bag.pageErrors.length}${bag.pageErrors.length ? ' ' + JSON.stringify(bag.pageErrors.slice(0, 3)) : ''}`
  );
  await page.close();
}

// ---------- 2. 入场入口与真实时长 ----------
{
  const { page, bag } = await newPage();
  await page.goto(BASE + '?intro=horse', { waitUntil: 'domcontentloaded' });
  await waitReady(page);
  const appeared = await page.evaluate(() => Boolean(document.getElementById('horse-intro')));
  await page.waitForFunction(() => (window.__F8_LAB__?.introHorse()?.progress || 0) > 0, null, { timeout: 30000, polling: 'raf' });
  await installIntroObserver(page);
  const start = await page.evaluate(() => performance.now());
  // 采样中途进度，确认动画真的在推进（不是卡在首帧）
  await page.waitForTimeout(2000);
  const mid = await page.evaluate(() => ({
    p: window.__F8_LAB__?.introHorse()?.progress ?? null,
    alive: Boolean(document.getElementById('horse-intro')),
  }));
  const removed = await page
    .waitForFunction(() => !document.getElementById('horse-intro'), null, { timeout: 30000, polling: 'raf' })
    .then(() => true)
    .catch(() => false);
  const end = await page.evaluate(() => performance.now());
  const qa = await page.evaluate(() => window.__QA__);
  const dur = (end - start) / 1000;
  const expected = 11.17; // 10.75s 时间轴 + 0.42s 移除
  const diff = dur - expected;
  const pass = appeared && removed && Math.abs(diff) <= 1.2 && bag.consoleErrors.length === 0 && bag.pageErrors.length === 0 && mid.p > 0.05;
  push(
    '2. /?intro=horse 出现 #horse-intro 且全长 ≈11.17s',
    pass,
    `appeared=${appeared}，removed=${removed}，实测 ${dur.toFixed(2)}s（期望 ${expected}s，偏差 ${diff >= 0 ? '+' : ''}${diff.toFixed(2)}s），2s 处 progress=${mid.p?.toFixed(2)}，is-done@${qa.doneAt ? ((qa.doneAt - start) / 1000).toFixed(2) + 's' : 'n/a'}，removals=${qa.removals}，consoleErrors=${bag.consoleErrors.length}${bag.consoleErrors.length ? ' ' + JSON.stringify(bag.consoleErrors.slice(0, 3)) : ''}`
  );
  await page.close();
}

// ---------- 3. 跳过：ESC / 点击 ----------
async function skipCase(kind) {
  const { page, bag } = await newPage();
  await page.goto(BASE + '?intro=horse&nointro', { waitUntil: 'domcontentloaded' });
  await waitReady(page);
  await page.waitForFunction(() => (window.__F8_LAB__?.introHorse()?.progress || 0) > 0.12, null, { timeout: 30000, polling: 'raf' });
  await installIntroObserver(page);
  const start = await page.evaluate(() => performance.now());
  if (kind === 'esc') {
    await page.keyboard.press('Escape');
  } else {
    await page.mouse.click(720, 450);
  }
  await page.waitForTimeout(300);
  const fadeSnap = await page.evaluate(() => {
    const el = document.getElementById('horse-intro');
    return {
      alive: Boolean(el),
      opacity: el ? Number(getComputedStyle(el).opacity) : null,
      done: el ? el.classList.contains('is-done') : null,
    };
  });
  const removed = await page
    .waitForFunction(() => !document.getElementById('horse-intro'), null, { timeout: 8000, polling: 'raf' })
    .then(() => true)
    .catch(() => false);
  const end = await page.evaluate(() => performance.now());
  const qa = await page.evaluate(() => window.__QA__);
  // 主场景可用性：controls 开 + 拖动有响应
  await page.waitForTimeout(600);
  const before = await page.evaluate(() => {
    const s = window.__STUDIO__();
    const c = s.camera.position;
    return { p: [c.x, c.y, c.z], enabled: s.controls.enabled, tx: s.controls.target.x };
  });
  await page.mouse.move(700, 430);
  await page.mouse.down();
  for (let i = 1; i <= 12; i++) await page.mouse.move(700 + i * 14, 430 + i * 2);
  await page.mouse.up();
  await page.waitForTimeout(500);
  const after = await page.evaluate(() => {
    const s = window.__STUDIO__();
    const c = s.camera.position;
    return { p: [c.x, c.y, c.z], enabled: s.controls.enabled, tx: s.controls.target.x };
  });
  const delta = Math.hypot(after.p[0] - before.p[0], after.p[1] - before.p[1], after.p[2] - before.p[2]);
  const dur = (end - start) / 1000;
  const fadeOk = !fadeSnap.alive || fadeSnap.opacity < 0.6;
  const pass = removed && dur < 1.2 && before.enabled === true && delta > 0.05 && qa.removals === 1 && bag.consoleErrors.length === 0 && bag.pageErrors.length === 0;
  push(
    `3. 跳过（${kind === 'esc' ? 'Escape' : '点击画面'}）：淡出移除 + 主场景可拖动`,
    pass,
    `移除耗时 ${dur.toFixed(2)}s，300ms 时 opacity=${fadeSnap.opacity?.toFixed(3)} done=${fadeSnap.done}，removals=${qa.removals}，controls.enabled=${before.enabled}，拖动位移 Δ=${delta.toFixed(3)}，consoleErrors=${bag.consoleErrors.length}${bag.consoleErrors.length ? ' ' + JSON.stringify(bag.consoleErrors.slice(0, 3)) : ''}`
  );
  await page.close();
}
await skipCase('esc');
await skipCase('click');

// ---------- 4. 重复触发保护：连按 3 次 ESC ----------
{
  const { page, bag } = await newPage();
  await page.goto(BASE + '?intro=horse&nointro', { waitUntil: 'domcontentloaded' });
  await waitReady(page);
  await page.waitForFunction(() => (window.__F8_LAB__?.introHorse()?.progress || 0) > 0.1, null, { timeout: 30000, polling: 'raf' });
  await installIntroObserver(page);
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  const removed = await page
    .waitForFunction(() => !document.getElementById('horse-intro'), null, { timeout: 8000, polling: 'raf' })
    .then(() => true)
    .catch(() => false);
  await page.waitForTimeout(900);
  const qa = await page.evaluate(() => window.__QA__);
  const extra = await page.evaluate(() => ({
    hasIntro: Boolean(document.getElementById('horse-intro')),
    progress: window.__F8_LAB__?.introHorse()?.progress,
    active: window.__F8_LAB__?.introHorse()?.active,
    controls: window.__STUDIO__().controls.enabled,
  }));
  const pass = removed && qa.removals === 1 && !extra.hasIntro && bag.consoleErrors.length === 0 && bag.pageErrors.length === 0;
  push(
    '4. 连按 3 次 Escape 不报错、只移除一次',
    pass,
    `removals=${qa.removals}（应为 1），残留=${extra.hasIntro}，intro.active=${extra.active}，controls.enabled=${extra.controls}，consoleErrors=${bag.consoleErrors.length}${bag.consoleErrors.length ? ' ' + JSON.stringify(bag.consoleErrors.slice(0, 3)) : ''}，pageErrors=${bag.pageErrors.length}`
  );
  await page.close();
}

// ---------- 5. prefers-reduced-motion: reduce ----------
{
  const { page, bag } = await newPage({ width: 1440, height: 900 }, 'reduce');
  const probe = await page.evaluate(() => matchMedia('(prefers-reduced-motion: reduce)').matches);
  await page.goto(BASE + '?intro=horse&nointro', { waitUntil: 'domcontentloaded' });
  await waitReady(page);
  const t0 = await page.evaluate(() => performance.now());
  let appeared = false;
  let maxOpacityAlive = 0;
  for (let i = 0; i < 10; i++) {
    await page.waitForTimeout(150);
    const s = await page.evaluate(() => ({ alive: Boolean(document.getElementById('horse-intro')), en: window.__STUDIO__()?.controls.enabled, p: window.__F8_LAB__?.introHorse()?.active }));
    if (s.alive) appeared = true;
    if (s.p) maxOpacityAlive++;
    if (i === 9) var last = s;
  }
  const elapsed = (await page.evaluate(() => performance.now()) - t0) / 1000;
  // 主场景可用：拖动
  const b = await page.evaluate(() => { const c = window.__STUDIO__().camera.position; return [c.x, c.y, c.z]; });
  await page.mouse.move(700, 430);
  await page.mouse.down();
  for (let i = 1; i <= 12; i++) await page.mouse.move(700 + i * 14, 430 + i * 2);
  await page.mouse.up();
  await page.waitForTimeout(500);
  const a = await page.evaluate(() => { const c = window.__STUDIO__().camera.position; return [c.x, c.y, c.z]; });
  const delta = Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
  const pass = probe && !appeared && last.en === true && delta > 0.05 && bag.consoleErrors.length === 0 && bag.pageErrors.length === 0;
  push(
    '5. reduced-motion：不播动画、直接交还主场景、无报错',
    pass,
    `matchMedia.reduce=${probe}，#horse-intro 出现过=${appeared}，${elapsed.toFixed(2)}s 内 intro.active=${last.p}，controls.enabled=${last.en}，拖动 Δ=${delta.toFixed(3)}，consoleErrors=${bag.consoleErrors.length}${bag.consoleErrors.length ? ' ' + JSON.stringify(bag.consoleErrors.slice(0, 3)) : ''}`
  );
  await page.close();
}

// ---------- 6. 移动端 430x860 横向溢出 ----------
{
  const { page, bag } = await newPage({ width: 430, height: 860 });
  await page.goto(BASE + '?intro=horse&nointro', { waitUntil: 'domcontentloaded' });
  await waitReady(page);
  await page.waitForFunction(() => (window.__F8_LAB__?.introHorse()?.progress || 0) > 0, null, { timeout: 30000, polling: 'raf' });
  const samples = [];
  for (let i = 0; i < 8; i++) {
    await page.waitForTimeout(600);
    const s = await page.evaluate(() => ({
      p: +(window.__F8_LAB__?.introHorse()?.progress || 0).toFixed(2),
      sw: document.documentElement.scrollWidth,
      iw: window.innerWidth,
      bw: document.body.scrollWidth,
      alive: Boolean(document.getElementById('horse-intro')),
    }));
    samples.push(s);
    if (!s.alive) break;
  }
  const overflow = samples.filter((s) => s.sw > s.iw);
  const pass = overflow.length === 0 && bag.consoleErrors.length === 0 && bag.pageErrors.length === 0;
  push(
    '6. 移动端 430x860 入场期间无横向溢出',
    pass,
    `采样 ${samples.length} 次：` + samples.map((s) => `p${s.p} sw${s.sw}/iw${s.iw} bw${s.bw}${s.alive ? '' : '(已移除)'}`).join('；') + `，溢出次数=${overflow.length}，consoleErrors=${bag.consoleErrors.length}${bag.consoleErrors.length ? ' ' + JSON.stringify(bag.consoleErrors.slice(0, 3)) : ''}`
  );
  await page.close();
}

// ---------- 附加：入场不是黑屏（素材可解码、图层在叠） ----------
if (process.argv.includes('--visual')) {
  const { page, bag } = await newPage();
  await page.goto(BASE + '?intro=horse&nointro', { waitUntil: 'domcontentloaded' });
  await waitReady(page);
  await page.waitForFunction(() => (window.__F8_LAB__?.introHorse()?.progress || 0) > 0.3, null, { timeout: 30000, polling: 'raf' });
  const probe = await page.evaluate(() => {
    const lum = (img) => {
      const c = document.createElement('canvas');
      c.width = 48; c.height = 48;
      const ctx = c.getContext('2d');
      ctx.drawImage(img, 0, 0, 48, 48);
      const d = ctx.getImageData(0, 0, 48, 48).data;
      let sum = 0;
      for (let i = 0; i < d.length; i += 4) sum += (d[i] * 0.3 + d[i + 1] * 0.59 + d[i + 2] * 0.11) / 255;
      return +(sum / (48 * 48)).toFixed(3);
    };
    const pick = (sel) => {
      const el = document.querySelector(sel);
      return el ? { op: +Number(getComputedStyle(el).opacity).toFixed(3), nw: el.naturalWidth || 0, lum: el.tagName === 'IMG' ? lum(el) : null } : null;
    };
    const cv = document.querySelector('.hi-particles');
    return { p: +window.__F8_LAB__.introHorse().progress.toFixed(2), solid: pick('.hi-solid'), energy: pick('.hi-energy'), sheet: pick('.hi-sheet'), canvas: cv ? [cv.width, cv.height] : null };
  });
  await page.screenshot({ path: 'tools/_qa-horse-mid.png' });
  const ok = probe.solid?.nw > 0 && probe.solid?.lum > 0.02 && probe.canvas?.[0] > 0 && bag.consoleErrors.length === 0 && bag.pageErrors.length === 0;
  push(
    '附加. 入场画面非黑屏（素材已解码、图层在叠）',
    ok,
    `p=${probe.p}，solid{op:${probe.solid?.op},nw:${probe.solid?.nw},lum:${probe.solid?.lum}}，energy{op:${probe.energy?.op},lum:${probe.energy?.lum}}，sheet{op:${probe.sheet?.op},lum:${probe.sheet?.lum}}，canvas=${probe.canvas?.join('x')}，截图 tools/_qa-horse-mid.png`
  );
  await page.close();
}

await browser.close();

const failed = report.filter((r) => !r.pass);
console.log('\n=== 汇总 ===');
console.log(`通过 ${report.length - failed.length}/${report.length}`);
if (failed.length) console.log('失败项：\n' + failed.map((f) => '- ' + f.item).join('\n'));
process.exitCode = failed.length ? 1 : 0;
