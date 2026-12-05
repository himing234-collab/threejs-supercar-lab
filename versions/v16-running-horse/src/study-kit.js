// 单件研究台共用的 canvas 贴图工具（引擎剖解台与轮毂剖解台共用）
//
// 这里的函数全部在运行时生成贴图，不引入任何外部图片资源：
// 文字用 canvas 逐字绘制（避免 letterSpacing 兼容性），胎侧文字用极坐标排版，
// 盾徽用贝塞尔控制点拼出可辨识的跃马剪影。

import * as THREE from 'three';

// 普通文字贴图：手动字距，逐字绘制
export function textTexture(text, { w = 512, h = 128, font = 700, size = 86, color = '#ffffff', track = 10 } = {}) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const g = c.getContext('2d');
  g.clearRect(0, 0, w, h);
  g.fillStyle = color;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.font = `${font} ${size}px "Barlow Condensed", "Space Grotesk", sans-serif`;
  const chars = [...text];
  const widths = chars.map((ch) => g.measureText(ch).width);
  const total = widths.reduce((a, b) => a + b, 0) + track * (chars.length - 1);
  let x = (w - total) / 2;
  chars.forEach((ch, i) => {
    g.fillText(ch, x + widths[i] / 2, h / 2 + 2);
    x += widths[i] + track;
  });
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

// 法拉利盾徽：黄盾 + 黑跃马 + 顶部三色条
export function badgeTexture(size = 256) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  const s = size;
  g.clearRect(0, 0, s, s);
  const shield = () => {
    g.beginPath();
    g.moveTo(s * 0.14, s * 0.10);
    g.lineTo(s * 0.86, s * 0.10);
    g.lineTo(s * 0.86, s * 0.56);
    g.quadraticCurveTo(s * 0.84, s * 0.80, s * 0.50, s * 0.94);
    g.quadraticCurveTo(s * 0.16, s * 0.80, s * 0.14, s * 0.56);
    g.closePath();
  };
  shield();
  g.fillStyle = '#f0c419';
  g.fill();
  g.lineWidth = s * 0.035;
  g.strokeStyle = '#141414';
  g.stroke();
  [['#0f8a3c', 0], ['#f4f4f4', 1], ['#c8102e', 2]].forEach(([color, i]) => {
    g.fillStyle = color;
    g.fillRect(s * (0.14 + i * 0.24), s * 0.10, s * 0.24, s * 0.075);
  });
  g.save();
  g.translate(s * 0.50, s * 0.52);
  g.scale(s / 256, s / 256);
  g.fillStyle = '#141414';
  g.beginPath();
  g.moveTo(-6, 58);
  g.lineTo(-14, 40);
  g.lineTo(-26, 20);
  g.lineTo(-34, 2);
  g.lineTo(-26, -18);
  g.lineTo(-12, -34);
  g.lineTo(-2, -44);
  g.lineTo(10, -52);
  g.lineTo(20, -62);
  g.lineTo(26, -72);
  g.lineTo(34, -70);
  g.lineTo(42, -60);
  g.lineTo(34, -56);
  g.lineTo(28, -48);
  g.lineTo(22, -30);
  g.lineTo(18, -18);
  g.lineTo(30, -8);
  g.lineTo(44, -2);
  g.lineTo(40, 8);
  g.lineTo(24, 2);
  g.lineTo(14, 18);
  g.lineTo(6, 34);
  g.lineTo(2, 52);
  g.closePath();
  g.fill();
  g.restore();
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

// 01–05 编号牌：青框橙字，depthTest 关掉 → 永远压在几何最上层
export function numberSprite(text) {
  const S = 128;
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const g = c.getContext('2d');
  g.clearRect(0, 0, S, S);
  g.strokeStyle = 'rgba(120,212,246,.9)';
  g.lineWidth = 3;
  g.beginPath();
  g.roundRect ? g.roundRect(6, 6, S - 12, S - 12, 14) : g.rect(6, 6, S - 12, S - 12);
  g.stroke();
  g.fillStyle = 'rgba(9,26,38,.72)';
  g.fill();
  g.fillStyle = '#dff4ff';
  g.font = '600 62px "Barlow Condensed", sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(text, S / 2, S / 2 + 3);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({
    map: tex, transparent: true, depthWrite: false, depthTest: false, opacity: 0.92,
  }));
  sprite.scale.setScalar(0.125);
  sprite.renderOrder = 10;
  return sprite;
}

// 胎侧环形文字：沿圆周逐字旋转排版，模拟真实轮胎的品牌环 + 规格环。
// 贴在一块 RingGeometry 上，UV 已经是极坐标展开，所以只要按角度画字即可。
export function ringTextTexture({ top = 'F8 TRIBUTO', bottom = '295 / 35 ZR20', side = 'FORGED', size = 1024 } = {}) {
  const S = size;
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const g = c.getContext('2d');
  g.clearRect(0, 0, S, S);
  g.translate(S / 2, S / 2);

  const arc = (text, radius, startAngle, spread, fontSize, color, weight = 700) => {
    g.save();
    g.fillStyle = color;
    g.font = `${weight} ${fontSize}px "Barlow Condensed", "Space Grotesk", sans-serif`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    const chars = [...text];
    const step = spread / Math.max(1, chars.length - 1);
    chars.forEach((ch, i) => {
      const a = startAngle + step * i;
      g.save();
      g.rotate(a);
      g.translate(0, -radius);
      g.fillText(ch, 0, 0);
      g.restore();
    });
    g.restore();
  };

  // 顶部品牌 + 底部规格（底部文字要翻转 180° 才不是倒的）
  arc(top, S * 0.405, -Math.PI / 2 - 0.30, 0.60, S * 0.052, 'rgba(228,232,234,.86)');
  arc(bottom, S * 0.405, Math.PI / 2 - 0.26, 0.52, S * 0.046, 'rgba(214,219,222,.72)', 600);
  // 左右两侧小字
  arc(side, S * 0.415, -Math.PI / 2 + 0.98, 0.34, S * 0.030, 'rgba(190,197,202,.55)', 500);
  arc('MADE IN ITALY', S * 0.415, Math.PI / 2 + 1.10, 0.30, S * 0.026, 'rgba(190,197,202,.45)', 500);

  // 细圈：胎肩装饰线
  [0.365, 0.44].forEach((r) => {
    g.beginPath();
    g.arc(0, 0, S * r, 0, Math.PI * 2);
    g.strokeStyle = 'rgba(200,208,214,.16)';
    g.lineWidth = 2;
    g.stroke();
  });

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}
