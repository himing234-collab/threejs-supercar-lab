// 引擎暴力美学材质库 —— 全部程序化，无外部贴图。
//
// 研究台（engine.js）与整车 Lexan 舱下引擎（car.js）共用同一批材质实例：
// 这样「点火 → 排气炽热」只需要改一次 emissiveIntensity，两处同时生效，
// 也保证隔着玻璃看到的那台机器和研究台上拆开的是同一台。
//
// 参考基准：F8 TRIBUTO 的 F154 CG —— 红色皱纹漆 plenum、双涡管涡轮、
// 回火色不锈钢排气、铸铝缸体、碳纤维隔热板、阳极氧化接头。

import * as THREE from 'three';

let cache = null;
let heat = 0;

function canvas2d(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return { c, g: c.getContext('2d') };
}

function tex(c, { srgb = true, repeat = null } = {}) {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.anisotropy = 8;
  if (repeat) {
    t.wrapS = THREE.RepeatWrapping;
    t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(repeat[0], repeat[1]);
  }
  return t;
}

// —————————— 回火色不锈钢：暗褐 → 紫 → 橙 → 亮橙 ——————————
// 沿 U 方向（管长）渐变。map 同时当 emissiveMap 用：
// 暗段几乎不发光，橙段自己会亮，所以怠速时只有涡轮一侧「红」。
function heatTexture() {
  const { c, g } = canvas2d(512, 64);
  const grad = g.createLinearGradient(0, 0, 512, 0);
  grad.addColorStop(0.00, '#241d19');
  grad.addColorStop(0.18, '#33251f');
  grad.addColorStop(0.34, '#4a2f28');
  grad.addColorStop(0.46, '#5d3038');   // 回火紫
  grad.addColorStop(0.58, '#7a3526');
  grad.addColorStop(0.70, '#a34a1c');
  grad.addColorStop(0.82, '#c8681a');
  grad.addColorStop(0.92, '#e58a24');
  grad.addColorStop(1.00, '#ffb347');
  g.fillStyle = grad;
  g.fillRect(0, 0, 512, 64);

  // 纵向拉丝 + 焊缝暗纹：让平面渐变看起来是金属，不是色卡
  for (let i = 0; i < 320; i += 1) {
    const y = Math.random() * 64;
    g.strokeStyle = `rgba(0,0,0,${0.03 + Math.random() * 0.07})`;
    g.lineWidth = Math.random() < 0.84 ? 1 : 2;
    g.beginPath();
    g.moveTo(0, y);
    g.lineTo(512, y + (Math.random() - 0.5) * 2);
    g.stroke();
  }
  // 三段焊道
  [0.30, 0.63, 0.88].forEach((u) => {
    const x = u * 512;
    g.strokeStyle = 'rgba(20,12,10,.55)';
    g.lineWidth = 3;
    g.beginPath();
    g.moveTo(x, 0);
    g.lineTo(x, 64);
    g.stroke();
    g.strokeStyle = 'rgba(255,190,120,.18)';
    g.lineWidth = 1;
    g.beginPath();
    g.moveTo(x + 2.5, 0);
    g.lineTo(x + 2.5, 64);
    g.stroke();
  });
  return tex(c);
}

// —————————— 碳纤维 2×2 斜纹 ——————————
function carbonTexture() {
  const S = 128;
  const { c, g } = canvas2d(S, S);
  const cell = 16;
  for (let y = 0; y < S; y += cell) {
    for (let x = 0; x < S; x += cell) {
      const odd = ((x / cell) + (y / cell)) % 2 === 0;
      const base = odd ? 34 : 24;
      g.fillStyle = `rgb(${base},${base + 2},${base + 4})`;
      g.fillRect(x, y, cell, cell);
      // 纤维方向：奇偶格交替横向/纵向高光
      const lg = odd
        ? g.createLinearGradient(x, y, x, y + cell)
        : g.createLinearGradient(x, y, x + cell, y);
      lg.addColorStop(0, 'rgba(255,255,255,0.00)');
      lg.addColorStop(0.45, 'rgba(190,205,215,0.10)');
      lg.addColorStop(0.55, 'rgba(255,255,255,0.14)');
      lg.addColorStop(1, 'rgba(255,255,255,0.00)');
      g.fillStyle = lg;
      g.fillRect(x, y, cell, cell);
    }
  }
  return tex(c, { srgb: true, repeat: [3, 3] });
}

// —————————— 铸铝粗糙度 ——————————
function castTexture() {
  const S = 256;
  const { c, g } = canvas2d(S, S);
  g.fillStyle = '#808080';
  g.fillRect(0, 0, S, S);
  // 粗颗粒（铸造麻面）+ 少量大块斑（油污）
  for (let i = 0; i < 5200; i += 1) {
    const v = 96 + Math.random() * 96;
    g.fillStyle = `rgba(${v},${v},${v},${0.25 + Math.random() * 0.5})`;
    const r = Math.random() < 0.9 ? 1 : 2 + Math.random() * 2;
    g.beginPath();
    g.arc(Math.random() * S, Math.random() * S, r, 0, Math.PI * 2);
    g.fill();
  }
  for (let i = 0; i < 26; i += 1) {
    const gr = g.createRadialGradient(
      Math.random() * S, Math.random() * S, 2,
      Math.random() * S, Math.random() * S, 18 + Math.random() * 30
    );
    gr.addColorStop(0, 'rgba(40,36,30,0.22)');
    gr.addColorStop(1, 'rgba(40,36,30,0)');
    g.fillStyle = gr;
    g.fillRect(0, 0, S, S);
  }
  return tex(c, { srgb: false, repeat: [2, 2] });
}

// —————————— 热盾冲孔（alphaMap：白=实体，黑=孔）——————————
function perforatedTexture() {
  const S = 128;
  const { c, g } = canvas2d(S, S);
  g.fillStyle = '#fff';
  g.fillRect(0, 0, S, S);
  const step = 16;
  g.fillStyle = '#000';
  for (let y = step / 2; y < S; y += step) {
    for (let x = step / 2; x < S; x += step) {
      g.beginPath();
      g.arc(x + ((y / step) % 2 ? step / 2 : 0), y, 4.2, 0, Math.PI * 2);
      g.fill();
    }
  }
  return tex(c, { srgb: false, repeat: [9, 5] });
}

// —————————— 皱纹漆（Ferrari 红 plenum 的锤纹）——————————
function wrinkleTexture() {
  const S = 128;
  const { c, g } = canvas2d(S, S);
  g.fillStyle = '#808080';
  g.fillRect(0, 0, S, S);
  for (let i = 0; i < 2600; i += 1) {
    const v = 70 + Math.random() * 110;
    g.fillStyle = `rgba(${v},${v},${v},0.55)`;
    g.beginPath();
    g.arc(Math.random() * S, Math.random() * S, 1 + Math.random() * 2.4, 0, Math.PI * 2);
    g.fill();
  }
  return tex(c, { srgb: false, repeat: [4, 2] });
}

// —————————— 材质表 ——————————
export function createEngineMaterials() {
  if (cache) return cache;
  const heatMap = heatTexture();
  const carbonMap = carbonTexture();
  const castMap = castTexture();
  const perfMap = perforatedTexture();
  const wrinkleMap = wrinkleTexture();

  cache = {
    // 热态不锈钢：排气歧管、涡轮蜗壳、集束、排气尾段
    heat: new THREE.MeshStandardMaterial({
      map: heatMap,
      emissiveMap: heatMap,
      emissive: 0xff5a18,
      emissiveIntensity: 0.58,
      metalness: 0.88,
      roughness: 0.36,
      envMapIntensity: 1.0,
    }),
    // 涡轮压气机壳：铸铝，比缸体亮一档
    aluCast: new THREE.MeshStandardMaterial({
      color: 0x7c8285, metalness: 0.82, roughness: 0.56,
      roughnessMap: castMap, envMapIntensity: 0.68,
    }),
    // 机加工面：法兰、卡箍、进气歧管、中冷管
    aluMachined: new THREE.MeshStandardMaterial({
      color: 0x8b9399, metalness: 0.88, roughness: 0.33, envMapIntensity: 0.78,
    }),
    // 哑光铝管：中冷管、进气管。比机加工面暗、比铸铝干净，
    // 图 3 的管路是「用过的铝」，不是不锈钢展件。
    aluPipe: new THREE.MeshStandardMaterial({
      color: 0x767e84, metalness: 0.86, roughness: 0.40, envMapIntensity: 0.52,
    }),
    // 暗铸铝：缸体附件、支架
    aluDark: new THREE.MeshStandardMaterial({
      color: 0x565e63, metalness: 0.74, roughness: 0.58, roughnessMap: castMap,
    }),
    // 铸铁缸体：比 v12 更黑更粗糙，红 plenum 才会跳出来
    block: new THREE.MeshStandardMaterial({
      color: 0x22262a, metalness: 0.56, roughness: 0.66, roughnessMap: castMap,
    }),
    // 红色皱纹漆：plenum、气门室盖
    red: new THREE.MeshStandardMaterial({
      color: 0xa30f1a, metalness: 0.46, roughness: 0.38,
      emissive: 0x140203, emissiveIntensity: 0.20,
      bumpMap: wrinkleMap, bumpScale: 0.0016,
    }),
    redDark: new THREE.MeshStandardMaterial({
      color: 0x620a10, metalness: 0.50, roughness: 0.46,
      bumpMap: wrinkleMap, bumpScale: 0.0014,
    }),
    // 碳纤维：隔热板、进气隔板、护罩
    carbon: new THREE.MeshStandardMaterial({
      map: carbonMap, metalness: 0.40, roughness: 0.32, envMapIntensity: 1.3,
    }),
    // 阳极氧化橙：管路接头、机油盖、涡轮铭牌
    anodized: new THREE.MeshStandardMaterial({
      color: 0xc2591c, metalness: 0.90, roughness: 0.26, envMapIntensity: 1.2,
    }),
    // 橡胶：软管、进气连接、护套
    rubber: new THREE.MeshStandardMaterial({
      color: 0x121316, metalness: 0.06, roughness: 0.90,
    }),
    // 铜：机油供油管、传感器
    copper: new THREE.MeshStandardMaterial({
      color: 0xa8683c, metalness: 0.95, roughness: 0.30, envMapIntensity: 1.2,
    }),
    // 冲孔热盾：双面、带孔
    shield: new THREE.MeshStandardMaterial({
      color: 0x5c6266, metalness: 0.88, roughness: 0.52,
      alphaMap: perfMap, transparent: true, alphaTest: 0.52,
      side: THREE.DoubleSide, envMapIntensity: 0.62,
    }),
    // 镀铬细节：铭牌、螺栓头高光
    chrome: new THREE.MeshStandardMaterial({
      color: 0xb9c2c9, metalness: 0.96, roughness: 0.18, envMapIntensity: 1.4,
    }),
    // 钢丝卡箍/搭铁线
    steel: new THREE.MeshStandardMaterial({
      color: 0x8d99a3, metalness: 0.90, roughness: 0.32,
    }),
    dark: new THREE.MeshStandardMaterial({
      color: 0x0f1114, metalness: 0.44, roughness: 0.72,
    }),
    yellow: new THREE.MeshStandardMaterial({
      color: 0xc79c22, metalness: 0.58, roughness: 0.40,
    }),
  };
  setEngineHeat(heat);
  return cache;
}

// —————————— 热态联动 ——————————
// level 0 = 冷机（只有淡淡的回火色），1 = 满负荷（涡轮与歧管明显发橙）。
// 只改材质实例，不碰 visible —— 与全项目的灯光纪律一致。
export function setEngineHeat(level) {
  heat = THREE.MathUtils.clamp(Number(level) || 0, 0, 1);
  if (!cache) return heat;
  cache.heat.emissiveIntensity = 0.58 + heat * 1.55;
  cache.heat.color.setScalar(0.82 + heat * 0.18);
  return heat;
}

export function engineHeat() {
  return heat;
}
