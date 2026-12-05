// 展厅建筑层：转台 + 环形柱廊背景 + 台沿受光弧。
//
// 为什么柱廊是「贴图圆柱」而不是真几何体：
//   相机绕车 360° 转，任何真实柱子都会在某一刻跑到镜头与车之间，把车挡掉。
//   圆柱背景板（cyclorama）把建筑放在半径 15m 外，相机永远在它内部 ——
//   建筑永远在车后面，不会遮挡，而且只有 1 个 draw call、0 盏灯。
//   汽车商业摄影本来也是这么拍的（无缝背景布 + 假窗）。
//
// 明度关系（这张图成不成立全靠它）：
//   墙比柱子亮 → 柱子是剪影；一旦反过来，柱子会变成一排白色栅栏，立刻掉档。
//   所以墙面在 2m 高附近有一道被光打亮的带，柱子压到接近纯黑。

import * as THREE from 'three';

const WALL_R = 15;
const WALL_H = 9;

// 圆柱背景贴图。uv 的 v=0 在圆柱底部，画布会上下翻转，
// 所以画布的 y=H 对应地面，y=0 对应 9m 高的顶部。
function makeBackdropTexture() {
  const W = 2048;
  const H = 1024;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');

  // 墙面竖向渐变：2m 附近最亮（灯打在墙上），往地面和顶棚两个方向压暗。
  // 峰值只到 #2b333d —— 再亮就会把车从背景里「推」出来，变成贴图而不是空间。
  // 画布 y=H 是墙脚。墙脚必须沉进纯黑：地面圆盘只有 7.5m 半径，
  // 再往外看到的是墙面本身 —— 墙脚一亮点，整个下半屏就是一片蓝灰色的雾。
  const wall = ctx.createLinearGradient(0, 0, 0, H);
  wall.addColorStop(0.00, '#000000');
  wall.addColorStop(0.30, '#080a0d');
  wall.addColorStop(0.48, '#151b22');
  wall.addColorStop(0.62, '#232b35');
  wall.addColorStop(0.72, '#2b333d');
  wall.addColorStop(0.84, '#151a21');
  wall.addColorStop(0.93, '#05070a');
  wall.addColorStop(1.00, '#000000');
  ctx.fillStyle = wall;
  ctx.fillRect(0, 0, W, H);

  // 柱廊：等距竖条，压到接近纯黑。
  const count = 22;
  const step = W / count;
  const colW = 36;
  for (let i = 0; i < count; i += 1) {
    const cx = i * step + step * 0.5;
    // 画布左右接缝要无缝：靠边的柱子补画一份到对侧
    [cx, cx - W, cx + W].forEach((x) => {
      const g = ctx.createLinearGradient(0, 0, 0, H);
      g.addColorStop(0.00, '#000000');
      g.addColorStop(0.55, '#070809');
      g.addColorStop(0.80, '#0a0c0f');
      g.addColorStop(1.00, '#020304');
      ctx.fillStyle = g;
      // 上细下粗：真实石柱有收分，等宽带子看起来像栅栏
      ctx.beginPath();
      ctx.moveTo(x - colW * 0.42, 0);
      ctx.lineTo(x + colW * 0.42, 0);
      ctx.lineTo(x + colW * 0.5, H * 0.97);
      ctx.lineTo(x - colW * 0.5, H * 0.97);
      ctx.closePath();
      ctx.fill();
      // 柱础：一块略宽的座，把柱子「放」到地上
      ctx.fillStyle = 'rgba(58,68,80,0.30)';
      ctx.fillRect(x - colW * 0.62, H * 0.94, colW * 1.24, H * 0.035);
      // 迎光边：只画一条，且极淡 —— 柱子的体积全靠这一笔
      const edge = ctx.createLinearGradient(0, 0, 0, H);
      edge.addColorStop(0.00, 'rgba(92,106,122,0.00)');
      edge.addColorStop(0.55, 'rgba(92,106,122,0.20)');
      edge.addColorStop(0.78, 'rgba(92,106,122,0.08)');
      edge.addColorStop(1.00, 'rgba(92,106,122,0.00)');
      ctx.fillStyle = edge;
      ctx.fillRect(x + colW / 2 - 3, 0, 3, H);
    });
  }

  // 檐口：柱头上方一道水平暗带，把「墙」和「顶」分开。
  // 没有它，柱子会一路顶到画面外，看起来像栅栏而不是建筑。
  const corniceY = H * 0.34;
  const cornice = ctx.createLinearGradient(0, corniceY - 18, 0, corniceY + 12);
  cornice.addColorStop(0.0, 'rgba(0,0,0,0)');
  cornice.addColorStop(0.55, 'rgba(140,156,176,0.20)');
  cornice.addColorStop(1.0, 'rgba(0,0,0,0)');
  ctx.fillStyle = cornice;
  ctx.fillRect(0, corniceY - 18, W, 30);

  // 柱脚不额外提亮：墙脚的亮度会让"地面之外"整片发灰，
  // 台沿那条受光弧才是唯一该亮的边。

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.anisotropy = 4;
  return texture;
}

// 转台顶面的「受光弧」：整圈均匀的加法亮线会读成霓虹灯管，
// 参考图里那条边其实是一处光源在金属边上的高光 —— 只在一段弧上亮。
// 这里用一张顶视画布画整圈 + 一段加亮弧，1 个 draw call 全搞定。
function makePlinthTopTexture() {
  const S = 1024;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = S;
  const ctx = canvas.getContext('2d');
  const c = S / 2;
  const r = (6.5 / 7.0) * c;      // 环半径：平面尺寸是 14m
  ctx.clearRect(0, 0, S, S);

  // 整圈极淡的边：让台子在任何角度都有边界
  ctx.lineWidth = 3;
  ctx.strokeStyle = 'rgba(150,172,196,0.045)';
  ctx.beginPath();
  ctx.arc(c, c, r, 0, Math.PI * 2);
  ctx.stroke();

  // 主高光弧：左前方 70° 一段，宽 26px 的柔边
  const arc = ctx.createLinearGradient(0, 0, S, S);
  arc.addColorStop(0.0, 'rgba(190,212,236,0.00)');
  arc.addColorStop(0.45, 'rgba(190,212,236,0.62)');
  arc.addColorStop(1.0, 'rgba(190,212,236,0.00)');
  ctx.strokeStyle = arc;
  for (let i = 0; i < 8; i += 1) {
    ctx.lineWidth = 14 - i * 1.6;
    ctx.globalAlpha = 0.055;
    ctx.beginPath();
    ctx.arc(c, c, r, Math.PI * 0.10, Math.PI * 0.62);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;

  // 台底溢光：环外侧一圈很淡的冷光，暗示台子下面是灯
  const spill = ctx.createRadialGradient(c, c, r * 0.99, c, c, r * 1.30);
  spill.addColorStop(0.0, 'rgba(96,124,156,0.10)');
  spill.addColorStop(0.5, 'rgba(80,104,132,0.06)');
  spill.addColorStop(1.0, 'rgba(0,0,0,0)');
  ctx.fillStyle = spill;
  ctx.beginPath();
  ctx.arc(c, c, r * 1.30, 0, Math.PI * 2);
  ctx.fill();

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

// 台体侧壁：顶部 10% 被台面的光照到，往下迅速沉进黑里。
// 没有这道渐变，26cm 的厚边就是一块贴在黑背景上的黑块。
function makePlinthSideTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  const g = ctx.createLinearGradient(0, 0, 0, 256);
  g.addColorStop(0.00, '#161c24');
  g.addColorStop(0.03, '#0e1319');
  g.addColorStop(0.22, '#060809');
  g.addColorStop(0.75, '#050608');
  g.addColorStop(1.00, '#020203');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 256);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

export function createHall() {
  const group = new THREE.Group();
  group.name = '__hall';

  // —— 环形柱廊背景 ——
  const backdrop = new THREE.Mesh(
    new THREE.CylinderGeometry(WALL_R, WALL_R, WALL_H, 96, 1, true),
    new THREE.MeshBasicMaterial({
      map: makeBackdropTexture(),
      side: THREE.BackSide,
      fog: true,
      depthWrite: false,
      toneMapped: false,
    })
  );
  backdrop.position.y = WALL_H * 0.5 - 0.3;
  backdrop.renderOrder = -2;
  group.add(backdrop);

  // —— 转台 ——
  // 顶面压在镜面下 2mm：倒影区完全不受影响，多出来的只是那一圈厚边。
  const sideMat = new THREE.MeshStandardMaterial({
    map: makePlinthSideTexture(),
    color: 0xffffff,
    roughness: 0.42,
    metalness: 0.55,
    transparent: true,
    opacity: 1,
  });
  const topMat = new THREE.MeshStandardMaterial({
    color: 0x080a0c, roughness: 0.5, metalness: 0.4, transparent: true, opacity: 1,
  });
  const plinth = new THREE.Mesh(
    new THREE.CylinderGeometry(6.56, 6.74, 0.26, 128, 1, false),
    [sideMat, topMat, topMat]
  );
  plinth.position.y = -0.15;
  group.add(plinth);

  // 台沿（受光弧 + 台底溢光）
  const rim = new THREE.Mesh(
    new THREE.PlaneGeometry(14, 14),
    new THREE.MeshBasicMaterial({
      map: makePlinthTopTexture(),
      transparent: true,
      opacity: 1,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    })
  );
  rim.rotation.x = -Math.PI / 2;
  rim.position.y = -0.008;
  group.add(rim);

  return {
    group,
    backdrop,
    plinth,
    rim,
    // 建筑本体只在「实体展厅」里出现；技术视图和制图台都该是空的
    setVisible(on) {
      backdrop.visible = !!on;
    },
    // 光照氛围的背景强/弱：只改 material.color 的标量，不换材质、不重编译。
    // 夜战压到 0.3 让柱廊沉进纯黑，影棚抬到 2 倍做高调无缝背景。
    setBackdropLevel(level) {
      backdrop.material.color.setScalar(Math.max(0, level));
    },
    // 转台跟着地面一起渐隐（进入蓝图/透视/全息时地板会消失，台子不能留在空中）
    groundItems: [
      { object: plinth, base: 1 },
      { object: rim, base: 1 },
    ],
  };
}
