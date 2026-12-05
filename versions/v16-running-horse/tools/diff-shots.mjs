// 两张截图的像素差异：在浏览器里用 canvas 解码，避免引入图像库。
// 用法：node tools/diff-shots.mjs <a> <b>
import { chromium } from 'playwright-core';
import { existsSync } from 'node:fs';

const [a, b] = process.argv.slice(2);
const VIEWS = (process.env.VIEWS || 'front,side,interior,top').split(',');
const MODES = (process.env.MODES || 'solid,blueprint').split(',');

const browser = await chromium.launch({ args: ['--use-angle=default', '--ignore-gpu-blocklist'] });
const page = await browser.newPage();
await page.goto('http://127.0.0.1:5173/_cmp/', { waitUntil: 'domcontentloaded' }).catch(() => {});
await page.setContent('<canvas id="c"></canvas>');

const rows = [];
for (const mode of MODES) {
  for (const view of VIEWS) {
    const fileA = `${a}-${mode}-${view}.png`;
    const fileB = `${b}-${mode}-${view}.png`;
    if (!existsSync(`public/_cmp/${fileA}`) || !existsSync(`public/_cmp/${fileB}`)) continue;
    const stat = await page.evaluate(async ([fa, fb]) => {
      const load = (src) => new Promise((res, rej) => {
        const img = new Image();
        img.onload = () => res(img);
        img.onerror = rej;
        img.src = src;
      });
      const [ia, ib] = await Promise.all([
        load(`/_cmp/${fa}?t=${Date.now()}`),
        load(`/_cmp/${fb}?t=${Date.now()}`),
      ]);
      const c = document.getElementById('c');
      c.width = ia.width; c.height = ia.height;
      const g = c.getContext('2d', { willReadFrequently: true });
      g.drawImage(ia, 0, 0);
      const da = g.getImageData(0, 0, c.width, c.height).data;
      g.clearRect(0, 0, c.width, c.height);
      g.drawImage(ib, 0, 0);
      const db = g.getImageData(0, 0, c.width, c.height).data;
      let sum = 0;
      let max = 0;
      let over8 = 0;
      let over24 = 0;
      const n = da.length / 4;
      for (let i = 0; i < da.length; i += 4) {
        const d = Math.max(
          Math.abs(da[i] - db[i]),
          Math.abs(da[i + 1] - db[i + 1]),
          Math.abs(da[i + 2] - db[i + 2]),
        );
        sum += d;
        if (d > max) max = d;
        if (d > 8) over8++;
        if (d > 24) over24++;
      }
      return {
        mean: +(sum / n).toFixed(2),
        max,
        over8: +((over8 / n) * 100).toFixed(2),
        over24: +((over24 / n) * 100).toFixed(2),
      };
    }, [fileA, fileB]);
    rows.push({ view: `${mode}/${view}`, ...stat });
  }
}

console.log('场景'.padEnd(18), '平均差'.padStart(7), '最大差'.padStart(7), '>8 占比'.padStart(8), '>24 占比'.padStart(9));
for (const r of rows) {
  console.log(
    r.view.padEnd(18),
    String(r.mean).padStart(7),
    String(r.max).padStart(7),
    `${r.over8}%`.padStart(8),
    `${r.over24}%`.padStart(9),
  );
}
await browser.close();
