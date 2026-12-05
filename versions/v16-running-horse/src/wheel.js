// 锻造轮毂 —— 程序化高模 + 单件研究台（ISO-02）
//
// 设计取向：赛道暴力美学。刀锋双辐条（10 片）、深凹面、抛光外唇 + 内筒碳纤维、
// 赛车单中心锁、钛合金轮唇螺栓、碳陶通风盘 + 六活塞卡钳、半热熔胎带胎侧环形字。
//
// 两套用法：
//   1) createCarRim({ halfWidth, side }) —— 装到整车 wheel_* 组里，替代原厂轮辋
//      （只替换轮辋，保留原厂轮胎与卡钳/刹车盘，尺寸按实测 0.598 / 0.273 对齐）
//   2) createWheelStudy() —— 五层剖解台：轮辋 / 辐条 / 中心锁 / 制动 / 轮胎
//
// 坐标：轮轴沿 +X，外侧面朝 +X；五层爆炸沿轮轴方向分离，轮胎径向膨胀。

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { badgeTexture, numberSprite, ringTextTexture } from './study-kit.js';

const TAU = Math.PI * 2;
const V = (x, y, z) => new THREE.Vector3(x, y, z);

// 实测整车模型：胎外径 0.759、轮辋 0.598、轮辋最大宽 0.273（前）/ 0.300（后）
export const RIM_R = 0.299;
export const TIRE_R = 0.3795;

// —————————————————— 材质 ——————————————————
let cachedMats = null;
function materials() {
  if (cachedMats) return cachedMats;
  cachedMats = {
    // 锻造铝主体压到枪灰：亮面留给「铣削面」，否则整只轮子会糊成一团白
    forged: new THREE.MeshStandardMaterial({
      color: 0x4a535b, metalness: 0.86, roughness: 0.30,
      envMapIntensity: 0.8, side: THREE.DoubleSide,
    }),
    // 轮辋内壁：比辐条再暗一档，辐条之间才不会露出一圈亮筒
    barrel: new THREE.MeshStandardMaterial({
      color: 0x232a30, metalness: 0.7, roughness: 0.56, envMapIntensity: 0.45, side: THREE.DoubleSide,
    }),
    // 辐条根部的暗面：制造折面阴影
    forgedDark: new THREE.MeshStandardMaterial({
      color: 0x1e242a, metalness: 0.55, roughness: 0.76, envMapIntensity: 0.16, side: THREE.DoubleSide,
    }),
    // CNC 铣削亮面：辐条面、轮唇、轮心盘
    machined: new THREE.MeshStandardMaterial({
      color: 0x76808a, metalness: 0.88, roughness: 0.26, envMapIntensity: 0.95, side: THREE.DoubleSide,
    }),
    lip: new THREE.MeshStandardMaterial({ color: 0xb0bac2, metalness: 0.95, roughness: 0.18, envMapIntensity: 1.1 }),
    ti: new THREE.MeshStandardMaterial({ color: 0xa8926a, metalness: 0.95, roughness: 0.36, envMapIntensity: 0.7 }),
    red: new THREE.MeshPhysicalMaterial({
      color: 0xb50f1a, metalness: 0.55, roughness: 0.26,
      clearcoat: 0.85, clearcoatRoughness: 0.18, emissive: 0x1a0203, emissiveIntensity: 0.25,
    }),
    carbon: new THREE.MeshPhysicalMaterial({
      color: 0x15171b, metalness: 0.55, roughness: 0.34,
      clearcoat: 0.75, clearcoatRoughness: 0.28, map: carbonTexture(), side: THREE.DoubleSide,
    }),
    tire: new THREE.MeshStandardMaterial({ color: 0x0a0b0d, metalness: 0.02, roughness: 0.93 }),
    tireDark: new THREE.MeshStandardMaterial({ color: 0x050506, metalness: 0, roughness: 0.98 }),
    disc: new THREE.MeshStandardMaterial({ color: 0x4b5054, metalness: 0.72, roughness: 0.5, envMapIntensity: 0.55 }),
    caliper: new THREE.MeshPhysicalMaterial({
      color: 0xa90f19, metalness: 0.45, roughness: 0.30,
      clearcoat: 0.8, clearcoatRoughness: 0.22, emissive: 0x220305, emissiveIntensity: 0.35,
    }),
    steel: new THREE.MeshStandardMaterial({ color: 0x939da6, metalness: 0.96, roughness: 0.26 }),
    glow: new THREE.MeshBasicMaterial({ color: 0xff4a2a, transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false }),
  };
  return cachedMats;
}

// 碳纤维斜纹：2×2 编织，repeat 后作为内筒与饰件的贴图
function carbonTexture() {
  const S = 128;
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const g = c.getContext('2d');
  g.fillStyle = '#14161a';
  g.fillRect(0, 0, S, S);
  const n = 8;
  const cell = S / n;
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const over = (x + y) % 4 < 2;
      const grad = g.createLinearGradient(x * cell, y * cell, (x + 1) * cell, (y + 1) * cell);
      grad.addColorStop(0, over ? '#2b3037' : '#101216');
      grad.addColorStop(0.5, over ? '#3a4048' : '#181b20');
      grad.addColorStop(1, over ? '#1d2127' : '#0b0d10');
      g.fillStyle = grad;
      g.fillRect(x * cell, y * cell, cell, cell);
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(6, 2);
  tex.anisotropy = 4;
  return tex;
}

// —————————————————— 几何工具 ——————————————————

// 绕 X 轴的旋转体：points = [[r, x], ...]
function lathe(points, segments = 96) {
  const geo = new THREE.LatheGeometry(points.map(([r, x]) => new THREE.Vector2(r, x)), segments);
  geo.rotateZ(-Math.PI / 2);            // 轴 Y → X
  return geo;
}

// 硬边锥形梁：从 p0 到 p1（轮平面内的 [y,z]），两端给不同的轴向厚度/宽度。
// 用 6 个四边形拼出实体，法线逐面计算 → 有 CNC 铣削的硬棱感。
function beam(p0, p1, { a0, a1, t0, t1, w0, w1 }) {
  const [y0, z0] = p0;
  const [y1, z1] = p1;
  const dy = y1 - y0;
  const dz = z1 - z0;
  const len = Math.hypot(dy, dz) || 1e-5;
  const uy = dy / len;
  const uz = dz / len;
  const sy = -uz;                        // 轮平面内垂直于梁的方向
  const sz = uy;
  const corners = [];
  [[a0, t0, w0, y0, z0], [a1, t1, w1, y1, z1]].forEach(([a, t, w, y, z]) => {
    [-1, 1].forEach((s) => {
      [-1, 1].forEach((k) => {
        corners.push([a + (k * t) / 2, y + sy * s * (w / 2), z + sz * s * (w / 2)]);
      });
    });
  });
  // 索引顺序：e0 的 (s-,a-) (s-,a+) (s+,a-) (s+,a+)；e1 同理
  const quads = [
    [0, 1, 5, 4], [2, 6, 7, 3], [1, 3, 7, 5], [0, 4, 6, 2], [0, 2, 3, 1], [4, 5, 7, 6],
  ];
  const pos = [];
  quads.forEach(([a, b, c, d]) => {
    pos.push(...corners[a], ...corners[b], ...corners[c]);
    pos.push(...corners[a], ...corners[c], ...corners[d]);
  });
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.computeVertexNormals();
  return geo;
}

// 按材质合并几何：整车那一套每个轮子要控制在个位数 draw call
function mergeByMaterial(root) {
  root.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(root.matrixWorld).invert();
  const buckets = new Map();
  const drop = [];
  root.traverse((o) => {
    if (!o.isMesh || o.userData.noMerge) return;
    const m = new THREE.Matrix4().multiplyMatrices(inv, o.matrixWorld);
    const src = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone();
    const geo = src.clone();
    src.dispose();
    geo.applyMatrix4(m);
    const key = o.material.uuid;
    if (!buckets.has(key)) buckets.set(key, { material: o.material, list: [] });
    buckets.get(key).list.push(geo);
    drop.push(o);
  });
  drop.forEach((o) => o.parent?.remove(o));
  buckets.forEach(({ material, list }) => {
    // 合并要求属性一致：有贴图的桶保留 uv，其余只留 position/normal
    const hasUv = list.every((g) => g.attributes.uv);
    list.forEach((g) => {
      Object.keys(g.attributes).forEach((k) => {
        if (k === 'position' || k === 'normal') return;
        if (k === 'uv' && hasUv) return;
        g.deleteAttribute(k);
      });
    });
    const merged = mergeGeometries(list, false);
    list.forEach((g) => g.dispose());
    if (!merged) return;
    const mesh = new THREE.Mesh(merged, material);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    root.add(mesh);
  });
}

// —————————————————— 轮辋五层 ——————————————————

// 01 轮辋本体：外唇抛光、内筒碳纤维、唇面铣削凹点
function buildBarrel(mats, hw) {
  const g = new THREE.Group();
  g.name = '__rim_barrel';

  g.add(new THREE.Mesh(lathe([
    [0.286, -hw * 0.96],
    [0.299, -hw * 0.88],
    [0.294, -hw * 0.72],
    [0.277, -hw * 0.42],
    [0.264, -hw * 0.04],
    [0.269, hw * 0.34],
    [0.287, hw * 0.70],
    [0.298, hw * 0.85],
    [0.299, hw * 0.94],
    [0.289, hw * 0.97],   // 唇口卷边
    [0.278, hw * 0.90],   // 唇内壁，往回折出「薄唇」
  ]), mats.barrel));

  // 内筒碳纤维：辐条缝隙里能看到，是「深度」的来源
  const sleeve = new THREE.CylinderGeometry(0.256, 0.256, hw * 1.35, 64, 1, true);
  sleeve.rotateZ(-Math.PI / 2);
  const sleeveMesh = new THREE.Mesh(sleeve, mats.carbon);
  sleeveMesh.position.x = -hw * 0.16;
  g.add(sleeveMesh);

  // 外唇抛光面 + 唇口圆环
  const face = new THREE.RingGeometry(0.281, 0.299, 96);
  face.rotateY(Math.PI / 2);
  const faceMesh = new THREE.Mesh(face, mats.lip);
  faceMesh.position.x = hw * 0.945;
  g.add(faceMesh);

  const lip = new THREE.Mesh(new THREE.TorusGeometry(0.2935, 0.0065, 8, 96), mats.lip);
  lip.rotation.y = Math.PI / 2;
  lip.position.x = hw * 0.955;
  g.add(lip);

  // 唇口内侧的红色阳极细圈（1mm 级），是「赛车件」最省力的识别符号
  const stripe = new THREE.Mesh(new THREE.TorusGeometry(0.2835, 0.0028, 6, 96), mats.red);
  stripe.rotation.y = Math.PI / 2;
  stripe.position.x = hw * 0.955;
  g.add(stripe);

  // 唇面铣削凹点（CNC 细节）
  for (let i = 0; i < 30; i++) {
    const a = (i / 30) * TAU;
    const dot = new THREE.Mesh(new THREE.CylinderGeometry(0.0045, 0.0045, 0.006, 6), mats.forgedDark);
    dot.rotation.z = Math.PI / 2;
    dot.position.set(hw * 0.955, Math.cos(a) * 0.284, Math.sin(a) * 0.284);
    g.add(dot);
  }

  // 气门嘴
  const valve = new THREE.Mesh(new THREE.CylinderGeometry(0.007, 0.009, 0.030, 8), mats.ti);
  valve.rotation.z = Math.PI / 2;
  valve.position.set(hw * 0.93, Math.cos(1.1) * 0.262, Math.sin(1.1) * 0.262);
  g.add(valve);
  return g;
}

// 02 刀锋双辐：5 片宽刃 + 端部开叉，刃身沿轴向做「渐开曲面」
// 直梁在金属光下永远像一块平板；把每片刃拆成 4 段、轴向位置按幂函数外推，
// 才有锻造轮圈那种「根深、唇浅」的凹面与沿刃高光。
function buildSpokes(mats, hw) {
  const g = new THREE.Group();
  g.name = '__rim_spokes';

  const polar = (a, r) => [Math.cos(a) * r, Math.sin(a) * r];
  const A_ROOT = -0.014;
  const A_TIP = hw * 0.80;
  const SEG = 1;

  const curved = (angleAt, r0, r1, { t0, t1, w0, w1, face = true }) => {
    for (let k = 0; k < SEG; k++) {
      const u0 = k / SEG;
      const u1 = (k + 1) / SEG + (k === SEG - 1 ? 0 : 0.02);   // 段间重叠，避免接缝漏光
      const rr0 = r0 + (r1 - r0) * u0;
      const rr1 = r0 + (r1 - r0) * u1;
      const e0 = Math.pow(u0, 1.5);
      const e1 = Math.pow(u1, 1.5);
      const p0 = polar(angleAt(u0), rr0);
      const p1 = polar(angleAt(u1), rr1);
      const core = {
        a0: A_ROOT + (A_TIP - A_ROOT) * e0,
        a1: A_ROOT + (A_TIP - A_ROOT) * e1,
        t0: t0 + (t1 - t0) * u0,
        t1: t0 + (t1 - t0) * u1,
        w0: w0 + (w1 - w0) * u0,
        w1: w0 + (w1 - w0) * u1,
      };
      g.add(new THREE.Mesh(beam(p0, p1, core), mats.forgedDark));
      if (face) {
        g.add(new THREE.Mesh(beam(p0, p1, {
          a0: core.a0 + core.t0 / 2 + 0.0012,
          a1: core.a1 + core.t1 / 2 + 0.0012,
          t0: 0.009, t1: 0.008,
          w0: core.w0 * 0.46, w1: core.w1 * 0.44,
        }), mats.forged));
      }
    }
  };

  for (let i = 0; i < 5; i++) {
    const base = (i / 5) * TAU + Math.PI / 10;

    // 主刃：根部最宽（盖住轮心），向轮唇收成刀锋 —— 这是锻造轮圈的骨相
    curved((u) => base + (u - 0.5) * 0.020, 0.054, 0.296, {
      t0: 0.086, t1: 0.020, w0: 0.118, w1: 0.052,
    });

    // 中央铣削槽：从 1/3 半径开到接近轮唇，深浅对比拉出「锻造」的层次
    curved((u) => base + (u - 0.5) * 0.016, 0.150, 0.288, {
      t0: 0.010, t1: 0.008, w0: 0.030, w1: 0.016, face: false,
    });
    // 槽体用深色单独盖一层
    g.add(new THREE.Mesh(beam(
      [Math.cos(base - 0.010) * 0.150, Math.sin(base - 0.010) * 0.150],
      [Math.cos(base + 0.008) * 0.288, Math.sin(base + 0.008) * 0.288],
      {
        a0: A_ROOT + (A_TIP - A_ROOT) * Math.pow(0.30, 1.5) + 0.045,
        a1: A_TIP + 0.012,
        t0: 0.012, t1: 0.010, w0: 0.030, w1: 0.016,
      }
    ), mats.tireDark));

    // 轮唇螺栓：一对，夹住中央铣削槽
    [-1, 1].forEach((dir) => {
      const bolt = new THREE.Mesh(new THREE.CylinderGeometry(0.0095, 0.0095, 0.015, 6), mats.ti);
      bolt.rotation.z = Math.PI / 2;
      const a = base + dir * 0.045;
      bolt.position.set(A_TIP + 0.006, Math.cos(a) * 0.276, Math.sin(a) * 0.276);
      g.add(bolt);
    });
  }

  // 轮心盘
  const plate = new THREE.Mesh(lathe([
    [0.050, 0.050], [0.076, 0.046], [0.082, 0.016], [0.054, 0.002], [0.050, 0.002],
  ], 64), mats.machined);
  g.add(plate);

  const collar = new THREE.Mesh(lathe([
    [0.048, -0.062], [0.100, -0.054], [0.106, -0.016], [0.054, -0.008], [0.048, -0.008],
  ], 64), mats.forgedDark);
  g.add(collar);
  return g;
}

// 03 中心锁：赛车单螺母 + 盾徽 + 三根钛销
function buildHub(mats, hw) {
  const g = new THREE.Group();
  g.name = '__rim_hub';

  const body = new THREE.Mesh(new THREE.CylinderGeometry(0.080, 0.086, 0.070, 32), mats.machined);
  body.rotation.z = Math.PI / 2;
  body.position.x = hw * 0.30;
  g.add(body);

  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.078, 0.005, 8, 48), mats.red);
  ring.rotation.y = Math.PI / 2;
  ring.position.x = hw * 0.50;
  g.add(ring);

  // 六角中心螺母
  const nut = new THREE.Mesh(new THREE.CylinderGeometry(0.052, 0.057, 0.054, 6), mats.red);
  nut.rotation.z = Math.PI / 2;
  nut.position.x = hw * 0.80;
  g.add(nut);

  // 盾徽盘
  const capGeo = new THREE.CircleGeometry(0.038, 40);
  capGeo.rotateY(Math.PI / 2);
  const cap = new THREE.Mesh(capGeo, new THREE.MeshBasicMaterial({
    map: badgeTexture(), transparent: true, depthWrite: false, toneMapped: false,
  }));
  cap.position.x = hw * 1.02;
  cap.userData.noMerge = true;
  g.add(cap);

  // 三根钛销，锁止标记
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * TAU + 0.4;
    const pin = new THREE.Mesh(new THREE.CylinderGeometry(0.0065, 0.0065, 0.024, 8), mats.ti);
    pin.rotation.z = Math.PI / 2;
    pin.position.set(hw * 0.66, Math.cos(a) * 0.072, Math.sin(a) * 0.072);
    g.add(pin);
  }
  return g;
}

// 04 制动：碳陶通风盘 + 六活塞卡钳 + 油管
function buildBrake(mats) {
  const g = new THREE.Group();
  g.name = '__rim_brake';

  // 盘体（带内环台肩）
  const disc = new THREE.Mesh(lathe([
    [0.132, -0.017], [0.225, -0.017], [0.228, -0.010],
    [0.228, 0.010], [0.225, 0.017], [0.132, 0.017], [0.132, -0.017],
  ], 96), mats.disc);
  g.add(disc);

  // 钻孔：24 个暗孔 + 6 道散热槽，排成两圈
  for (let i = 0; i < 24; i++) {
    const a = (i / 24) * TAU;
    const r = i % 2 ? 0.196 : 0.166;
    const hole = new THREE.Mesh(new THREE.CylinderGeometry(0.0062, 0.0062, 0.040, 6), mats.tireDark);
    hole.rotation.z = Math.PI / 2;
    hole.position.set(0, Math.cos(a) * r, Math.sin(a) * r);
    g.add(hole);
  }
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * TAU + 0.26;
    const slot = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.055, 0.004), mats.tireDark);
    slot.position.set(0, Math.cos(a) * 0.185, Math.sin(a) * 0.185);
    slot.rotation.x = -a;
    g.add(slot);
  }

  // 铝合金盘毂
  const hat = new THREE.Mesh(new THREE.CylinderGeometry(0.136, 0.136, 0.060, 40), mats.steel);
  hat.rotation.z = Math.PI / 2;
  hat.position.x = -0.044;
  g.add(hat);

  // 六活塞卡钳：跨在盘缘的弧形块 + 桥码
  const body = new THREE.Mesh(new THREE.TorusGeometry(0.232, 0.044, 12, 22, 0.92), mats.caliper);
  body.rotation.y = Math.PI / 2;
  body.rotation.x = 0.62;
  body.position.x = 0.012;
  g.add(body);

  const bridge = new THREE.Mesh(new THREE.BoxGeometry(0.086, 0.060, 0.140), mats.caliper);
  bridge.position.set(0.014, Math.cos(1.28) * 0.232, Math.sin(1.28) * 0.232);
  bridge.rotation.x = -1.28;
  g.add(bridge);

  // 六颗活塞盖（视觉上的「六活塞」）
  for (let i = 0; i < 6; i++) {
    const a = 1.28 - 0.36 + (i / 5) * 0.72;
    const piston = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.014, 12), mats.steel);
    piston.rotation.z = Math.PI / 2;
    piston.position.set(0.058, Math.cos(a) * 0.232, Math.sin(a) * 0.232);
    g.add(piston);
  }

  // 刹车油管
  const line = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([
    V(0.02, Math.cos(1.70) * 0.235, Math.sin(1.70) * 0.235),
    V(-0.06, 0.10, 0.26),
    V(-0.12, 0.20, 0.24),
    V(-0.16, 0.28, 0.16),
  ]), 16, 0.005, 6, false), mats.tireDark);
  g.add(line);

  // 卡钳上的 F8 字样
  const deco = new THREE.Mesh(new THREE.PlaneGeometry(0.10, 0.030), new THREE.MeshBasicMaterial({
    map: caliperText(), transparent: true, depthWrite: false, toneMapped: false,
  }));
  deco.position.set(0.078, Math.cos(1.28) * 0.238, Math.sin(1.28) * 0.238);
  deco.rotation.y = Math.PI / 2;
  deco.rotation.z = -1.28 + Math.PI / 2;
  deco.userData.noMerge = true;
  g.add(deco);
  return g;
}

function caliperText() {
  const c = document.createElement('canvas');
  c.width = 512; c.height = 128;
  const g = c.getContext('2d');
  g.clearRect(0, 0, 512, 128);
  g.fillStyle = '#f2f4f5';
  g.font = '700 78px "Barlow Condensed", sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText('F8  TRIBUTO', 256, 68);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// 05 轮胎：闭合截面旋转体 + 花纹沟 + 胎侧环形字
function buildTire(mats, hw) {
  const g = new THREE.Group();
  g.name = '__rim_tire';
  const outer = TIRE_R;
  const inner = RIM_R - 0.002;

  const tire = new THREE.Mesh(lathe([
    [inner, -hw * 0.98],
    [inner + 0.030, -hw * 1.02],
    [inner + 0.055, -hw * 0.95],
    [outer - 0.014, -hw * 0.80],
    [outer, -hw * 0.52],
    [outer, hw * 0.52],
    [outer - 0.014, hw * 0.80],
    [inner + 0.055, hw * 0.95],
    [inner + 0.030, hw * 1.02],
    [inner, hw * 0.98],
    [inner, -hw * 0.98],
  ], 96), mats.tire);
  g.add(tire);

  // 三条纵向花纹沟（半热熔胎特征）
  [-0.055, 0, 0.055].forEach((x) => {
    const groove = new THREE.Mesh(new THREE.TorusGeometry(outer - 0.0015, 0.0032, 6, 96), mats.tireDark);
    groove.rotation.y = Math.PI / 2;
    groove.position.x = x * (hw / 0.136);
    g.add(groove);
  });

  // 胎侧环形字：贴在朝外那一面
  const decalGeo = new THREE.RingGeometry(0.302, 0.372, 96, 1);
  decalGeo.rotateY(Math.PI / 2);
  const decal = new THREE.Mesh(decalGeo, new THREE.MeshBasicMaterial({
    map: ringTextTexture({}), transparent: true, depthWrite: false, toneMapped: false, opacity: 0.9,
  }));
  decal.position.x = hw * 0.99;
  decal.userData.noMerge = true;
  g.add(decal);
  return g;
}

// —————————————————— 整车用轮辋 ——————————————————
// 只替换原厂轮辋（wheel_* / rim_* / centre_* / nuts_*），保留原厂轮胎与卡钳。
// 按材质合并后每只轮子约 5 个 draw call，四只共 +20，同时隐藏掉原来的 4 个网格。
export function createCarRim({ halfWidth = 0.1365 } = {}) {
  const mats = materials();
  const root = new THREE.Group();
  root.name = '__hero_rim';
  root.add(buildBarrel(mats, halfWidth));
  root.add(buildSpokes(mats, halfWidth));
  root.add(buildHub(mats, halfWidth));
  mergeByMaterial(root);
  root.traverse((o) => {
    if (!o.isMesh) return;
    o.userData.part = 'wheels';
    o.castShadow = true;
    o.receiveShadow = true;
    o.geometry.computeBoundingSphere();
  });
  return root;
}

// 装到整车：隐藏原厂轮辋（wheel_* / rim_* / centre_* / nuts_*），保留轮胎与卡钳/刹车盘。
// 注意 vehicle 有 1.0588 的整体缩放，所以轮辋要反向缩放回世界尺寸，否则会顶穿轮胎。
export function installHeroWheels(vehicle, selectable) {
  const list = [
    { name: 'wheel_fl', id: 'wheel.FL', side: -1, halfWidth: 0.1365 },
    { name: 'wheel_fr', id: 'wheel.FR', side: 1, halfWidth: 0.1365 },
    { name: 'wheel_rl', id: 'wheel.RL', side: -1, halfWidth: 0.150 },
    { name: 'wheel_rr', id: 'wheel.RR', side: 1, halfWidth: 0.150 },
  ];
  const hidden = new Set();
  const built = [];

  list.forEach(({ name, id, side, halfWidth }) => {
    const group = vehicle.getObjectByName(name);
    if (!group) return;
    group.children.forEach((child) => {
      if (!child.isMesh) return;
      if (/^tire/.test(child.name)) return;                       // 原厂轮胎保留
      if (/^(wheel|rim|centre|nuts)/.test(child.name)) {
        child.visible = false;
        hidden.add(child);
      }
    });

    const rim = createCarRim({ halfWidth });
    const ws = new THREE.Vector3();
    group.getWorldScale(ws);
    if (ws.x > 0) rim.scale.setScalar(1 / ws.x);
    // 左轮外侧面朝 -X：绕 Y 转 180° 而不是负缩放，避免法线翻面
    if (side < 0) rim.rotation.y = Math.PI;
    rim.name = `__hero_rim_${id.slice(6).toLowerCase()}`;
    rim.traverse((o) => {
      if (!o.isMesh) return;
      o.userData.part = 'wheels';
      o.userData.partId = id;
      selectable.push(o);
    });
    group.add(rim);
    built.push(rim);
  });

  // 隐藏的旧轮辋必须退出 selectable：否则四态会继续给不可见网格换材质、蓝图还会给它们画线框
  for (let i = selectable.length - 1; i >= 0; i--) {
    if (hidden.has(selectable[i])) selectable.splice(i, 1);
  }
  return built;
}

// —————————————————— 制图台 ——————————————————
function wheelDeckTexture() {
  const S = 1024;
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const g = c.getContext('2d');
  const cx = S / 2;
  const cy = S / 2;
  const R = S / 2;

  const grad = g.createRadialGradient(cx, cy, R * 0.04, cx, cy, R);
  grad.addColorStop(0, '#0e1f2c');
  grad.addColorStop(0.55, '#091420');
  grad.addColorStop(1, '#040b12');
  g.fillStyle = grad;
  g.fillRect(0, 0, S, S);

  // 同心圆：胎面 / 轮辋 / 轮心三档
  [0.18, 0.34, 0.52, 0.68, 0.80, 0.93].forEach((r, i) => {
    g.beginPath();
    g.arc(cx, cy, R * r, 0, TAU);
    g.strokeStyle = i === 3 ? 'rgba(90,176,214,.40)' : 'rgba(76,156,196,.18)';
    g.lineWidth = i === 3 ? 2 : 1;
    g.stroke();
  });

  // 五等分刻度：和 5 组双辐对齐
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * TAU - Math.PI / 2;
    g.beginPath();
    g.moveTo(cx + Math.cos(a) * R * 0.18, cy + Math.sin(a) * R * 0.18);
    g.lineTo(cx + Math.cos(a) * R * 0.93, cy + Math.sin(a) * R * 0.93);
    g.strokeStyle = i % 2 ? 'rgba(70,146,182,.18)' : 'rgba(90,180,214,.30)';
    g.lineWidth = i % 2 ? 1 : 1.6;
    g.stroke();
  }

  // 外圈细刻度
  for (let i = 0; i < 180; i++) {
    const a = (i / 180) * TAU;
    const long = i % 30 === 0;
    g.beginPath();
    g.moveTo(cx + Math.cos(a) * R * 0.90, cy + Math.sin(a) * R * 0.90);
    g.lineTo(cx + Math.cos(a) * R * (long ? 0.955 : 0.932), cy + Math.sin(a) * R * (long ? 0.955 : 0.932));
    g.strokeStyle = long ? 'rgba(110,205,240,.60)' : 'rgba(88,170,205,.24)';
    g.lineWidth = long ? 2 : 1;
    g.stroke();
  }

  // 热区弧：制动热衰减测试的示意
  const heat = g.createRadialGradient(cx, cy, R * 0.60, cx, cy, R * 0.86);
  heat.addColorStop(0, 'rgba(214,60,48,0)');
  heat.addColorStop(1, 'rgba(214,60,48,.30)');
  g.beginPath();
  g.arc(cx, cy, R * 0.86, -Math.PI * 0.62, -Math.PI * 0.20);
  g.lineTo(cx, cy);
  g.closePath();
  g.fillStyle = heat;
  g.fill();

  // 中心十字
  g.strokeStyle = 'rgba(214,60,48,.7)';
  g.lineWidth = 2;
  g.beginPath();
  g.moveTo(cx - R * 0.10, cy);
  g.lineTo(cx + R * 0.10, cy);
  g.moveTo(cx, cy - R * 0.10);
  g.lineTo(cx, cy + R * 0.10);
  g.stroke();

  g.fillStyle = 'rgba(126,206,238,.5)';
  g.font = '500 20px "Barlow Condensed", sans-serif';
  g.textAlign = 'center';
  g.fillText('DYNO 02 / WHEEL', cx, cy + R * 0.72);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

function buildDeck() {
  const deck = new THREE.Group();
  deck.name = '__wheel_deck';
  const top = new THREE.MeshStandardMaterial({
    map: wheelDeckTexture(), color: 0xffffff, metalness: 0.44, roughness: 0.54,
    emissive: 0x0a2334, emissiveIntensity: 0.5,
  });
  const edge = new THREE.MeshStandardMaterial({ color: 0x0a1a26, metalness: 0.9, roughness: 0.35 });
  const disc = new THREE.Mesh(new THREE.CylinderGeometry(1.86, 1.90, 0.045, 96), [edge, top, edge]);
  deck.add(disc);

  const rim = new THREE.Mesh(new THREE.TorusGeometry(1.87, 0.012, 6, 96), new THREE.MeshBasicMaterial({
    color: 0x5ec8f0, transparent: true, opacity: 0.45, blending: THREE.AdditiveBlending, depthWrite: false,
  }));
  rim.rotation.x = -Math.PI / 2;
  rim.position.y = 0.024;
  deck.add(rim);

  const glow = new THREE.Mesh(new THREE.RingGeometry(0.52, 0.55, 96), new THREE.MeshBasicMaterial({
    color: 0xd8393f, transparent: true, opacity: 0.38, side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending, depthWrite: false,
  }));
  glow.rotation.x = -Math.PI / 2;
  glow.position.y = 0.026;
  deck.add(glow);

  // 悬浮力场：轮子离台约 8cm，需要一道光柱说明它「悬」着
  const lift = new THREE.Mesh(new THREE.CylinderGeometry(0.30, 0.46, 0.12, 40, 1, true), new THREE.MeshBasicMaterial({
    color: 0x4fb6de, transparent: true, opacity: 0.10, side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending, depthWrite: false,
  }));
  lift.position.y = 0.06;
  deck.add(lift);
  return deck;
}

// —————————————————— 研究台（五层） ——————————————————
const WHEEL_LAYERS = [
  { id: 'barrel', index: '01', name: '轮辋本体', en: 'RIM BARREL', dir: V(0, 0, 0), dist: 0, note: '锻造 6061-T6 单块轮辋 · 抛光外唇 + 碳纤维内筒' },
  { id: 'spokes', index: '02', name: '双辐条组', en: 'TWIN SPOKES', dir: V(1, 0.12, 0), dist: 0.30, note: '10 片刀锋双辐，深凹面 + CNC 铣削槽 + 钛合金轮唇螺栓' },
  { id: 'hub', index: '03', name: '中心锁', en: 'CENTER LOCK', dir: V(1, 0.12, 0), dist: 0.56, note: '赛车单中心锁，600 N·m 锁紧，盾徽压印' },
  { id: 'brake', index: '04', name: '制动总成', en: 'BRAKE / CCM', dir: V(-0.28, -1, 0), dist: 0.34, note: '碳陶通风盘 398 mm · 六活塞卡钳 · 钻孔 + 散热槽' },
  { id: 'tire', index: '05', name: '轮胎', en: 'TIRE / SIDEWALL', dir: V(-1, 0, 0), dist: 0.44, grow: 1.04, note: '半热熔胎，胎侧环形标识与三条纵向花纹沟' },
];

export function createWheelStudy() {
  const mats = materials();
  const hw = 0.138;

  const root = new THREE.Group();
  root.name = '__wheel_study';
  root.visible = false;

  const body = new THREE.Group();
  body.name = '__wheel_study_body';
  root.add(body);

  const layers = {};
  WHEEL_LAYERS.forEach((def) => {
    const g = new THREE.Group();
    g.name = `__iso_${def.id}`;
    g.userData.layer = def.id;
    layers[def.id] = g;
    body.add(g);
  });

  layers.barrel.add(buildBarrel(mats, hw));
  layers.spokes.add(buildSpokes(mats, hw));
  layers.hub.add(buildHub(mats, hw));
  layers.brake.add(buildBrake(mats));
  layers.tire.add(buildTire(mats, hw));

  // 每个总成合并一次：层内按材质收成几个网格，剖解台也不至于几百 draw call
  Object.values(layers).forEach((layer) => mergeByMaterial(layer));

  const deck = buildDeck();
  deck.visible = false;

  const badgePos = {
    barrel: [-0.02, 0.42, 0.10],
    spokes: [-0.30, 0.34, 0.26],
    hub: [0.40, -0.14, 0.16],
    brake: [-0.30, -0.30, 0.20],
    tire: [0.04, -0.46, 0.14],
  };
  const badges = {};
  WHEEL_LAYERS.forEach((def) => {
    const sprite = numberSprite(def.index);
    sprite.scale.setScalar(0.058);
    sprite.position.set(...badgePos[def.id]);
    sprite.visible = false;
    body.add(sprite);
    badges[def.id] = sprite;
  });

  const ghost = new THREE.MeshStandardMaterial({
    color: 0x1d3d50, metalness: 0.2, roughness: 0.8,
    transparent: true, opacity: 0.20, depthWrite: false,
  });

  const state = {
    mode: 'closed',
    focus: null,
    progress: Object.fromEntries(WHEEL_LAYERS.map((d) => [d.id, 0])),
    target: Object.fromEntries(WHEEL_LAYERS.map((d) => [d.id, 0])),
  };

  let home = null;
  let ghosted = new Set();

  function applyGhost(on, onlyKeep = null) {
    if (on) {
      WHEEL_LAYERS.forEach((def) => {
        if (def.id === onlyKeep) return;
        layers[def.id].traverse((o) => {
          if (!o.isMesh || o.userData.solid) return;
          o.userData.solid = o.material;
          o.material = ghost;
          ghosted.add(o);
        });
      });
    } else {
      ghosted.forEach((o) => {
        if (o.userData.solid) { o.material = o.userData.solid; delete o.userData.solid; }
      });
      ghosted = new Set();
    }
  }

  function refreshTargets() {
    WHEEL_LAYERS.forEach((def) => {
      if (state.mode === 'closed') state.target[def.id] = 0;
      else if (state.mode === 'all') state.target[def.id] = 1;
      else state.target[def.id] = def.id === state.focus ? 1 : 0.12;
    });
  }

  const api = {
    root, deck, layers, defs: WHEEL_LAYERS, subject: 'wheel',
    get mode() { return state.mode; },
    get focus() { return state.focus; },
    get mounted() { return Boolean(home); },
    get progress() { return { ...state.progress }; },

    mount() {
      root.visible = true;
      deck.visible = true;
      WHEEL_LAYERS.forEach((def) => { badges[def.id].visible = true; });
      if (!home) home = { parent: root.parent, matrix: root.matrix.clone() };
      state.mode = 'closed';
      state.focus = null;
      applyGhost(false);
      refreshTargets();
      WHEEL_LAYERS.forEach((def) => {
        state.progress[def.id] = 0;
        layers[def.id].position.set(0, 0, 0);
        layers[def.id].scale.setScalar(1);
      });
      return true;
    },
    unmount() {
      WHEEL_LAYERS.forEach((def) => {
        state.progress[def.id] = 0;
        state.target[def.id] = 0;
        layers[def.id].position.set(0, 0, 0);
        layers[def.id].scale.setScalar(1);
      });
      applyGhost(false);
      state.mode = 'closed';
      state.focus = null;
      root.visible = false;
      deck.visible = false;
      WHEEL_LAYERS.forEach((def) => { badges[def.id].visible = false; });
      if (home) {
        root.removeFromParent();
        root.matrix.copy(home.matrix);
        root.matrix.decompose(root.position, root.quaternion, root.scale);
        home.parent?.add(root);
        root.visible = false;
        home = null;
      }
      return true;
    },
    setClosed() {
      state.mode = 'closed';
      state.focus = null;
      applyGhost(false);
      refreshTargets();
      return state.mode;
    },
    setAll() {
      state.mode = 'all';
      state.focus = null;
      applyGhost(false);
      refreshTargets();
      return state.mode;
    },
    setLayer(id) {
      if (!id || id === state.focus) {
        state.mode = 'closed';
        state.focus = null;
        applyGhost(false);
      } else {
        state.mode = 'layer';
        state.focus = id;
        applyGhost(false);
        applyGhost(true, id);
      }
      refreshTargets();
      return state.focus;
    },
    update(dt) {
      const k = 1 - Math.exp(-dt * 7);
      WHEEL_LAYERS.forEach((def) => {
        const goal = state.target[def.id];
        state.progress[def.id] += (goal - state.progress[def.id]) * k;
        const p = state.progress[def.id];
        const layer = layers[def.id];
        layer.position.set(def.dir.x * p * def.dist, def.dir.y * p * def.dist, def.dir.z * p * def.dist);
        if (def.grow) {
          const s = 1 + (def.grow - 1) * p;
          layer.scale.setScalar(s);
        }
        const badge = badges[def.id];
        if (badge) {
          badge.position.set(
            badgePos[def.id][0] + def.dir.x * p * def.dist,
            badgePos[def.id][1] + def.dir.y * p * def.dist,
            badgePos[def.id][2] + def.dir.z * p * def.dist
          );
          const dim = state.mode === 'layer' && def.id !== state.focus ? 0.26 : 0.92;
          badge.material.opacity += (dim - badge.material.opacity) * k;
        }
      });
    },
    dispose() {
      root.traverse((o) => { if (o.isMesh) o.geometry?.dispose?.(); });
      ghost.dispose();
    },
  };
  return api;
}

// —————————————————— 面板数据 ——————————————————
export const WHEEL_PANEL = {
  kicker: 'ISO-02 / COMPONENT STUDY',
  title: '锻造轮毂',
  accent: '剖解台',
  sub: 'FERRARI 458 ITALIA · 20" FORGED MONOBLOCK · CENTER LOCK',
  layers: WHEEL_LAYERS,
  specs: [
    ['Forging', '6061-T6', '单块'],
    ['Front', '20 × 9.0 J', ''],
    ['Rear', '20 × 11.0 J', ''],
    ['Weight', '9.8 kg', '单只'],
    ['Center lock', '600 N·m', '单螺母'],
    ['Disc', '398 mm', 'CCM'],
    ['Caliper', '6-piston', '钛活塞'],
  ],
  foot: { label: 'TIGHTENING', value: '600', unit: 'Nm' },
  bars: [
    { label: 'FRONT RIM', value: '20×9.0', unit: 'J' },
    { label: 'REAR RIM', value: '20×11.0', unit: 'J' },
    { label: 'WEIGHT', value: '9.8', unit: 'kg' },
    { label: 'SPOKES', value: '10', unit: 'BLADES' },
    { label: 'BRAKE DISC', value: '398', unit: 'mm' },
    { label: 'CENTER LOCK', value: '600', unit: 'Nm' },
  ],
  tip: '拖动旋转 · 滚轮缩放 · 1–5 切换总成',
  closed: { name: '轮组合拢', note: '点击左侧总成或按 1–5，逐层抽出后对照台面刻度' },
  all: { name: '五层全展开', note: '轮辋 / 辐条 / 中心锁沿轮轴外移，制动内退，轮胎径向膨胀' },
};
