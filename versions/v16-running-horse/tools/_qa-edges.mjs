// 客观量化：每帧内容包围盒 / 贴边裁切 / 竖直边突变
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';

const ROOT = path.resolve('public/_cmp/qa-visual');

for (const vp of readdirSync(ROOT)) {
  const dir = path.join(ROOT, vp);
  for (const f of readdirSync(dir).filter((n) => n.endsWith('.png'))) {
    const { data, info } = await sharp(path.join(dir, f)).removeAlpha().raw().toBuffer({ resolveWithObject: true });
    const { width: W, height: H, channels: C } = info;
    const lum = (x, y) => {
      const i = (y * W + x) * C;
      return (data[i] * 0.3 + data[i + 1] * 0.59 + data[i + 2] * 0.11) / 255;
    };
    // 以 8/255 为阈值统计行/列最大亮度，判断内容是否贴边
    let top = H, bottom = -1, left = W, right = -1;
    const rowMax = new Float32Array(H);
    const colMax = new Float32Array(W);
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const v = lum(x, y);
        if (v > 0.031) {
          if (y < top) top = y;
          if (y > bottom) bottom = y;
          if (x < left) left = x;
          if (x > right) right = x;
        }
        if (v > rowMax[y]) rowMax[y] = v;
        if (v > colMax[x]) colMax[x] = v;
      }
    }
    // 上下 3 行 / 左右 3 列的最高亮度（贴边就会被裁）
    const edge = {
      topRow: Math.max(...rowMax.slice(0, 3)).toFixed(3),
      botRow: Math.max(...rowMax.slice(H - 3)).toFixed(3),
      leftCol: Math.max(...colMax.slice(0, 3)).toFixed(3),
      rightCol: Math.max(...colMax.slice(W - 3)).toFixed(3),
    };
    // 竖直硬边：相邻列最大亮度差 > 0.25 的位置（排除 60px 内的画面外框）
    const jumps = [];
    for (let x = 61; x < W - 61; x++) {
      const d = Math.abs(colMax[x] - colMax[x - 1]);
      if (d > 0.25) jumps.push(`${x}:${d.toFixed(2)}`);
    }
    console.log(
      `${vp.padEnd(9)} ${f.padEnd(7)} bbox[L${left} R${W - 1 - right} T${top} B${H - 1 - bottom}]`,
      `edge L${edge.leftCol} R${edge.rightCol} T${edge.topRow} B${edge.botRow}`,
      `jumps:${jumps.slice(0, 6).join(',') || 'none'}`,
    );
  }
}
