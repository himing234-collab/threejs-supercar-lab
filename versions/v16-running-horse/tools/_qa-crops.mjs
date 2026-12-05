// 放大关键区域，便于肉眼判断硬边/裁切
import path from 'node:path';
import { mkdirSync } from 'node:fs';
import sharp from 'sharp';

const ROOT = path.resolve('public/_cmp/qa-visual');
const OUT = path.join(ROOT, '_crops');
mkdirSync(OUT, { recursive: true });

const jobs = [
  ['1440x900', '4.4', 260, 0, 480, 140, 3, 'desk-4.4-headtop'],
  ['1440x900', '5.3', 260, 0, 480, 160, 3, 'desk-5.3-headtop'],
  ['1440x900', '3', 200, 380, 300, 260, 3, 'desk-3-leftbox'],
  ['1024x768', '5.3', 140, 180, 260, 420, 3, 'tab-5.3-leftband'],
  ['1024x768', '4.4', 150, 590, 340, 150, 3, 'tab-4.4-groundband'],
  ['1024x768', '6.4', 240, 430, 320, 160, 3, 'tab-6.4-groundline'],
  ['430x860', '6.4', 0, 330, 130, 260, 3, 'mob-6.4-leftedge'],
  ['430x860', '4.4', 320, 300, 110, 300, 3, 'mob-4.4-rightedge'],
  ['430x860', '5.3', 180, 520, 200, 140, 3, 'mob-5.3-groundline'],
];

for (const [vp, t, left, top, w, h, scale, name] of jobs) {
  await sharp(path.join(ROOT, vp, `${t}.png`))
    .extract({ left, top, width: w, height: h })
    .resize(w * scale, h * scale, { kernel: 'nearest' })
    .toFile(path.join(OUT, `${name}.png`));
  console.log(`${name}.png`);
}
