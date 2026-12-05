import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { TUNING, MAX_CUT_COLS, resolveCutCols } from './tuning.js';
import { PROXY_SPECS, PART_REGISTRY, resolvePartId, partCategory } from './parts.js';
import { installHeroWheels } from './wheel.js';
import { createEngineMaterials } from './engine-materials.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// 工程透视的四条系统线，颜色同时用于模型与图例
export const SYSTEMS = {
  structure: { name: '车身结构', color: 0x93b6d4, opacity: 0.062 },
  chassis: { name: '行驶制动', color: 0xf0a72c, opacity: 0.52 },
  cockpit: { name: '座舱内饰', color: 0xa87bf0, opacity: 0.22 },
  electrical: { name: '电气照明', color: 0xe8484f, opacity: 0.62 },
};

export const PARTS = {
  body: {
    name: '车身外壳', en: 'BODYWORK / CLEARCOAT', system: 'structure',
    description: '多层清漆车漆 · 空气动力曲面',
    specs: [['材质', '铝合金 + 清漆'], ['风阻系数', 'Cd 0.33'], ['整备质量', '1380 kg']],
  },
  glass: {
    name: '全景玻璃', en: 'GLAZING / OPTICAL', system: 'structure',
    description: '低反射光学玻璃 · 独立侧窗',
    specs: [['材质', '夹层安全玻璃'], ['前挡厚度', '4.5 mm'], ['可见光透过', '70 %']],
  },
  lights: {
    name: '照明系统', en: 'ADAPTIVE LIGHTING', system: 'electrical',
    description: 'LED 前照灯 · 尾灯与转向灯组',
    specs: [['光源', '全 LED'], ['色温', '5500 K'], ['单侧功率', '35 W']],
  },
  trim: {
    name: '空气动力组件', en: 'AERODYNAMICS', system: 'structure',
    description: '前唇、格栅与车身空气动力细节',
    specs: [['结构', 'S-Duct 前通道'], ['下压力', '+ 210 kg @ 200'], ['材质', '热塑复合']],
  },
  wheels: {
    name: '车轮与轮毂', en: 'WHEEL ASSEMBLY', system: 'chassis',
    description: '轻质合金轮毂 · 低扁平比轮胎',
    specs: [['轮毂', '锻造铝 20 寸'], ['前胎', '235 / 35 ZR20'], ['后胎', '295 / 35 ZR20']],
  },
  brakes: {
    name: '高性能制动', en: 'BRAKING SYSTEM', system: 'chassis',
    description: '通风制动盘 · 高性能卡钳',
    specs: [['制动盘', '碳陶 398 / 360 mm'], ['卡钳', '6 活塞'], ['100-0 km/h', '32.2 m']],
  },
  carbon: {
    name: '碳纤维组件', en: 'CARBON COMPOSITE', system: 'cockpit',
    description: '碳纤维饰板 · 轻量化结构',
    specs: [['工艺', '干式碳纤维'], ['密度', '1.6 g/cm³'], ['减重', '- 42 %']],
  },
  interior: {
    name: '皮革与座椅', en: 'COCKPIT / LEATHER', system: 'cockpit',
    description: '运动座舱 · 皮革与精密缝线',
    specs: [['包覆', '小牛皮 + Alcantara'], ['座椅', '碳纤维桶椅'], ['缝线', '手工对比色']],
  },
  steering: {
    name: '多功能方向盘', en: 'DRIVER INTERFACE', system: 'cockpit',
    description: '集成式驾驶控制 · 碳纤维骨架',
    specs: [['骨架', '碳纤维'], ['换挡', '60 ms'], ['集成', 'Manettino 旋钮']],
  },
};

function isDoorTriangle(x, y, z, type, nx = 1) {
  const ax = Math.abs(x);
  if (type === 'glass') {
    // 前挡玻璃横跨整个车宽，边缘落在 x>0.6 的区域，只按包围范围切会把它
    // 一起分给车门（开门时那块「跟着出来的挡风玻璃」）。
    // 侧窗法线几乎正对 ±X，前挡法线朝前上 —— 用 nx 把两者分开。
    return ax > 0.62 && y > 0.7 && y < 1.2 && z > -0.58 && z < 0.6 && nx > 0.7;
  }
  return ax > 0.63 && y > 0.37 && y < 1.02 && z > -0.70 && z < 0.56;
}

function partitionGeometry(mesh, root, type) {
  root.updateMatrixWorld(true);
  const relative = new THREE.Matrix4().copy(root.matrixWorld).invert().multiply(mesh.matrixWorld);
  const geometry = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry.clone();
  geometry.applyMatrix4(relative);
  const positions = geometry.attributes.position;
  const normals = geometry.attributes.normal;
  const names = Object.keys(geometry.attributes);
  const attrs = names.map((name) => geometry.attributes[name]);
  const strides = attrs.map((attribute) => attribute.itemSize);
  const buckets = { base: {}, left: {}, right: {} };
  names.forEach((name) => Object.keys(buckets).forEach((key) => { buckets[key][name] = []; }));
  const counts = { base: 0, left: 0, right: 0 };

  const readVert = (i) => {
    const vals = [];
    for (let ai = 0; ai < attrs.length; ai++) {
      const out = [];
      for (let c = 0; c < strides[ai]; c++) out.push(attrs[ai].array[i * strides[ai] + c]);
      vals.push(out);
    }
    return { x: positions.getX(i), y: positions.getY(i), z: positions.getZ(i), vals };
  };
  const pushVert = (key, v) => {
    v.vals.forEach((arr, ai) => {
      const bucket = buckets[key][names[ai]];
      for (let c = 0; c < arr.length; c++) bucket.push(arr[c]);
    });
  };
  const lerpVert = (a, b, t) => ({
    vals: a.vals.map((arr, ai) => arr.map((value, ci) => value + (b.vals[ai][ci] - value) * t)),
  });
  const fan = (poly, key) => {
    for (let k = 1; k + 1 < poly.length; k++) {
      pushVert(key, poly[0]); pushVert(key, poly[k]); pushVert(key, poly[k + 1]);
    }
  };

  // 车门开口：外表面 + 上下前后四个平面。
  // 这里必须「场函数 + 精确裁剪」，不能用三角面质心归类：质心归类只能沿三角形
  // 边界切，曲面和斜面上会留一圈锯齿——开门时那圈齿就是「固定件边缘跟着门走」
  // 的观感来源（A 柱下沿、后侧围前缘被啃掉一条）。
  const DOOR = { x: 0.63, yMin: 0.37, yMax: 0.97, zMin: -0.72, zMax: 0.60 };
  // 前切口要随高度后倾：A 柱是斜的，竖直切会把 A 柱下沿一起分给门，
  // 开门时那片就跟着门扫出去（截图里风挡右下角竖起的红片）。
  const zFrontAt = (y) => DOOR.zMin + Math.max(0, y - 0.55) * 0.95;
  const fieldFor = (side) => {
    const s = side === 'left' ? -1 : 1;
    return (v) => Math.min(
      s * v.x - DOOR.x,
      v.y - DOOR.yMin,
      DOOR.yMax - v.y,
      v.z - zFrontAt(v.y),
      DOOR.zMax - v.z,
    );
  };

  for (let i = 0; i < positions.count; i += 3) {
    const v0 = readVert(i), v1 = readVert(i + 1), v2 = readVert(i + 2);
    const cx = (v0.x + v1.x + v2.x) / 3;
    const cy = (v0.y + v1.y + v2.y) / 3;
    const cz = (v0.z + v1.z + v2.z) / 3;
    const nx = normals
      ? Math.abs((normals.getX(i) + normals.getX(i + 1) + normals.getX(i + 2)) / 3)
      : 1;

    if (type === 'body') {
      const side = cx < 0 ? 'left' : 'right';
      const f = fieldFor(side);
      const tri = [v0, v1, v2];
      const fs = tri.map(f);
      if (fs[0] < 0 && fs[1] < 0 && fs[2] < 0) {
        counts.base++;
        tri.forEach((v) => pushVert('base', v));
        continue;
      }
      if (fs[0] >= 0 && fs[1] >= 0 && fs[2] >= 0) {
        counts[side]++;
        tri.forEach((v) => pushVert(side, v));
        continue;
      }
      const inside = [], outside = [];
      for (let e = 0; e < 3; e++) {
        const a = tri[e], b = tri[(e + 1) % 3];
        const fa = fs[e], fb = fs[(e + 1) % 3];
        if (fa >= 0) inside.push(a); else outside.push(a);
        if ((fa >= 0) !== (fb >= 0)) {
          const cut = lerpVert(a, b, fa / (fa - fb));
          inside.push(cut); outside.push(cut);
        }
      }
      counts[side]++; counts.base++;
      fan(inside, side);
      fan(outside, 'base');
      continue;
    }

    // 玻璃仍按法线 + 包围盒归类（另一套材质，切口短，暂不做裁剪）
    const bucket = isDoorTriangle(cx, cy, cz, type, nx) ? (cx < 0 ? 'left' : 'right') : 'base';
    counts[bucket]++;
    pushVert(bucket, v0); pushVert(bucket, v1); pushVert(bucket, v2);
  }
  const result = { counts };
  Object.keys(buckets).forEach((key) => {
    if (!buckets[key].position?.length) return;
    const g = new THREE.BufferGeometry();
    names.forEach((name) => g.setAttribute(name, new THREE.Float32BufferAttribute(buckets[key][name], geometry.attributes[name].itemSize)));
    g.computeBoundingSphere();
    result[key] = g;
  });
  return result;
}

// 从 body_shell 里裁出后甲板（引擎盖）。模型没有独立的 hood 网格 ——
// 458 是中置引擎，盖子就是车尾那块漆面，只能按位置把三角面分出来。
//
// 关键：不能用「三角面质心归类」——那样切口只能沿三角形边缘走，在曲面上
// 会留下一圈明显的锯齿（实测俯视像火焰边）。这里对跨界三角形做精确裁剪：
// 定义一个 x/z 平面的窗口场 f(p)，在 f=0 处求边交点并插值所有顶点属性，
// 切口就落在一条平滑柱面与车身曲面的交线上。高度只做粗筛，不参与裁剪，
// 否则窗口场会在竖直方向断裂、把后保险杠也切走。
function extractEngineCover(root) {
  const mesh = root.getObjectByName('body_shell');
  if (!mesh) return null;
  root.updateMatrixWorld(true);
  const relative = new THREE.Matrix4().copy(root.matrixWorld).invert().multiply(mesh.matrixWorld);
  const geometry = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry.clone();
  geometry.applyMatrix4(relative);
  const positions = geometry.attributes.position;
  const normals = geometry.attributes.normal;
  const names = Object.keys(geometry.attributes);
  const attrs = names.map((name) => geometry.attributes[name]);
  const strides = attrs.map((attribute) => attribute.itemSize);

  geometry.computeBoundingBox();
  const bb = geometry.boundingBox;
  const sx = bb.max.x - bb.min.x;
  const sy = bb.max.y - bb.min.y;
  const sz = bb.max.z - bb.min.z;
  // 后甲板窗口：纵向 66.5%~94.5%，横向中间 ±27.5%，高度 72.5% 以上
  const HW = 0.275, Z0 = 0.665, Z1 = 0.945, YMIN = 0.725;
  const field = (x, y, z) => {
    const nx = (x - bb.min.x) / sx;
    const nz = (z - bb.min.z) / sz;
    return Math.min(HW - Math.abs(nx - 0.5), nz - Z0, Z1 - nz);
  };
  const highEnough = (y) => (y - bb.min.y) / sy > YMIN;

  const buckets = { base: {}, cover: {} };
  names.forEach((name) => Object.keys(buckets).forEach((key) => { buckets[key][name] = []; }));

  const readVert = (i) => {
    const x = positions.getX(i), y = positions.getY(i), z = positions.getZ(i);
    return {
      f: field(x, y, z), y,
      vals: attrs.map((attribute, ai) => {
        const out = [];
        for (let c = 0; c < strides[ai]; c++) out.push(attribute.array[i * strides[ai] + c]);
        return out;
      }),
    };
  };
  const pushVert = (key, v) => {
    v.vals.forEach((arr, ai) => {
      const bucket = buckets[key][names[ai]];
      for (let c = 0; c < arr.length; c++) bucket.push(arr[c]);
    });
  };
  const lerpVert = (a, b, t) => ({
    vals: a.vals.map((arr, ai) => arr.map((value, ci) => value + (b.vals[ai][ci] - value) * t)),
  });
  const fan = (poly, key) => {
    for (let k = 1; k + 1 < poly.length; k++) {
      pushVert(key, poly[0]); pushVert(key, poly[k]); pushVert(key, poly[k + 1]);
    }
  };

  for (let i = 0; i < positions.count; i += 3) {
    const tri = [readVert(i), readVert(i + 1), readVert(i + 2)];
    // 甲板以下的三角面整片留在车身，避免把后杠/扩散器误切出洞
    if (!highEnough((tri[0].y + tri[1].y + tri[2].y) / 3)) {
      tri.forEach((v) => pushVert('base', v));
      continue;
    }
    const inside = [], outside = [];
    for (let e = 0; e < 3; e++) {
      const a = tri[e], b = tri[(e + 1) % 3];
      const inA = a.f >= 0, inB = b.f >= 0;
      if (inA) inside.push(a); else outside.push(a);
      if (inA !== inB) {
        const cut = lerpVert(a, b, a.f / (a.f - b.f));
        inside.push(cut); outside.push(cut);
      }
    }
    fan(inside, 'cover');
    fan(outside, 'base');
  }
  if (!buckets.cover.position.length) return null;

  const build = (key) => {
    const g = new THREE.BufferGeometry();
    names.forEach((name) => g.setAttribute(name, new THREE.Float32BufferAttribute(buckets[key][name], geometry.attributes[name].itemSize)));
    g.computeBoundingSphere();
    return g;
  };

  mesh.geometry = build('base');
  const cover = new THREE.Mesh(build('cover'), mesh.material);
  cover.name = 'engine_cover';
  cover.position.copy(mesh.position);
  cover.quaternion.copy(mesh.quaternion);
  cover.scale.copy(mesh.scale);
  cover.castShadow = true;
  cover.receiveShadow = true;
  cover.userData.part = 'body';
  cover.userData.engineCover = true;
  mesh.parent.add(cover);
  return { counts: { base: buckets.base.position.length / 9, cover: buckets.cover.position.length / 9 } };
}

// 引擎舱暗示：458 的 GLB 在后甲板下只有一块 plastic_gray 平板，没有引擎几何。
// 参考项目是纯参数化建模，透明盖下能看到红色 V8 进气歧管。这里用几组低多边形
// 体块补出同样的读感 —— 不追求零件级精度，只求隔着 Lexan 看是「一台机器」。
// 坐标取自 engine_cover 的包围盒 x[-0.57,0.56] y[1.00,1.23] z[0.78,2.13]。
function buildEngineBay(root) {
  const bay = new THREE.Group();
  bay.name = '__engine_bay';
  // 与研究台共用同一批材质：点火时两处一起「热」起来，
  // 隔着 Lexan 看到的那台机器和拆开的那台是同一台。
  const mats = createEngineMaterials();

  // 舱内件隔着 0.12 不透明度的盖板看，密度要高、draw call 要低：
  // 按材质合并，整舱 5 个 draw call（原来 20 个方块也是 20 次）。
  const bin = new Map();
  const _m = new THREE.Matrix4();
  const _q = new THREE.Quaternion();
  const _e = new THREE.Euler();
  const _p = new THREE.Vector3();
  const _s = new THREE.Vector3(1, 1, 1);
  const ONE = new THREE.Vector3(1, 1, 1);

  function put(geo, mat, pos = [0, 0, 0], rot = [0, 0, 0]) {
    let b = bin.get(mat.uuid);
    if (!b) { b = { mat, geos: [] }; bin.set(mat.uuid, b); }
    const g = geo.clone();
    _e.set(rot[0], rot[1], rot[2]);
    _q.setFromEuler(_e);
    _m.compose(_p.set(pos[0], pos[1], pos[2]), _q, _s.copy(ONE));
    g.applyMatrix4(_m);
    b.geos.push(g);
  }

  const box = (w, h, d) => new THREE.BoxGeometry(w, h, d);
  const cylZ = (r1, r2, len, seg = 14) => {
    const g = new THREE.CylinderGeometry(r1, r2, len, seg);
    g.rotateX(Math.PI / 2);
    return g;
  };
  const cylX = (r1, r2, len, seg = 14) => {
    const g = new THREE.CylinderGeometry(r1, r2, len, seg);
    g.rotateZ(Math.PI / 2);
    return g;
  };
  const ringYZ = (r, t, seg = 18) => {
    const g = new THREE.TorusGeometry(r, t, 8, seg);
    g.rotateY(Math.PI / 2);
    return g;
  };
  const tube = (pts, r, seg = 18) => new THREE.TubeGeometry(
    new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(...p))), seg, r, 6, false
  );

  // —— 缸体 / 油底壳 ——
  put(box(0.40, 0.100, 0.86), mats.block, [0, 1.060, 1.48]);
  put(box(0.34, 0.040, 0.74), mats.block, [0, 1.020, 1.48]);
  [1.12, 1.34, 1.56, 1.78].forEach((z) => {
    put(box(0.42, 0.008, 0.012), mats.aluDark, [0, 1.012, z]);
  });

  [-1, 1].forEach((side) => {
    // 缸盖 + 红色气门室盖（向外倾 30°，俯视能看出 V 型）
    put(box(0.145, 0.095, 0.80), mats.aluCast, [side * 0.130, 1.112, 1.48], [0, 0, -side * 0.52]);
    put(box(0.132, 0.046, 0.78), mats.red, [side * 0.158, 1.150, 1.48], [0, 0, -side * 0.52]);
    put(box(0.138, 0.008, 0.030), mats.redDark, [side * 0.158, 1.176, 1.48], [0, 0, -side * 0.52]);
    // 点火线圈
    [1.18, 1.36, 1.54, 1.72].forEach((z) => {
      put(new THREE.CylinderGeometry(0.019, 0.021, 0.048, 10), mats.dark,
        [side * 0.176, 1.186, z], [0, 0, -side * 0.52]);
    });
    // 进气歧管：从 plenum 向外下到缸盖
    [1.18, 1.36, 1.54, 1.72].forEach((z) => {
      put(cylX(0.019, 0.023, 0.115, 10), mats.aluCast,
        [side * 0.238, 1.128, z], [0, 0, side * 0.58]);
    });
    // 双 plenum（红色，顶面一条深红加强筋）
    put(box(0.086, 0.050, 0.64), mats.red, [side * 0.086, 1.146, 1.50]);
    put(box(0.090, 0.008, 0.56), mats.redDark, [side * 0.086, 1.174, 1.50]);
    // 中冷管：涡轮 → 前上方 → plenum 前端
    put(tube([
      [side * 0.372, 1.082, 1.780],
      [side * 0.392, 1.128, 1.600],
      [side * 0.352, 1.168, 1.360],
      [side * 0.190, 1.176, 1.170],
    ], 0.019, 20), mats.aluPipe);
    // 硅胶接头 + 卡箍
    put(cylZ(0.022, 0.022, 0.032, 12), mats.rubber, [side * 0.330, 1.170, 1.420], [0, 0, side * 0.4]);
    put(ringYZ(0.021, 0.0035, 14), mats.steel, [side * 0.330, 1.170, 1.404]);
  });

  [-1, 1].forEach((side) => {
    // —— 涡轮：蜗壳 + 压气机壳 + 进气口 ——
    const tx = side * 0.382;
    const ty = 1.078;
    const tz = 1.800;
    const volute = new THREE.TorusGeometry(0.050, 0.022, 8, 20, Math.PI * 1.7);
    volute.rotateY(Math.PI / 2);
    put(volute, mats.heat, [tx, ty, tz], [0, 0, side * 0.4]);
    put(cylX(0.028, 0.028, 0.062, 12), mats.heat, [tx, ty, tz]);
    put(cylX(0.042, 0.036, 0.038, 14), mats.aluDark, [side * 0.424, ty, tz]);
    put(ringYZ(0.032, 0.006, 14), mats.aluPipe, [side * 0.444, ty, tz]);
    // 废气门执行器
    put(cylZ(0.016, 0.016, 0.034, 8), mats.anodized, [tx, ty + 0.062, tz]);
    // 涡轮隔热罩（碳纤维）
    put(box(0.115, 0.008, 0.130), mats.carbon, [tx - side * 0.008, ty + 0.082, tz]);
    // 排气歧管：缸盖外侧 → 涡轮（回火色）
    [1.20, 1.38, 1.56, 1.74].forEach((z) => {
      put(tube([
        [side * 0.230, 1.105, z],
        [side * 0.300, 1.052, z * 0.99],
        [side * 0.325, 1.030, 1.70],
        [tx, ty + 0.024, tz],
      ], 0.013, 14), mats.heat);
    });
    // 涡轮出口 → 三元催化（藏在舱尾）
    put(tube([
      [tx, ty - 0.030, tz + 0.020],
      [side * 0.320, 1.030, 1.940],
      [side * 0.300, 1.020, 2.040],
    ], 0.020, 14), mats.heat);
    put(box(0.075, 0.055, 0.120), mats.aluCast, [side * 0.290, 1.020, 2.050]);
    // 机油供油（铜）与回油（橡胶）
    put(tube([
      [side * 0.180, 1.100, 1.680],
      [side * 0.280, 1.100, 1.740],
      [tx, ty + 0.040, tz - 0.030],
    ], 0.005, 14), mats.copper);
    put(tube([
      [tx, ty - 0.040, tz + 0.010],
      [side * 0.300, 1.020, 1.780],
      [side * 0.240, 1.010, 1.700],
    ], 0.010, 14), mats.rubber);
  });

  // —— 舱内点缀：机油盖、滤芯、横向拉杆、线束 ——
  put(cylX(0.022, 0.022, 0.016, 12), mats.anodized, [0.060, 1.192, 1.300]);
  put(new THREE.CylinderGeometry(0.028, 0.028, 0.062, 12), mats.yellow, [0.300, 1.030, 1.240]);
  put(tube([
    [-0.240, 1.170, 1.120],
    [-0.300, 1.130, 1.320],
    [-0.290, 1.090, 1.620],
  ], 0.007, 14), mats.rubber);

  // —— 合并落盘 ——
  bin.forEach(({ mat, geos }) => {
    if (!geos.length) return;
    const mixed = geos.some((g) => g.index) && geos.some((g) => !g.index);
    const list = mixed ? geos.map((g) => (g.index ? g.toNonIndexed() : g)) : geos;
    const merged = mergeGeometries(list, false);
    geos.forEach((g) => g.dispose());
    if (!merged) return;
    merged.computeBoundingSphere();
    const mesh = new THREE.Mesh(merged, mat);
    mesh.userData.engineBay = true;
    mesh.userData.part = 'engine_bay';
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    mesh.raycast = () => {};                 // 不参与拾取，也不进 BVH 热点
    bay.add(mesh);
  });

  root.add(bay);
  return bay;
}

function extractDoors(root) {
  const pivots = {};
  ['left', 'right'].forEach((side) => {
    const sign = side === 'left' ? -1 : 1;
    const pivot = new THREE.Group();
    pivot.name = `${side}_door`;
    pivot.position.set(sign * 0.77, 0.42, -0.78);
    pivot.userData = { isDoor: true, side, targetRotation: 0 };
    pivots[side] = pivot;
  });
  const diagnostics = {};
  ['body', 'glass'].forEach((type) => {
    const original = root.getObjectByName(type);
    if (!original?.isMesh) return;
    const result = partitionGeometry(original, root, type);
    diagnostics[type] = { ...result.counts };
    if (result.counts.left < 12 || result.counts.right < 12) return;
    ['base', 'left', 'right'].forEach((key) => {
      if (!result[key]) return;
      const mesh = new THREE.Mesh(result[key], original.material.clone());
      mesh.name = key === 'base' ? `${type}_shell` : `${type}_${key}_door`;
      mesh.userData.part = type;
      mesh.castShadow = type !== 'glass';
      mesh.receiveShadow = true;
      if (key === 'base') root.add(mesh);
      else {
        result[key].translate(-pivots[key].position.x, -pivots[key].position.y, -pivots[key].position.z);
        pivots[key].add(mesh);
      }
    });
    original.removeFromParent();
  });
  if (pivots.left.children.length && pivots.right.children.length) {
    root.add(pivots.left, pivots.right);
    return { pivots, diagnostics, supported: true };
  }
  return { pivots: {}, diagnostics, supported: false };
}

function categoryForName(name = '', parentName = '') {
  const n = `${name} ${parentName}`.toLowerCase();
  if (n.includes('steering')) return 'steering';
  if (/brake/.test(n)) return 'brakes';
  if (/yellow_trim/.test(n)) return 'brakes';
  // \brim 避免把 trim / carbon_fibre_trim 误判成轮毂
  if (/tire|wheel|nuts|centre|\brim/.test(n)) return 'wheels';
  // interior 必须先于 light 判定，否则 interior_light 会被误当作照明
  if (/interior|leather|carpet/.test(n)) return 'interior';
  if (/light|led/.test(n)) return 'lights';
  if (/glass/.test(n)) return 'glass';
  if (/carbon/.test(n)) return 'carbon';
  if (/body/.test(n)) return 'body';
  return 'trim';
}

export async function loadCar(onProgress = () => {}) {
  const draco = new DRACOLoader().setDecoderPath('/draco/').setWorkerLimit(2);
  const loader = new GLTFLoader().setDRACOLoader(draco);
  const textureLoader = new THREE.TextureLoader();
  const ao = await textureLoader.loadAsync('/models/ferrari_ao.png');
  ao.flipY = false;
  ao.channel = 0;
  ao.colorSpace = THREE.NoColorSpace;

  const gltf = await new Promise((resolve, reject) => {
    loader.load('/models/ferrari_458.glb', resolve, (event) => {
      const ratio = event.total ? event.loaded / event.total : Math.min(0.95, event.loaded / 1681572);
      onProgress(ratio);
    }, reject);
  });
  const vehicle = gltf.scene;
  vehicle.updateMatrixWorld(true);
  const doors = extractDoors(vehicle);
  vehicle.updateMatrixWorld(true);
  const engineCover = extractEngineCover(vehicle);
  vehicle.updateMatrixWorld(true);
  if (engineCover) buildEngineBay(vehicle);
  // 方向盘换挡灯：原厂 steering_red_lights 网格位置准确（x[-0.454,-0.267]
  // y≈0.79 z≈-0.36），但只是一块暗色装饰。贴着它建 8 颗独立 LED，
  // 随转速逐格点亮（绿→黄→红），断油限速器时全红闪烁。
  // 独立材质、不进 selectable：否则四态切换会把逐格颜色统一覆盖掉。
  const SHIFT_LED_COUNT = 8;
  const shiftLedMats = [];
  const shiftGroup = new THREE.Group();
  shiftGroup.name = '__shift_lights';
  for (let i = 0; i < SHIFT_LED_COUNT; i++) {
    const material = new THREE.MeshBasicMaterial({
      color: 0x101a14, transparent: true, opacity: 0.75, toneMapped: false,
    });
    const t = (i + 0.5) / SHIFT_LED_COUNT;
    const led = new THREE.Mesh(new THREE.BoxGeometry(0.019, 0.010, 0.006), material);
    led.position.set(-0.454 + t * 0.187, 0.824 + (0.5 - Math.abs(t - 0.5)) * 0.008, -0.342);
    led.userData.shiftLed = true;
    led.raycast = () => {};
    led.castShadow = false;
    led.receiveShadow = false;
    shiftGroup.add(led);
    shiftLedMats.push(material);
  }
  vehicle.add(shiftGroup);
  vehicle.updateMatrixWorld(true);

  // Promote semantic groups to the vehicle root while preserving their world transforms.
  ['main', 'wheel_rr', 'wheel_rl', 'wheel_fl', 'wheel_fr', 'steering_wheel'].forEach((name) => {
    const group = vehicle.getObjectByName(name);
    if (!group) return;
    if (name === 'main') [...group.children].forEach((child) => { if (child.isMesh) vehicle.attach(child); });
    else vehicle.attach(group);
  });

  // —— 汽车烤漆（三层结构）——
  // 旧值 metalness 0.72 把漆当成裸金属：车展 HDR 一亮，高光就炸成一片片白斑，
  // 红色也被洗成荧光粉。真实烤漆是「底色漆 + 清漆」：底色几乎不导电，
  // 反射几乎全部来自清漆层，所以 metalness 压到 0.1、clearcoat 拉满。
  const bodyMaterial = new THREE.MeshPhysicalMaterial({
    name: 'Rosso_Corsa_Clearcoat', color: 0xa80f1a, metalness: 0.06, roughness: 0.30,
    clearcoat: 1, clearcoatRoughness: 0.17, envMapIntensity: 2.05,
    specularIntensity: 0.85,
    aoMap: ao, aoMapIntensity: 0.7,
  });
  // Lexan 聚碳酸酯引擎盖：高透明 + 强清漆反光，能看见下面的引擎舱
  const lexanMaterial = new THREE.MeshPhysicalMaterial({
    name: 'Lexan_Polycarbonate', color: 0x9dc2d6, metalness: 0,
    roughness: 0.08, transparent: true, opacity: 0.12,
    clearcoat: 0, envMapIntensity: 0.35,
    side: THREE.FrontSide, depthWrite: false,
  });
  // 烟熏车玻璃：低粗糙度 + 满清漆，反射是「清晰的冷色边缘光」而不是一片灰雾。
  // 不透明度从 0.93 放到 0.78，后视镜与座椅才透得出来（原来像一块灰色塑料板）。
  const glassMaterial = new THREE.MeshPhysicalMaterial({
    name: 'Smoked_Optical_Glass', color: 0x060a0e, metalness: 0, roughness: 0.13,
    transparent: true, opacity: 0.80, envMapIntensity: 0.62,
    clearcoat: 1, clearcoatRoughness: 0.16, ior: 1.47,
    depthWrite: false, side: THREE.DoubleSide,
  });
  const tireMaterial = new THREE.MeshStandardMaterial({ color: 0x070708, roughness: 0.96, metalness: 0.02, envMapIntensity: 0.3, aoMap: ao, aoMapIntensity: 0.8 });
  const rimMaterial = new THREE.MeshStandardMaterial({ color: 0x9aa0a6, roughness: 0.2, metalness: 0.96, envMapIntensity: 1.7, aoMap: ao });
  const brakeMaterial = new THREE.MeshStandardMaterial({ color: 0x4a4d50, roughness: 0.46, metalness: 0.86, envMapIntensity: 0.55, aoMap: ao });
  const caliperMaterial = new THREE.MeshStandardMaterial({ color: 0xf0b51b, roughness: 0.3, metalness: 0.5 });
  const headlightMaterial = new THREE.MeshPhysicalMaterial({ color: 0xc6d6df, emissive: 0xe4f3ff, emissiveIntensity: 0.04, roughness: 0.12, metalness: 0.1, transparent: true, opacity: 0.88 });
  const tailMaterial = new THREE.MeshPhysicalMaterial({ color: 0x7e0710, emissive: 0xe10b19, emissiveIntensity: 0.07, roughness: 0.2, transparent: true, opacity: 0.9 });
  const leatherMaterial = new THREE.MeshStandardMaterial({ color: 0x24191a, roughness: 0.76, metalness: 0.02, aoMap: ao });
  const carbonMaterial = new THREE.MeshPhysicalMaterial({ color: 0x161719, roughness: 0.32, metalness: 0.7, clearcoat: 0.7, clearcoatRoughness: 0.22, aoMap: ao });
  const chromeMaterial = new THREE.MeshStandardMaterial({ color: 0x9aa0a3, roughness: 0.33, metalness: 0.95, envMapIntensity: 0.92 });
  const darkMaterial = new THREE.MeshStandardMaterial({ color: 0x202225, roughness: 0.5, metalness: 0.65, aoMap: ao });

  // P0：卡钳必须独立于轮毂旋转（规格回归项）。把每个 wheel_* 组里的 brake* 子网格
  // 以保留世界变换的方式挂回 vehicle，轮组之后自转时它们保持静止。
  const staticCalipers = [];
  vehicle.updateMatrixWorld(true);
  ['wheel_fl', 'wheel_fr', 'wheel_rl', 'wheel_rr'].forEach((name) => {
    const wheelGroup = vehicle.getObjectByName(name);
    if (!wheelGroup) return;
    [...wheelGroup.children].filter((child) => child.isMesh && /^brake/.test(child.name)).forEach((mesh) => {
      vehicle.attach(mesh);
      staticCalipers.push({ mesh, id: `wheel.${name.slice(6).toUpperCase()}` });
    });
  });

  const selectable = [];
  const materialParts = new Map();
  const materialOriginals = new Map();
  vehicle.traverse((object) => {
    if (!object.isMesh) return;
    // 换挡灯独立于材质系统：四态切换若接管它，逐格颜色会被统一覆盖
    if (object.userData.shiftLed) {
      object.castShadow = false;
      object.receiveShadow = false;
      return;
    }
    const part = object.userData.part || categoryForName(object.name, object.parent?.name);
    object.userData.part = part;
    // 实例级 ID 只作元数据；真正分侧要在拾取时结合命中点（大灯是横跨左右的单网格）
    object.userData.partId = resolvePartId(object);
    const n = object.name.toLowerCase();
    if (object.userData.engineCover) object.material = lexanMaterial;
    else if (part === 'body') object.material = bodyMaterial;
    else if (part === 'glass') object.material = glassMaterial;
    else if (n.includes('tire')) object.material = tireMaterial;
    else if (/\brim|\bwheel\b|nuts|centre/.test(n)) object.material = rimMaterial;
    else if (n.includes('yellow_trim')) object.material = caliperMaterial;
    else if (part === 'brakes') object.material = brakeMaterial;
    else if (n === 'lights_red') object.material = tailMaterial;
    else if (part === 'lights') object.material = headlightMaterial;
    else if (part === 'interior') object.material = leatherMaterial;
    else if (part === 'carbon' || /carbon/.test(n)) object.material = carbonMaterial;
    else if (/leather/.test(n)) object.material = leatherMaterial;
    else if (/chrome|metal/.test(n)) object.material = chromeMaterial;
    else if (part === 'trim') object.material = leatherMaterial;
    else if (!object.userData.engineBay) object.material = darkMaterial;
    // 参数化引擎舱保留自己的红/铝材质，只跟着四态切换走，不被材质表覆盖
    object.castShadow = object.userData.engineBay ? false : part !== 'glass';
    object.receiveShadow = true;
    object.userData.originalEmissive = object.material.emissive?.clone() || new THREE.Color(0);
    object.userData.originalEmissiveIntensity = object.material.emissiveIntensity ?? 1;
    if (!materialOriginals.has(object.material)) materialOriginals.set(object.material, {
      emissive: object.material.emissive?.clone() || new THREE.Color(0),
      intensity: object.material.emissiveIntensity ?? 1,
    });
    selectable.push(object);
    if (!materialParts.has(part)) materialParts.set(part, new Set());
    materialParts.get(part).add(object.material);
  });

  const box = new THREE.Box3().setFromObject(vehicle);
  const size = box.getSize(new THREE.Vector3());
  const center = box.getCenter(new THREE.Vector3());
  const scale = 4.8 / size.z;
  vehicle.scale.setScalar(scale);
  vehicle.position.set(-center.x * scale, -box.min.y * scale + 0.025, -center.z * scale);
  const group = new THREE.Group();
  group.name = 'Ferrari_458_Italia';
  group.add(vehicle);

  // P0：独立不可见低面数拾取代理（selectionProxy）。
  // material.visible=false → 渲染器直接跳过（零 draw call），但 Mesh.raycast 仍工作；
  // 挂 group 而非 vehicle，坐标就能直接用实测的世界坐标，不必反算 1.0588 缩放。
  const pickProxies = [];
  const pickGroup = new THREE.Group();
  pickGroup.name = '__pick_proxies';
  const proxyMaterial = new THREE.MeshBasicMaterial({ visible: false });
  PROXY_SPECS.forEach(({ id, size, at }) => {
    const proxy = new THREE.Mesh(new THREE.BoxGeometry(...size), proxyMaterial);
    proxy.position.set(...at);
    proxy.userData = { partId: id, isProxy: true, category: partCategory(id) };
    pickGroup.add(proxy);
    pickProxies.push(proxy);
  });
  group.add(pickGroup);

  // ———————————————————— 大灯系统：关 / 近光 / 远光 ————————————————————
  // 灯口实测（顶点分桶 + 车头方向射线）：灯腔中心 x≈±0.715、y≈0.668、z≈-1.95。
  // lights 网格只是灯腔内的发光单元（左右各约 8cm），灯罩开孔约 17×10cm，
  // 所以光束必须从整块罩面起笔，不能收成一个点。
  const LAMP_X = 0.715;
  const LAMP_Y = 0.668;
  const LAMP_Z = -1.95;
  const LAMP_W = 0.245;
  const LAMP_H = 0.145;

  // 1 = 近光、2 = 远光。观感全部由这张表决定
  const HEADLIGHTS = {
    1: {
      label: '近光', tag: 'LOW',
      intensity: 42, distance: 28, angle: 0.40, penumbra: 0.55,
      emissive: 3.0, lens: 0.95,
      aimK: 2.0, aimY: 0.45, aimZ: -12,
      beamLen: 8.0, beamAlpha: 0.33, beamSpread: 0.40, beamBase: 0.090,
      poolFar: 15, poolAlpha: 0.42, cut: 1,
      glare: 0.78, tail: 1.7,
    },
    2: {
      label: '远光', tag: 'HIGH',
      intensity: 92, distance: 46, angle: 0.22, penumbra: 0.32,
      emissive: 5.2, lens: 1.0,
      aimK: 1.3, aimY: 0.54, aimZ: -28,
      beamLen: 15.0, beamAlpha: 0.52, beamSpread: 0.30, beamBase: 0.078,
      poolFar: 28, poolAlpha: 0.48, cut: 0,
      glare: 1.0, tail: 1.7,
    },
  };
  let headlightMode = 0;
  // 光照氛围给体积光束的增益：夜战/熔炉里光束更实，影棚里收一点。
  // 只乘体积面与地面光型，不动聚光灯本身 —— 车灯照亮地面的物理关系不能被氛围改坏。
  let beamGain = 1;
  // 聚焦单侧大灯时只亮那一侧；null = 双侧（正常档位）
  let headlightSide = null;
  const sideEnabled = (index) => headlightSide === null || headlightSide === (index === 0 ? -1 : 1);

  const beams = [];
  [-LAMP_X, LAMP_X].forEach((x) => {
    const light = new THREE.SpotLight(0xe2eefc, 0, 26, 0.40, 0.58, 1.5);
    light.position.set(x, LAMP_Y, LAMP_Z + 0.03);
    light.target.position.set(x * 2.0, 0.34, -12);
    group.add(light, light.target);
    beams.push(light);
  });

  // —— 大灯体积光束 ——
  // 聚光灯只照亮场景，看不见"光柱"。这里不用锥体网格：中空的锥壳从 3/4 视角看永远像
  // 一张平片（掠射角让整面都过亮）。改成"圆柱公告板"——一条始终正对相机的长条，
  // 在着色器里按世界半宽裁出锥形轮廓，任何角度读起来都是有体积的光束。
  const BEAM_LEN = 5.5;      // 几何基准长度，实际长度靠 scale.y
  const BEAM_W = 2;          // 公告板宽度（米），只有中间锥形区域会亮
  const beamGeometry = new THREE.PlaneGeometry(BEAM_W, BEAM_LEN);
  beamGeometry.translate(0, BEAM_LEN / 2, 0);   // 底边落在灯口，沿 +Y 展开
  const beamMaterial = new THREE.ShaderMaterial({
    uniforms: {
      uColor: { value: new THREE.Color(0xd2e4fb) },
      uAlpha: { value: 0.40 },
      uWidth: { value: BEAM_W * 0.5 },
      uBase: { value: 0.070 },     // 灯口半宽：起笔就是整块罩面，不是一个点
      uSpread: { value: 0.44 },    // 远端扩散量
      uLampY: { value: LAMP_Y },
      uCut: { value: 1 },          // 1 = 近光：灯口以上截止
    },
    vertexShader: /* glsl */`
      varying vec2 vUv;
      varying float vWorldY;
      void main() {
        vUv = uv;
        vWorldY = (modelMatrix * vec4(position, 1.0)).y;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */`
      uniform vec3 uColor;
      uniform float uAlpha;
      uniform float uWidth;
      uniform float uBase;
      uniform float uSpread;
      uniform float uLampY;
      uniform float uCut;
      varying vec2 vUv;
      varying float vWorldY;
      void main() {
        float t = vUv.y;                                  // 0 灯口 → 1 远端
        float halfW = uBase + t * uSpread;                // 锥形半宽（太宽会被地面切出硬边）
        float x = (vUv.x - 0.5) * 2.0 * uWidth;           // 距轴心的米数
        float r = abs(x) / max(halfW, 1e-4);
        // 轴向衰减 + 横向软边，中轴略亮，模拟光柱中心更密
        float axial = pow(1.0 - t, 1.5);
        float radial = smoothstep(1.0, 0.08, r) * (0.55 + 0.45 * (1.0 - min(r, 1.0)));
        // 接近地面时淡出：否则公告板会被地面深度切成一条硬边
        float aboveFloor = smoothstep(0.008, 0.20, vWorldY);
        float a = axial * radial * uAlpha * aboveFloor;
        // 近光截止：灯口以上迅速收敛，光柱上沿被切平，只往下铺
        // （公告板在侧视/斜视时宽度方向接近垂直，用世界 Y 判断上下才稳定）
        if (uCut > 0.5) {
          float dy = vWorldY - uLampY;
          if (dy > 0.0) a *= 1.0 - smoothstep(0.0, 0.07, dy);
        }
        gl_FragColor = vec4(uColor, clamp(a, 0.0, 0.66));
      }
    `,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
  });

  // —— 地面光型：近光的光带左窄右宽，右边界在 3m 之后多出 15° 上扬形成拐点 ——
  // 一块平面覆盖 z ∈ [-26, 0]，着色器里按两个灯口各自算光型再取最大值。
  const poolGeometry = new THREE.PlaneGeometry(1, 1);
  const poolMaterial = new THREE.ShaderMaterial({
    uniforms: {
      uColor: { value: new THREE.Color(0xd2e4fb) },
      uLampA: { value: new THREE.Vector2(-LAMP_X, LAMP_Z) },
      uLampB: { value: new THREE.Vector2(LAMP_X, LAMP_Z) },
      uFar: { value: 14 },
      uAlpha: { value: 0.34 },
      uCut: { value: 1 },
    },
    vertexShader: /* glsl */`
      varying vec3 vWorld;
      void main() {
        vWorld = (modelMatrix * vec4(position, 1.0)).xyz;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */`
      uniform vec3 uColor;
      uniform vec2 uLampA;
      uniform vec2 uLampB;
      uniform float uFar;
      uniform float uAlpha;
      uniform float uCut;
      varying vec3 vWorld;

      float sidePattern(vec2 lamp, vec2 p) {
        float u = p.x - lamp.x;
        float w = lamp.y - p.y;                        // 灯口正前方的距离
        if (w < 0.10) return 0.0;

        // 灯口本身有宽度：光从整块罩面射出，不是从一点发散
        float spread = 0.285;                          // 16° 扩散，两灯光斑在前方重叠
        float edge = 0.10 + w * spread;

        // 横向：平顶 + 柔和收边，避免两灯之间出现暗缝
        float r = abs(u) / max(edge, 0.001);
        float lateral = pow(max(0.0, 1.0 - smoothstep(0.0, 1.0, r)), 0.55);

        // 近光的 15° 上扬是"上边界抬高"，落到地面上表现为右侧照得更远：
        // 横向每偏出 1m，照射距离就多 u/tan(15°)≈3.7m
        float farLimit = uFar;
        if (uCut > 0.5 && u > 0.0) farLimit += min(u * 3.2, uFar * 0.9);

        float near = smoothstep(0.05, 0.85, w);
        float far = 1.0 - smoothstep(farLimit * 0.35, farLimit, w);
        return lateral * near * far;
      }

      void main() {
        vec2 p = vec2(vWorld.x, vWorld.z);
        float a = max(sidePattern(uLampA, p), sidePattern(uLampB, p)) * uAlpha;
        gl_FragColor = vec4(uColor, clamp(a, 0.0, 0.62));
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });

  // —— 程序生成两张径向图：灯罩发光面 / 灯口眩光 ——
  function radialCanvas(size, stops) {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = size;
    const g = canvas.getContext('2d');
    const rg = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    stops.forEach(([at, color]) => rg.addColorStop(at, color));
    g.fillStyle = rg;
    g.fillRect(0, 0, size, size);
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  // 灯罩整体发光：整块罩面一起亮，不是只亮中间那两个灯珠
  const lensTexture = radialCanvas(128, [
    [0, 'rgba(255,255,255,1)'],
    [0.66, 'rgba(240,249,255,0.95)'],
    [0.86, 'rgba(206,230,255,0.52)'],
    [1, 'rgba(176,208,255,0)'],
  ]);
  const lensMaterial = new THREE.MeshBasicMaterial({
    map: lensTexture, transparent: true, depthWrite: false,
    blending: THREE.AdditiveBlending, opacity: 0, side: THREE.DoubleSide,
  });

  // 眩光：径向光核 + 十字星芒
  const glareTexture = radialCanvas(256, [
    [0, 'rgba(255,255,255,1)'],
    [0.05, 'rgba(246,251,255,0.90)'],
    [0.18, 'rgba(180,220,255,0.34)'],
    [0.48, 'rgba(130,180,255,0.09)'],
    [1, 'rgba(100,160,255,0)'],
  ]);
  {
    const g = glareTexture.image.getContext('2d');
    g.globalCompositeOperation = 'lighter';
    // 只留一条短的水平星芒。垂直星芒在 3D 里会被读成"灯口竖了一根天线"，
    // 正对车头时尤其明显，所以不画。
    const lh = g.createLinearGradient(28, 0, 228, 0);
    lh.addColorStop(0, 'rgba(190,225,255,0)');
    lh.addColorStop(0.5, 'rgba(255,255,255,0.55)');
    lh.addColorStop(1, 'rgba(190,225,255,0)');
    g.fillStyle = lh;
    g.fillRect(28, 124, 200, 7);
    glareTexture.needsUpdate = true;
  }

  const beamMeshes = [];
  const lensMeshes = [];
  const glareSprites = [];
  const beamGroup = new THREE.Group();
  beamGroup.name = '__headlight_beams';
  beamGroup.visible = false;
  [-LAMP_X, LAMP_X].forEach((x) => {
    const origin = new THREE.Vector3(x, LAMP_Y, LAMP_Z - 0.01);
    const axis = new THREE.Vector3(x * 2.0, 0.34, -12).sub(origin).normalize();
    const quad = new THREE.Mesh(beamGeometry, beamMaterial.clone());
    quad.position.copy(origin);
    quad.frustumCulled = false;
    quad.raycast = () => {};
    quad.renderOrder = 4;
    quad.userData.axis = axis;
    beamGroup.add(quad);
    beamMeshes.push(quad);

    // 灯罩发光面：贴在灯口外 1.4cm，整块罩面一起亮
    const lens = new THREE.Mesh(new THREE.PlaneGeometry(LAMP_W, LAMP_H), lensMaterial);
    lens.position.set(x, LAMP_Y, LAMP_Z - 0.014);
    lens.renderOrder = 5;
    lens.raycast = () => {};
    beamGroup.add(lens);
    lensMeshes.push(lens);

    // 眩光：贴在灯口外 6cm，Sprite 自动朝向相机
    const glare = new THREE.Sprite(new THREE.SpriteMaterial({
      map: glareTexture, transparent: true, depthWrite: false,
      blending: THREE.AdditiveBlending, opacity: 0,
    }));
    glare.position.set(x, LAMP_Y, LAMP_Z - 0.06);
    glare.scale.setScalar(0.8);
    glare.renderOrder = 6;
    glare.raycast = () => {};
    beamGroup.add(glare);
    glareSprites.push(glare);
  });

  // 地面光带
  const pool = new THREE.Mesh(poolGeometry, poolMaterial);
  pool.rotation.x = -Math.PI / 2;
  pool.position.set(0, 0.017, -13);
  pool.scale.set(19, 26, 1);
  pool.raycast = () => {};
  pool.renderOrder = 3;
  beamGroup.add(pool);

  group.add(beamGroup);

  // 圆柱公告板：绕光束轴转到正对相机，同时保持轴向不变
  const beamRight = new THREE.Vector3();
  const beamFwd = new THREE.Vector3();
  const beamToCam = new THREE.Vector3();
  const beamBasis = new THREE.Matrix4();
  const beamWorldUp = new THREE.Vector3(0, 1, 0);
  function orientBeams(camera) {
    if (!beamGroup.visible || !camera) return;
    beamMeshes.forEach((quad) => {
      const axis = quad.userData.axis;
      beamToCam.copy(camera.position).sub(quad.position);
      const dist = beamToCam.length() || 1;
      // 相机几乎落在光轴上时 axis × toCam 会退化成零向量，
      // 公告板会突然翻成一张竖片（正对车头就是这个症状）。用世界上方向兜底。
      const facing = Math.abs(axis.dot(beamToCam) / dist);
      beamRight.crossVectors(axis, beamToCam);
      if (beamRight.lengthSq() < 1e-4) {
        beamRight.crossVectors(axis, beamWorldUp);
        if (beamRight.lengthSq() < 1e-4) beamRight.set(1, 0, 0);
      }
      beamRight.normalize();
      beamFwd.crossVectors(beamRight, axis).normalize();
      beamBasis.makeBasis(beamRight, axis, beamFwd);
      quad.quaternion.setFromRotationMatrix(beamBasis);
      // 正对光轴时光束的投影面积趋近于零，交给眩光接管，避免硬边翻片
      const fade = THREE.MathUtils.smoothstep(facing, 0.78, 0.985);
      quad.material.uniforms.uAlpha.value = (quad.userData.baseAlpha ?? 0.4) * (1 - fade);
    });
  }

  const glareDir = new THREE.Vector3();
  const glareAxis = new THREE.Vector3();
  function updateGlare(camera) {
    if (!camera) return;
    const preset = HEADLIGHTS[headlightMode];
    const active = !!preset && beamGroup.visible;
    glareSprites.forEach((sprite, i) => {
      const m = sprite.material;
      if (!active || !sideEnabled(i)) { m.opacity = 0; return; }
      glareDir.copy(camera.position).sub(sprite.position).normalize();
      // 出光方向：向车头前方、略向下
      glareAxis.set(0, -0.055, -1).normalize();
      const facing = Math.max(0, glareDir.dot(glareAxis));
      // 六次方：只有正对车头才炸开，侧面几乎看不见。
      // 单侧演示（零件聚焦）时镜头正对灯口，全功率眩光会变成一个大白球盖住灯腔，
      // 这里把强度与尺寸一起收掉，只留一点高光提示。
      const demo = headlightSide !== null;
      // 演示时直接关掉圆形眩光：镜头正对灯口，它会在画面正中变成一颗"灯泡"，
      // 反而遮住刀锋灯腔。灯罩发光面（lens）已经足够表达点亮状态。
      const strength = demo ? 0 : Math.pow(facing, 6) * preset.glare;
      m.opacity = strength;
      sprite.scale.setScalar(demo ? 0.3 : 0.85 + 2.55 * strength);
    });
  }

  // 按档位把聚光灯、体积光束、地面光型、灯罩、晒光全部摆好
  function applyHeadlights() {
    const preset = HEADLIGHTS[headlightMode];
    lightsOn = !!preset;
    const on = lightsOn;

    headlightMaterial.emissiveIntensity = on ? preset.emissive : 0.04;
    tailMaterial.emissiveIntensity = on ? preset.tail : 0.07;
    // 单件演示时灯罩发光降到 4 成：镜头贴在灯口上，0.95 的加色面片会糊成一颗白球，
    // 把灯腔结构整个盖掉（这正是大灯特写里那颗“灯泡”的来源）。
    lensMaterial.opacity = on ? preset.lens * (headlightSide !== null ? 0.42 : 1) : 0;

    beams.forEach((light, i) => {
      if (!on || !sideEnabled(i)) { light.intensity = 0; return; }
      const x = i === 0 ? -LAMP_X : LAMP_X;
      light.intensity = preset.intensity;
      light.angle = preset.angle;
      light.distance = preset.distance;
      light.penumbra = preset.penumbra;
      light.target.position.set(x * preset.aimK, preset.aimY, preset.aimZ);
      light.target.updateMatrixWorld();
    });

    lensMeshes.forEach((lens, i) => { lens.visible = sideEnabled(i); });
    if (!on) return;
    beamMeshes.forEach((quad, i) => {
      const x = i === 0 ? -LAMP_X : LAMP_X;
      const origin = new THREE.Vector3(x, LAMP_Y, LAMP_Z - 0.01);
      const aim = new THREE.Vector3(x * preset.aimK, preset.aimY, preset.aimZ);
      quad.position.copy(origin);
      quad.userData.axis.copy(aim.sub(origin).normalize());
      quad.scale.set(1, preset.beamLen / BEAM_LEN, 1);
      const u = quad.material.uniforms;
      // 特写里光束离镜头很近，按单侧演示比例收一点，避免横穿画面的白带过曝
      // 单件演示时把体积光束压到 0.12：镜头几乎贴着灯口，光束的根部

      // 会糊成一颗大白球，把刀锋灯腔整个盖掉。

      const alpha = sideEnabled(i) ? preset.beamAlpha * beamGain * (headlightSide !== null ? 0.12 : 1) : 0;
      quad.userData.baseAlpha = alpha;
      u.uAlpha.value = alpha;
      u.uBase.value = preset.beamBase;
      u.uSpread.value = preset.beamSpread;
      u.uCut.value = preset.cut;
    });
    poolMaterial.uniforms.uFar.value = preset.poolFar;
    poolMaterial.uniforms.uAlpha.value = preset.poolAlpha * Math.min(1.25, beamGain);
    poolMaterial.uniforms.uCut.value = preset.cut;
  }

  // 关 → 近光 → 远光 → 关
  function cycleHeadlights() {
    headlightMode = (headlightMode + 1) % 3;
    applyHeadlights();
    updateBeamVisibility();
    const preset = HEADLIGHTS[headlightMode];
    return { mode: headlightMode, label: preset ? preset.label : '关闭', tag: preset ? preset.tag : 'OFF' };
  }

  function updateBeamVisibility() {
    beamGroup.visible = lightsOn && !blueprint && !xray;
    updateExhaustVisibility();
  }

  // ———————————————————— 排气系统：尾管 / 喷火 / 烟雾 ————————————————————
  // 模型里三个排气口只是原厂饰板上的三个凹口，没有真实管壁（射线拾取确认过：
  // 打进去全是同一块 interior_dark 平面）。这里补三段铬合金内管 + 亮边 + 炙热底板，
  // 坐标由射线实测反算：x = -0.135 / -0.010 / 0.112，y = 0.462，管口 z ≈ 2.30。
  const EXHAUST_X = [-0.135, -0.010, 0.112];
  const EXHAUST_Y = 0.462;
  const EXHAUST_Z = 2.258;      // 管身中心；管口在 z ≈ 2.30

  const exhaustGroup = new THREE.Group();
  exhaustGroup.name = '__exhaust';
  exhaustGroup.visible = true;

  const chromeTip = new THREE.MeshStandardMaterial({
    color: 0xc6ccd2, roughness: 0.15, metalness: 1, envMapIntensity: 1.7, side: THREE.DoubleSide,
  });
  const boreMaterial = new THREE.MeshStandardMaterial({
    color: 0x070809, roughness: 0.72, metalness: 0.35, side: THREE.DoubleSide,
  });
  const heatMaterial = new THREE.MeshBasicMaterial({
    color: 0xff6a22, transparent: true, opacity: 0, depthWrite: false,
    blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
  });

  // 管身：朝外微微扩张，向内收窄 —— 真实尾管都是这个形状，等径圆柱会很塑料
  const tipOuter = new THREE.CylinderGeometry(0.0305, 0.0265, 0.084, 24, 1, true);
  tipOuter.rotateX(Math.PI / 2);
  const tipInner = new THREE.CylinderGeometry(0.0255, 0.0225, 0.088, 24, 1, true);
  tipInner.rotateX(Math.PI / 2);
  const tipLip = new THREE.TorusGeometry(0.0288, 0.0022, 8, 32);
  const tipGlow = new THREE.CircleGeometry(0.0225, 24);

  // 火焰用三种表现叠加，因为没有任何单一做法能在所有角度都成立：
  //   · 锥体  —— 侧看有长度和收束感（正看会缩成一个点）
  //   · 朝向相机的火球 —— 正看时的"火团"，补上锥体塌掉的那一块
  //   · 炙热底板 —— 管口本身被烤红
  const flameGeometry = new THREE.ConeGeometry(0.052, 1, 20, 1, true);
  flameGeometry.translate(0, 0.5, 0);
  flameGeometry.rotateX(Math.PI / 2);   // 轴线转到 +Z，底面落在原点

  const flameMaterial = new THREE.ShaderMaterial({
    uniforms: {
      uFlame: { value: 0 },
      uTime: { value: 0 },
      uSeed: { value: 0 },
    },
    vertexShader: /* glsl */`
      varying vec2 vUv;
      varying vec3 vNormalW;
      varying vec3 vViewDir;
      void main() {
        vUv = uv;
        vec4 world = modelMatrix * vec4(position, 1.0);
        vNormalW = normalize(mat3(modelMatrix) * normal);
        vViewDir = normalize(cameraPosition - world.xyz);
        gl_Position = projectionMatrix * viewMatrix * world;
      }
    `,
    fragmentShader: /* glsl */`
      uniform float uFlame;
      uniform float uTime;
      uniform float uSeed;
      varying vec2 vUv;
      varying vec3 vNormalW;
      varying vec3 vViewDir;
      void main() {
        float t = vUv.y;                                       // 0 管口 → 1 焰尖
        // 锥壳是空心的：视线越贴近法线穿过的"火"越多，边缘自然虚化
        float path = pow(abs(dot(normalize(vNormalW), normalize(vViewDir))), 0.65);
        float flick = 0.76 + 0.16 * sin(uTime * 41.0 + t * 7.0 + uSeed)
                           + 0.08 * sin(uTime * 79.0 + t * 19.0 + uSeed * 2.0);
        float axial = pow(1.0 - t, 1.05);
        float a = axial * path * flick * uFlame;
        vec3 tone = mix(vec3(0.40, 0.66, 1.0), vec3(1.0, 0.46, 0.08), smoothstep(0.0, 0.26, t));
        tone = mix(tone, vec3(0.72, 0.09, 0.02), smoothstep(0.42, 1.0, t));
        gl_FragColor = vec4(tone, clamp(a, 0.0, 1.0));
      }
    `,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
  });

  // 火球贴片：程序生成的径向渐变，朝向相机，负责"正对排气口时的火团"
  const ballCanvas = document.createElement('canvas');
  ballCanvas.width = ballCanvas.height = 128;
  const ballCtx = ballCanvas.getContext('2d');
  const ballGrad = ballCtx.createRadialGradient(64, 64, 0, 64, 64, 64);
  ballGrad.addColorStop(0, 'rgba(255,228,186,0.95)');
  ballGrad.addColorStop(0.26, 'rgba(255,168,84,0.72)');
  ballGrad.addColorStop(0.55, 'rgba(240,88,18,0.3)');
  ballGrad.addColorStop(1, 'rgba(220,50,0,0)');
  ballCtx.fillStyle = ballGrad;
  ballCtx.fillRect(0, 0, 128, 128);
  const ballTexture = new THREE.CanvasTexture(ballCanvas);

  // 每个管口两层火焰：内层亮而窄、外层暗而宽，双层叠加才有体积
  const flameMeshes = [];
  const flameBalls = [];
  const tipGlowDiscs = [];
  EXHAUST_X.forEach((x, tipIndex) => {
    const tip = new THREE.Group();
    tip.position.set(x, EXHAUST_Y, EXHAUST_Z);

    const outer = new THREE.Mesh(tipOuter, chromeTip);
    const inner = new THREE.Mesh(tipInner, boreMaterial);
    const lip = new THREE.Mesh(tipLip, chromeTip);
    lip.position.z = 0.042;
    const glow = new THREE.Mesh(tipGlow, heatMaterial);
    glow.position.z = 0.026;
    tip.add(outer, inner, lip, glow);
    tipGlowDiscs.push(glow);

    [0.55, 1].forEach((widthScale, layer) => {
      const material = flameMaterial.clone();
      material.uniforms.uSeed.value = tipIndex * 1.37 + layer * 0.81;
      const flame = new THREE.Mesh(flameGeometry, material);
      flame.position.z = 0.052;
      flame.raycast = () => {};
      flame.renderOrder = 5;
      flame.visible = false;
      tip.add(flame);
      flameMeshes.push({ mesh: flame, layer, widthScale });
    });

    const ball = new THREE.Sprite(new THREE.SpriteMaterial({
      map: ballTexture, blending: THREE.AdditiveBlending,
      depthWrite: false, transparent: true, opacity: 0,
    }));
    ball.position.z = 0.055;
    ball.raycast = () => {};
    ball.renderOrder = 5;
    ball.visible = false;
    tip.add(ball);
    flameBalls.push(ball);

    exhaustGroup.add(tip);
  });

  // 火焰照在保险杠上的暖光。一个点光足够，三个会白白多两次光照计算
  // 放远一点：贴着保险杠会在漆面上烧出一块圆形亮斑。
  // 关键：这盏灯必须挂在 group 上而不是 exhaustGroup 里 —— 隐藏一个含灯光的组
  // 会改变场景灯光数量，触发全场景着色器重编译（一次 200ms 起）。只调强度，不切 visible。
  const flameLight = new THREE.PointLight(0xff6a20, 0, 2.8, 2);
  flameLight.position.set(0, EXHAUST_Y + 0.14, 2.98);
  group.add(flameLight);
  group.add(exhaustGroup);

  // 烟雾：少量粒子，只在轰油门和回火时喷出
  const SMOKE_COUNT = 54;
  const smokePos = new Float32Array(SMOKE_COUNT * 3);
  const smokeAlpha = new Float32Array(SMOKE_COUNT);
  const smokeSize = new Float32Array(SMOKE_COUNT);
  const smokeParticles = [];
  for (let i = 0; i < SMOKE_COUNT; i++) {
    smokeParticles.push({ life: 0, max: 1, vx: 0, vy: 0, vz: 0 });
    smokeAlpha[i] = 0;
    smokeSize[i] = 1;
  }
  const smokeGeometry = new THREE.BufferGeometry();
  smokeGeometry.setAttribute('position', new THREE.BufferAttribute(smokePos, 3));
  smokeGeometry.setAttribute('aAlpha', new THREE.BufferAttribute(smokeAlpha, 1));
  smokeGeometry.setAttribute('aSize', new THREE.BufferAttribute(smokeSize, 1));
  const smokeMaterial = new THREE.ShaderMaterial({
    vertexShader: /* glsl */`
      attribute float aAlpha;
      attribute float aSize;
      varying float vAlpha;
      void main() {
        vAlpha = aAlpha;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        // 上限 110px：贴到排气口拍特写时，烟雾粒子会按距离无限放大，
        // 变成一团浮在车外的白块（实测开场尾部镜头就是这样）
        gl_PointSize = min(aSize * (260.0 / max(0.2, -mv.z)), 110.0);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */`
      varying float vAlpha;
      void main() {
        float r = length(gl_PointCoord - 0.5) * 2.0;
        float a = smoothstep(1.0, 0.1, r) * vAlpha;
        if (a < 0.004) discard;
        gl_FragColor = vec4(vec3(0.62, 0.62, 0.65), a);
      }
    `,
    transparent: true,
    depthWrite: false,
  });
  const smoke = new THREE.Points(smokeGeometry, smokeMaterial);
  smoke.frustumCulled = false;
  smoke.renderOrder = 4;
  smoke.visible = false;
  exhaustGroup.add(smoke);
  let smokeCursor = 0;

  function emitSmoke(count, strength) {
    for (let i = 0; i < count; i++) {
      const p = smokeParticles[smokeCursor];
      const tipX = EXHAUST_X[smokeCursor % EXHAUST_X.length];
      const slot = smokeCursor % SMOKE_COUNT;
      p.life = 0;
      p.max = 1.5 + Math.random() * 1.3;
      p.vx = (Math.random() - 0.5) * 0.16;
      p.vy = 0.12 + Math.random() * 0.2;
      p.vz = 0.5 + Math.random() * 0.9;
      smokePos[slot * 3] = tipX + (Math.random() - 0.5) * 0.03;
      smokePos[slot * 3 + 1] = EXHAUST_Y + (Math.random() - 0.5) * 0.02;
      smokePos[slot * 3 + 2] = EXHAUST_Z + 0.26;   // 从管口外起步，别糊住火焰
      smokeAlpha[slot] = 0.3 * strength;
      smokeSize[slot] = 1.1;
      smokeCursor = (smokeCursor + 1) % SMOKE_COUNT;
    }
    smokeGeometry.attributes.position.needsUpdate = true;
    smokeGeometry.attributes.aAlpha.needsUpdate = true;
    smokeGeometry.attributes.aSize.needsUpdate = true;
  }

  // 引擎状态：由 main.js 每帧喂进来
  let engineRpm = 0;
  let engineLoad = 0;
  let enginePhase = 'off';
  let flameTime = 0;
  let popFlash = 0;
  let popSmoke = 0;
  let igniteGlow = 0;
  let shakePhase = 0;

  function updateExhaustVisibility() {
    // 技术视图（蓝图/透视/全息）里不能出现实体尾管和火
    exhaustGroup.visible = !blueprint && !xray && !holo;
    if (!exhaustGroup.visible) flameLight.intensity = 0;
  }

  function updateExhaust(delta, camera) {
    flameTime += delta;
    const running = enginePhase === 'running';
    const norm = Math.min(1, engineRpm / 8600);

    if (popFlash > 0) popFlash = Math.max(0, popFlash - delta * 4.2);
    if (igniteGlow > 0) {
      igniteGlow = Math.max(0, igniteGlow - delta * 1.5);
      tailMaterial.emissiveIntensity = (lightsOn ? 1.7 : 0.07) + igniteGlow * 1.25;
    }
    if (popSmoke > 0) popSmoke = Math.max(0, popSmoke - delta * 2.4);

    if (running) {
      // 火焰强度：油门主导，高转有一点底火
      const base = engineLoad * 0.75 + norm * norm * 0.3;
      const flare = Math.max(base, popFlash);
      flameMeshes.forEach(({ mesh, layer, widthScale }) => {
        const isInner = layer === 0;
        // 真实尾焰很短：全油门二十几厘米，回火时才窜出一大截
        const len = (isInner ? 0.05 : 0.09) + flare * (isInner ? 0.12 : 0.30);
        const flick = 0.84 + 0.16 * Math.sin(flameTime * 34 + (isInner ? 0 : 1.7));
        const width = widthScale * (0.92 + 0.08 * Math.sin(flameTime * 27 + layer));
        mesh.scale.set(width, width, Math.max(0.02, len * flick));
        mesh.material.uniforms.uFlame.value = Math.min(1.0, flare * (isInner ? 0.9 : 0.48));
        mesh.visible = flare > 0.02;
      });
      // 火团：正对排气口时锥体会缩成一个点，靠它把那一块补成火光
      flameBalls.forEach((ball, i) => {
        const size = 0.055 + flare * 0.10;
        ball.scale.set(size, size, 1);
        ball.material.opacity = Math.min(0.9, flare * 0.5);
        ball.visible = flare > 0.02;
      });
      flameMeshes.forEach(({ mesh }) => { mesh.material.uniforms.uTime.value = flameTime; });
      heatMaterial.opacity = Math.min(0.75, engineLoad * 0.3 + norm * 0.12 + popFlash * 0.55);
      // 切换技术视图后组被隐藏，但这里的每帧赋值会把灯重新点亮 —— 要跟着可见性走
      flameLight.intensity = exhaustGroup.visible ? flare * 1.5 : 0;
      // 高转持续排气时偶尔冒一点烟
      if (norm > 0.55 && Math.random() < delta * 6 * (engineLoad + popSmoke)) {
        emitSmoke(1, 0.5 + popSmoke * 0.6);
      }
    } else {
      flameMeshes.forEach(({ mesh }) => { mesh.visible = false; });
      flameBalls.forEach((ball) => { ball.visible = false; });
      heatMaterial.opacity = 0;
      flameLight.intensity = 0;
    }

    if (popSmoke > 0.02 && Math.random() < delta * 22 * popSmoke) emitSmoke(1, 1.2);

    // 烟雾推进：上升 + 后飘 + 膨胀 + 淡出
    let alive = false;
    for (let i = 0; i < SMOKE_COUNT; i++) {
      const p = smokeParticles[i];
      if (p.life >= p.max) { if (smokeAlpha[i] > 0) { smokeAlpha[i] = 0; alive = true; } continue; }
      p.life += delta;
      alive = true;
      const k = p.life / p.max;
      smokePos[i * 3] += p.vx * delta;
      smokePos[i * 3 + 1] += p.vy * delta;
      smokePos[i * 3 + 2] += p.vz * delta;
      p.vy += delta * 0.18;          // 热烟上浮
      p.vz *= 1 - delta * 1.1;       // 向后速度衰减
      smokeAlpha[i] = Math.max(0, 0.34 * (1 - k) * (1 - k));
      smokeSize[i] = 1.1 + k * 3.4;
    }
    if (alive) {
      smoke.visible = exhaustGroup.visible;
      smokeGeometry.attributes.position.needsUpdate = true;
      smokeGeometry.attributes.aAlpha.needsUpdate = true;
      smokeGeometry.attributes.aSize.needsUpdate = true;
    }

    // 车身抖动：点火频率太高看不出来，折成 12~30Hz 的可见震动，幅度随负载
    if (running) {
      shakePhase += delta * (11 + norm * 19);
      const amp = Math.pow(norm, 1.4) * 0.0032 + engineLoad * 0.0009;
      shakeY = Math.sin(shakePhase * 6.283) * amp;
      shakeRoll = Math.sin(shakePhase * 4.4 + 1.1) * amp * 1.15;
      shakePitch = Math.sin(shakePhase * 5.1 + 0.4) * amp * 0.5;
    } else if (shakeY || shakeRoll) {
      shakeY = 0; shakeRoll = 0; shakePitch = 0;
    }
  }

  let shakeY = 0;
  let shakeRoll = 0;
  let shakePitch = 0;

  const explodeTargets = [];
  vehicle.children.forEach((object) => {
    if (!object.isMesh && !object.userData.isDoor && !object.name.startsWith('wheel_') && object.name !== 'steering_wheel') return;
    const original = object.position.clone();
    const part = object.userData.part || categoryForName(object.name);
    const offset = new THREE.Vector3(0, 0.28, 0);
    if (object.name.startsWith('wheel_')) offset.set(Math.sign(original.x) * 1.0, 0.24, 0);
    else if (object.userData.isDoor) offset.set(Math.sign(original.x) * 0.78, 0.38, 0.08);
    else if (object.name === 'body_shell') offset.set(0, 1.02, 0);
    else if (object.name === 'glass_shell') offset.set(0, 1.38, 0.1);
    else if (object.name === 'steering_wheel') offset.set(-0.38, 0.86, -0.16);
    else if (part === 'lights') offset.set(0, 0.3, object.name === 'lights_red' ? 0.62 : -0.62);
    else if (part === 'interior') offset.set(0, 0.62, 0.16);
    else if (part === 'carbon') offset.set(0, 0.5, 0.26);
    explodeTargets.push({ object, original, offset });
  });
  // 换挡灯跟着方向盘一起飞，否则拆解时灯条会孤零零留在座舱里
  if (shiftGroup) explodeTargets.push({
    object: shiftGroup,
    original: shiftGroup.position.clone(),
    offset: new THREE.Vector3(-0.38, 0.86, -0.16),
  });
  // 卡钳已脱离轮组，拆解时要跟对应车轮一起飞，否则会孤零零悬在原地
  staticCalipers.forEach(({ mesh, id }) => {
    const sign = id.endsWith('L') ? -1 : 1;
    explodeTargets.push({
      object: mesh,
      original: mesh.position.clone(),
      offset: new THREE.Vector3(sign * 1.0, 0.24, 0),
    });
  });

  // 逐件依次拆解：按飞散距离排个序，每个部件拿到自己的错峰起点。
  // 复位时后飞的先回（同一条曲线倒放），不用另写一套动画。
  // getState().explodeAmount 仍是全局进度，回归工具读它不受影响。
  explodeTargets.sort((a, b) => b.offset.length() - a.offset.length());
  const EXPLODE_SPAN = 0.58;        // 最晚起飞的部件在全局进度 58% 时才动
  explodeTargets.forEach((target, i) => {
    target.delay = (i / Math.max(1, explodeTargets.length - 1)) * EXPLODE_SPAN;
  });

  let exploded = false;
  let explodeAmount = 0;
  let lightsOn = false;
  let selected = null;
  let doorsOpen = { left: false, right: false };
  let caliperYellow = true;
  let boostFlashStart = 0;
  let focused = null;
  let blueprint = false;
  // P0：聚焦态的部件动作演示
  const WHEEL_AXIS = new THREE.Vector3(1, 0, 0);   // 实测轮轴沿世界 X；Group 局部 X 与世界 X 同向
  let wheelSpinGroup = null;

  // —— 观察模式材质 ——
  // 幽灵材质：聚焦时非目标部件退到背景，保留体块感而不是直接消失
  // 0.068 的亮灰在座舱里会叠成一层白雾（几十层壳体叠在镜头前）。
  // 压暗 + 降透明度后仍然是"体块感"，但不再挡住被摄体。
  const ghostMaterial = new THREE.MeshBasicMaterial({
    color: 0x2c3946, transparent: true, opacity: 0.02, depthWrite: false, side: THREE.DoubleSide,
  });
  const blueprintShell = new THREE.MeshBasicMaterial({
    color: 0x081c2c, transparent: true, opacity: 0.6, side: THREE.DoubleSide,
  });
  const blueprintShellHi = new THREE.MeshBasicMaterial({
    color: 0x16516f, transparent: true, opacity: 0.85, side: THREE.DoubleSide,
  });
  const blueprintWire = new THREE.MeshBasicMaterial({
    color: 0x5cb2ec, wireframe: true, transparent: true, opacity: 0.2, depthWrite: false,
  });
  const blueprintEdge = new THREE.LineBasicMaterial({ color: 0x9dddff, transparent: true, opacity: 0.5 });

  // —— 工程透视 X-Ray：按系统线给整车上色的半透明剖面 ——
  let xray = false;
  const xrayMats = {};
  const xrayHiMats = {};
  // 壳体薄、功能件厚：透明度本身就是信息层级——结构让路，行驶/电气才跳出来
  Object.entries(SYSTEMS).forEach(([key, system]) => {
    // 普通混合而不是加法：加法会把重叠面累加成白光，系统颜色就分不出来了
    // 车身壳体保留受光材质，否则整车是一块平色，看不出曲面与高光
    const Material = key === 'structure' ? THREE.MeshStandardMaterial : THREE.MeshBasicMaterial;
    const base = key === 'structure'
      ? { color: system.color, transparent: true, opacity: 0.2, depthWrite: false, side: THREE.FrontSide, metalness: 0.35, roughness: 0.22 }
      : { color: system.color, transparent: true, opacity: system.opacity, depthWrite: false, side: THREE.FrontSide };
    xrayMats[key] = new Material(base);
    xrayHiMats[key] = new Material({
      ...base,
      opacity: key === 'structure' ? 0.34 : Math.min(system.opacity + 0.34, 0.92),
    });
  });
  // 轮胎属于滚动面/结构层，轮毂与制动才是行驶系统：拆开才能看见里面的机械
  const systemOf = (object) => {
    if (/tire/i.test(object.name)) return 'structure';
    return PARTS[object.userData.part]?.system || 'structure';
  };
  // 加法混合会把重叠的面累积成体积亮度，正好用来表达"哪里更厚更密"
  function applyXrayHighlight() {
    if (!xray) return;
    selectable.forEach((object) => {
      const key = systemOf(object);
      object.material = object.userData.part === selected ? xrayHiMats[key] : xrayMats[key];
    });
  }

  function applyHoloHighlight() {
    if (!holo) return;
    selectable.forEach((object) => {
      object.material = object.userData.part === selected ? holoHiMat : holoMat;
    });
  }

  // —— 全息扫描：半透明体积 + 菲涅尔轮廓 + 横向扫描纹 + 周期扫描带 ——
  // 不走 MeshStandardMaterial 是因为需要的三样东西（视角相关的边缘光、世界高度的栅格纹、
  // 沿高度周期移动的亮带）都没法用现成材质参数表达。
  let holo = false;
  const holoTime = { value: 0 };
  const holoVertex = /* glsl */`
    varying vec3 vWorld;
    varying vec3 vNrm;
    varying vec3 vView;
    void main() {
      vec4 world = modelMatrix * vec4(position, 1.0);
      vWorld = world.xyz;
      vNrm = normalize(mat3(modelMatrix) * normal);
      vView = normalize(cameraPosition - world.xyz);
      gl_Position = projectionMatrix * viewMatrix * world;
    }
  `;
  const holoFragment = /* glsl */`
    uniform float uTime;
    uniform float uOpacity;
    uniform float uLines;
    uniform float uSweep;
    uniform vec3 uColor;
    uniform vec3 uRim;
    varying vec3 vWorld;
    varying vec3 vNrm;
    varying vec3 vView;
    void main() {
      float facing = clamp(abs(dot(normalize(vNrm), normalize(vView))), 0.0, 1.0);
      // 掠过即亮的边缘，是把"体积"读成全息体的关键
      float rim = pow(1.0 - facing, 2.4);
      float line = smoothstep(0.55, 1.0, fract(vWorld.y * uLines - uTime * 0.45));
      float band = exp(-pow((fract(vWorld.y * 0.22 - uTime * uSweep) - 0.5) * 7.0, 2.0));
      float alpha = uOpacity * (0.15 + rim * 0.78) + line * 0.05 + band * 0.09;
      vec3 col = mix(uColor, uRim, rim * 0.85) + uRim * band * 0.22;
      gl_FragColor = vec4(col, clamp(alpha, 0.0, 0.92));
    }
  `;
  const makeHolo = (scale = 1) => new THREE.ShaderMaterial({
    uniforms: {
      uTime: holoTime,
      uColor: { value: new THREE.Color(0x14566e) },
      uRim: { value: new THREE.Color(0x8ef6ff) },
      uOpacity: { value: TUNING.holoOpacity * scale },
      uLines: { value: TUNING.holoLines },
      uSweep: { value: TUNING.holoSweep },
    },
    vertexShader: holoVertex,
    fragmentShader: holoFragment,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const holoMat = makeHolo(1);
  const holoHiMat = makeHolo(1.75);

  // 蓝图下选中部件用更亮的体块标示，替代实体模式的自发光高亮
  function applyBlueprintHighlight() {
    if (!blueprint || !selectable) return;
    selectable.forEach((object) => {
      const current = object.material;
      if (current !== blueprintShell && current !== blueprintShellHi) return;
      object.material = object.userData.part === selected ? blueprintShellHi : blueprintShell;
    });
  }

  // —— 逐行揭示（Line Reveal）——
  // 用模板缓冲把画面沿扫描线切成上下两半：原件只在切线上方绘制，
  // 目标材质的克隆体只在下方绘制。切面是屏幕空间的一条横线，
  // 因此和 2D 光带严格共线，切面上也不会露出空腔。
  // 不用裁切平面（clippingPlanes）是因为那会给每种材质生成一套新的着色器变体，
  // 首次切换要现场编译十几套 PBR 程序，实测会卡住数秒。
  const revealMaterialCache = new Map();
  const reveal = { active: false, twins: [], masked: [], box: null, mode: 'solid' };

  // 目标材质只克隆、不改参数：同参数会命中同一个 program，不会触发重新编译
  function revealMaterial(base) {
    if (!base) return null;
    const cached = revealMaterialCache.get(base.uuid);
    if (cached) return cached;
    const material = base.clone();
    material.stencilWrite = true;
    material.stencilFunc = THREE.EqualStencilFunc;
    material.stencilRef = 1;
    material.stencilFail = THREE.KeepStencilOp;
    material.stencilZFail = THREE.KeepStencilOp;
    material.stencilZPass = THREE.KeepStencilOp;
    revealMaterialCache.set(base.uuid, material);
    return material;
  }

  function maskMaterial(material) {
    if (!material || material.userData.__revealPrev) return;
    material.userData.__revealPrev = {
      write: material.stencilWrite, func: material.stencilFunc, ref: material.stencilRef,
      fail: material.stencilFail, zfail: material.stencilZFail, zpass: material.stencilZPass,
    };
    material.stencilWrite = true;
    material.stencilFunc = THREE.NotEqualStencilFunc;
    material.stencilRef = 1;
    material.stencilFail = THREE.KeepStencilOp;
    material.stencilZFail = THREE.KeepStencilOp;
    material.stencilZPass = THREE.KeepStencilOp;
  }

  function unmaskMaterial(material) {
    const prev = material?.userData?.__revealPrev;
    if (!prev) return;
    material.stencilWrite = prev.write;
    material.stencilFunc = prev.func;
    material.stencilRef = prev.ref;
    material.stencilFail = prev.fail;
    material.stencilZFail = prev.zfail;
    material.stencilZPass = prev.zpass;
    delete material.userData.__revealPrev;
  }

  function targetMaterial(object, mode) {
    if (mode === 'holo') return object.userData.part === selected ? holoHiMat : holoMat;
    if (mode === 'blueprint') return object.userData.part === selected ? blueprintShellHi : blueprintShell;
    if (mode === 'xray') {
      const key = systemOf(object);
      return object.userData.part === selected ? xrayHiMats[key] : xrayMats[key];
    }
    return object.userData.solidMaterial || object.material;
  }

  function endReveal() {
    if (!reveal.active) return false;
    reveal.active = false;
    updateBeamVisibility();
    reveal.twins.forEach(({ twin }) => twin.parent?.remove(twin));
    reveal.twins.length = 0;
    reveal.masked.forEach(unmaskMaterial);
    reveal.masked.length = 0;
    return true;
  }

  // —— 曲面切线 ——
  // 精确解：BVH 只遍历"与水平切面相交"的三角面，逐面算出平面与三角形的交线，
  // 再把交线端点投影到屏幕、按列栅格化。比顶点采样准得多 —— 薄壳、平板、
  // 轮拱这些顶点稀疏的地方同样能切出真实轮廓，不会出现整列空缺。
  const CUT_COLS = MAX_CUT_COLS;
  const cutY = new Float32Array(CUT_COLS);
  const cutDepth = new Float32Array(CUT_COLS);
  const cutFilled = new Uint8Array(CUT_COLS);
  // 本次求解的有效列数，由调参表决定（缓冲按上限预分配，只改有效长度）
  let cutCols = 32;
  const cutPlaneWorld = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  const cutPlaneLocal = new THREE.Plane();
  const cutInverse = new THREE.Matrix4();
  const cutWorldBox = new THREE.Box3();
  const cutView = new THREE.Vector3();
  let cutScreenX = 0;
  let cutScreenY = 0;
  let cutNdcZ = 0;
  // 视口尺寸读一次就缓存：innerWidth 是布局查询，放在逐三角面的热循环里
  // 每帧会触发上万次读取，实测能把一次求解从 0.3ms 拖到 5ms 以上
  let cutW = 1;
  let cutH = 1;

  function cutProject(camera, x, y, z) {
    cutView.set(x, y, z).applyMatrix4(camera.matrixWorldInverse);
    if (cutView.z > -0.05) return false;
    cutView.applyMatrix4(camera.projectionMatrix);
    cutScreenX = (cutView.x * 0.5 + 0.5) * cutW;
    cutScreenY = (1 - cutView.y) * 0.5 * cutH;
    cutNdcZ = cutView.z;
    return true;
  }

  function cutCol(sx) {
    const col = Math.floor((sx / cutW) * cutCols);
    return col < 0 ? 0 : col >= cutCols ? cutCols - 1 : col;
  }

  function cutPush(col, y, depth) {
    if (!cutFilled[col] || depth < cutDepth[col]) {
      cutFilled[col] = 1;
      cutY[col] = y;
      cutDepth[col] = depth;
    }
  }

  // 把一条世界空间线段按屏幕列切段填入
  function cutSegment(camera, a0, a1, a2, b0, b1, b2) {
    const okA = cutProject(camera, a0, a1, a2);
    const x0 = cutScreenX; const y0 = cutScreenY; const d0 = cutNdcZ;
    const okB = cutProject(camera, b0, b1, b2);
    const x1 = cutScreenX; const y1 = cutScreenY; const d1 = cutNdcZ;
    if (!okA && !okB) return;
    if (!okA) { cutPush(cutCol(x1), y1, d1); return; }
    if (!okB) { cutPush(cutCol(x0), y0, d0); return; }
    const colA = cutCol(x0);
    const colB = cutCol(x1);
    if (colA === colB) {
      cutPush(colA, d0 <= d1 ? y0 : y1, Math.min(d0, d1));
      return;
    }
    const span = x1 - x0;
    const lo = colA < colB ? colA : colB;
    const hi = colA < colB ? colB : colA;
    for (let c = lo; c <= hi; c++) {
      const cx = ((c + 0.5) / cutCols) * cutW;
      let t = Math.abs(span) < 1e-4 ? 0 : (cx - x0) / span;
      t = t < 0 ? 0 : t > 1 ? 1 : t;
      cutPush(c, y0 + (y1 - y0) * t, d0 + (d1 - d0) * t);
    }
  }

  // 单个网格与水平面求交，把交线写进列缓冲；返回是否切到
  function cutMesh(object, camera, lineY) {
    const geometry = object.geometry;
    const bvh = geometry?.boundsTree;
    if (!bvh) return false;
    // 先用世界包围盒挡掉完全在切面同一侧的零件（轴对齐，含旋转）
    if (!geometry.boundingBox) geometry.computeBoundingBox();
    cutWorldBox.copy(geometry.boundingBox).applyMatrix4(object.matrixWorld);
    if (lineY < cutWorldBox.min.y || lineY > cutWorldBox.max.y) return false;

    cutInverse.copy(object.matrixWorld).invert();
    cutPlaneLocal.copy(cutPlaneWorld).applyMatrix4(cutInverse);
    const nx = cutPlaneLocal.normal.x;
    const ny = cutPlaneLocal.normal.y;
    const nz = cutPlaneLocal.normal.z;
    const nc = cutPlaneLocal.constant;
    const matrix = object.matrixWorld;
    const me = matrix.elements;
    let hit = 0;

    bvh.shapecast({
      intersectsBounds(box) {
        let lo = Infinity;
        let hi = -Infinity;
        for (let i = 0; i < 8; i++) {
          const d = nx * (i & 1 ? box.max.x : box.min.x)
            + ny * (i & 2 ? box.max.y : box.min.y)
            + nz * (i & 4 ? box.max.z : box.min.z) + nc;
          if (d < lo) lo = d;
          if (d > hi) hi = d;
        }
        return lo <= 0 && hi >= 0;
      },
      intersectsTriangle(triangle) {
        const a = triangle.a;
        const b = triangle.b;
        const c = triangle.c;
        const da = nx * a.x + ny * a.y + nz * a.z + nc;
        const db = nx * b.x + ny * b.y + nz * b.z + nc;
        const dc = nx * c.x + ny * c.y + nz * c.z + nc;
        const sa = da > 0 ? 1 : da < 0 ? -1 : 0;
        const sb = db > 0 ? 1 : db < 0 ? -1 : 0;
        const sc = dc > 0 ? 1 : dc < 0 ? -1 : 0;
        // 三点同侧（含共面）不产生交线
        if (sa === sb && sb === sc) return false;
        // 三条边手工展开，避免每帧上千次闭包分配
        let px = 0; let py = 0; let pz = 0; let qx = 0; let qy = 0; let qz = 0;
        let has = 0;
        if (sa !== sb) {
          const t = da / (da - db);
          const x = a.x + (b.x - a.x) * t;
          const y = a.y + (b.y - a.y) * t;
          const z = a.z + (b.z - a.z) * t;
          if (has === 0) { px = x; py = y; pz = z; has = 1; } else { qx = x; qy = y; qz = z; has = 2; }
        }
        if (sb !== sc && has < 2) {
          const t = db / (db - dc);
          const x = b.x + (c.x - b.x) * t;
          const y = b.y + (c.y - b.y) * t;
          const z = b.z + (c.z - b.z) * t;
          if (has === 0) { px = x; py = y; pz = z; has = 1; } else { qx = x; qy = y; qz = z; has = 2; }
        }
        if (sc !== sa && has < 2) {
          const t = dc / (dc - da);
          const x = c.x + (a.x - c.x) * t;
          const y = c.y + (a.y - c.y) * t;
          const z = c.z + (a.z - c.z) * t;
          if (has === 0) { px = x; py = y; pz = z; has = 1; } else { qx = x; qy = y; qz = z; has = 2; }
        }
        if (has === 0) return false;
        // 转到世界空间再投影（elements 只取一次，避免逐顶点属性查找）
        const w0x = me[0] * px + me[4] * py + me[8] * pz + me[12];
        const w0y = me[1] * px + me[5] * py + me[9] * pz + me[13];
        const w0z = me[2] * px + me[6] * py + me[10] * pz + me[14];
        if (has === 1) {
          if (cutProject(camera, w0x, w0y, w0z)) cutPush(cutCol(cutScreenX), cutScreenY, cutNdcZ);
        } else {
          const w1x = me[0] * qx + me[4] * qy + me[8] * qz + me[12];
          const w1y = me[1] * qx + me[5] * qy + me[9] * qz + me[13];
          const w1z = me[2] * qx + me[6] * qy + me[10] * qz + me[14];
          cutSegment(camera, w0x, w0y, w0z, w1x, w1y, w1z);
        }
        hit++;
        return false;
      },
    });
    return hit > 0;
  }

  // —— 兜底：BVH 还没建好时退回顶点采样（旧实现，保留可用性）——
  const revealSamples = [];

  function buildSamples() {
    revealSamples.length = 0;
    const meshes = selectable.filter((o) => o.isMesh && o.geometry?.attributes?.position);
    if (!meshes.length) return;
    let total = 0;
    meshes.forEach((m) => { total += m.geometry.attributes.position.count; });
    const stride = Math.max(6, Math.round(total / 1400));
    meshes.forEach((object) => {
      const attr = object.geometry.attributes.position;
      const step = Math.max(3, Math.round(stride / 3) * 3);
      for (let i = 0; i < attr.count; i += step) {
        revealSamples.push({ object, x: attr.getX(i), y: attr.getY(i), z: attr.getZ(i) });
      }
    });
  }

  const cutProbe = new THREE.Vector3();

  function cutProfileSamples(camera, lineY, cols) {
    if (!revealSamples.length) buildSamples();
    const best = new Array(cols).fill(null);
    for (let i = 0; i < revealSamples.length; i++) {
      const sample = revealSamples[i];
      cutProbe.set(sample.x, sample.y, sample.z).applyMatrix4(sample.object.matrixWorld);
      if (Math.abs(cutProbe.y - lineY) > 0.12) continue;
      cutProbe.project(camera);
      if (cutProbe.z < -1 || cutProbe.z > 1) continue;
      const sx = (cutProbe.x * 0.5 + 0.5) * cutW;
      const sy = (1 - cutProbe.y) * 0.5 * cutH;
      const col = Math.max(0, Math.min(cols - 1, Math.floor((sx / cutW) * cols)));
      const current = best[col];
      if (!current || cutProbe.z < current.depth) best[col] = { y: sy, depth: cutProbe.z };
    }
    return best.map((entry) => (entry ? entry.y : null));
  }

  // 返回每列切线在屏幕上的 Y（像素）；null 表示这一帧没切到车身，交给直线兜底
  function cutProfile(camera, lineY) {
    const cols = cutCols = resolveCutCols();
    const profiling = window.__FX_CURVE_PROF__;
    const started = profiling ? performance.now() : 0;
    camera.updateMatrixWorld();
    cutW = window.innerWidth;
    cutH = window.innerHeight;
    cutPlaneWorld.constant = -lineY;
    cutFilled.fill(0);
    let sliced = 0;
    let usedBVH = false;
    for (let i = 0; i < selectable.length; i++) {
      const object = selectable[i];
      if (!object.isMesh || !object.geometry) continue;
      if (!object.geometry.boundsTree) continue;
      usedBVH = true;
      if (cutMesh(object, camera, lineY)) sliced++;
    }

    let out = null;
    if (usedBVH) {
      let filledCount = 0;
      for (let c = 0; c < cols; c++) if (cutFilled[c]) filledCount++;
      // 切面完全落在车身之外（起点/终点附近）时没有交线，让调用方画直线
      if (filledCount) {
        out = new Array(cols);
        for (let c = 0; c < cols; c++) out[c] = cutFilled[c] ? cutY[c] : null;
      }
    } else {
      out = cutProfileSamples(camera, lineY, cols);
    }
    if (!out) return null;

    // 空列（车身开口、面板缝）用左右邻列插值；两端列用水平线兜底
    cutProbe.set(0, lineY, 0);
    const center = reveal.box ? reveal.box.getCenter(new THREE.Vector3()) : cutProbe;
    cutProbe.set(center.x, lineY, center.z).project(camera);
    const fallbackY = (1 - cutProbe.y) * 0.5 * cutH;
    for (let c = 0; c < cols; c++) {
      if (out[c] !== null) continue;
      let left = c - 1;
      let right = c + 1;
      while (left >= 0 && out[left] === null) left--;
      while (right < cols && out[right] === null) right++;
      if (left >= 0 && right < cols) {
        const k = (c - left) / (right - left);
        out[c] = out[left] + (out[right] - out[left]) * k;
      } else out[c] = fallbackY;
    }
    // 三点平滑，压掉三角面边界造成的锯齿；强度由调参表控制（0 = 不平滑）
    const strength = Math.max(0, Math.min(1, TUNING.smoothing));
    const smooth = out.slice();
    if (strength > 0.001) {
      for (let c = 1; c < cols - 1; c++) {
        const avg = (out[c - 1] + out[c] * 2 + out[c + 1]) * 0.25;
        smooth[c] = out[c] + (avg - out[c]) * strength;
      }
    }

    if (profiling) {
      profiling.calls += 1;
      profiling.ms += performance.now() - started;
      profiling.last = +(performance.now() - started).toFixed(2);
      profiling.sliced = sliced;
      profiling.avg = +(profiling.ms / profiling.calls).toFixed(2);
    }
    return smooth;
  }

  // 返回车身包围盒，交给场景换算屏幕区间；返回 null 表示这次切换走普通替换
  function beginReveal(mode) {
    endReveal();
    if (!selectable?.length) return null;
    const compact = matchMedia('(max-width: 800px)').matches;
    reveal.box = new THREE.Box3().setFromObject(vehicle);
    reveal.mode = mode;
    reveal.active = true;
    // 光束和尾管没有对应的模板克隆体，揭示期间留着会浮在切口上方，先收起来
    beamGroup.visible = false;
    exhaustGroup.visible = false;
    selectable.forEach((object) => {
      if (!object.isMesh || !object.geometry) return;
      // 移动端只揭示占轮廓的大件，内饰小件留给落地瞬间，省一半绘制调用
      if (compact) {
        const radius = object.geometry.boundingSphere?.radius ?? 0;
        if (radius < 0.3 && !/body|glass|door/i.test(object.name)) return;
      }
      const from = object.material;
      const to = targetMaterial(object, mode);
      if (!from || !to || to === from) return;
      maskMaterial(from);
      if (!reveal.masked.includes(from)) reveal.masked.push(from);
      // 蓝图状态下的线框与特征边是挂在原件上的子节点，不一起遮就会盖到下半身
      [object.userData.wire, object.userData.outline].forEach((child) => {
        const material = child?.material;
        if (!material) return;
        maskMaterial(material);
        if (!reveal.masked.includes(material)) reveal.masked.push(material);
      });
      const twin = new THREE.Mesh(object.geometry, revealMaterial(to));
      twin.position.copy(object.position);
      twin.quaternion.copy(object.quaternion);
      twin.scale.copy(object.scale);
      // 透视模式下壳体要最后画，否则内饰会盖到车漆外面；克隆体沿用同一套绘制顺序
      twin.renderOrder = mode === 'xray'
        ? (systemOf(object) === 'structure' ? 3 : 1)
        : mode === 'holo' ? 2 : object.renderOrder;
      twin.castShadow = false;
      twin.receiveShadow = false;
      twin.raycast = () => {};
      object.parent.add(twin);
      reveal.twins.push({ twin, source: object });
      // 蓝图目标要连线和特征边一起长出来，否则落地瞬间会凭空多一层线框
      if (mode === 'blueprint') {
        const wire = object.userData.wire;
        if (wire) {
          const clone = new THREE.Mesh(wire.geometry, revealMaterial(wire.material));
          clone.position.copy(wire.position);
          clone.quaternion.copy(wire.quaternion);
          clone.scale.copy(wire.scale);
          clone.raycast = () => {};
          twin.add(clone);
        }
        const outline = object.userData.outline;
        if (outline) {
          const line = new THREE.LineSegments(outline.geometry, revealMaterial(outline.material));
          line.position.copy(outline.position);
          line.quaternion.copy(outline.quaternion);
          line.scale.copy(outline.scale);
          line.renderOrder = 2;
          line.raycast = () => {};
          twin.add(line);
        }
      }
    });
    if (!reveal.twins.length) {
      reveal.active = false;
      return null;
    }
    return reveal.box;
  }

  // P0：单件聚焦按「对象集合」幽灵化，而不是按类别。
  // 类别入口 setFocus 保留给导演序列/旧调用；实例入口 setFocusObjects 给点击聚焦闭环。
  function applyFocus(keep, key) {
    selectable.forEach((object) => {
      if (object.userData.focusSaved) {
        object.material = object.userData.focusSaved;
        delete object.userData.focusSaved;
      }
    });
    focused = key;
    // 红色自发光在幽灵暗场里会被放大成整车泛红；聚焦改用"实体 / 幽灵"对比表达
    if (selected && materialParts.has(selected)) {
      materialParts.get(selected).forEach((material) => {
        const original = materialOriginals.get(material);
        if (material.emissive && original) material.emissive.copy(original.emissive);
        if (key) material.emissiveIntensity = original?.intensity ?? 1;
        else if (material.emissive) {
          material.emissive.set(0x5c080d);
          material.emissiveIntensity = 0.65;
        }
      });
    }
    if (!key) return null;
    let bounds = null;
    selectable.forEach((object) => {
      if (keep.has(object)) {
        if (!bounds) bounds = new THREE.Box3();
        bounds.expandByObject(object);
      } else if (!blueprint) {
        object.userData.focusSaved = object.material;
        object.material = ghostMaterial;
      }
    });
    return bounds && !bounds.isEmpty() ? bounds : null;
  }

  // 程序化锻造轮毂：替换原厂轮辋（轮胎/卡钳保留），必须在 selectable 建好之后、
  // BVH 构建之前执行；轮子进 selectable 才能跟着四态换材质。
  installHeroWheels(vehicle, selectable);

  const car = {
    group, vehicle, selectable, pickProxies, doorsSupported: doors.supported, doorDiagnostics: doors.diagnostics,
    meshCount: selectable.length,
    setPaint(color) { bodyMaterial.color.set(color); },
    cycleCalipers() {
      caliperYellow = !caliperYellow;
      caliperMaterial.color.set(caliperYellow ? 0xf0b51b : 0xc51624);
      return caliperYellow ? '竞速黄卡钳' : '竞速红卡钳';
    },
    // 兼容旧接口：布尔值走开/关，'low'/'high' 直接定档，无参则循环三档
    toggleLights(force) {
      if (typeof force === 'boolean') headlightMode = force ? 1 : 0;
      else if (force === 'low' || force === 'high') headlightMode = force === 'low' ? 1 : 2;
      else return cycleHeadlights();
      applyHeadlights();
      updateBeamVisibility();
      return headlightMode;
    },
    cycleHeadlights,
    // 体积光束 / 地面光型的氛围增益（0–2）。聚光灯不变，只改可见光柱的浓度。
    setBeamGain(gain) {
      beamGain = THREE.MathUtils.clamp(Number(gain) || 0, 0, 2);
      applyHeadlights();
      return beamGain;
    },
    beamGain: () => beamGain,
    toggleDoor(side) {
      if (!doors.supported) return false;
      return car.setDoor(side, !doorsOpen[side]);
    },
    // 聚焦动作演示需要「设为开」而不是 toggle：重复进入同一部件不该把门关回去
    setDoor(side, open) {
      if (!doors.supported) return false;
      doorsOpen[side] = Boolean(open);
      doors.pivots[side].userData.targetRotation = doorsOpen[side] ? (side === 'left' ? -1.02 : 1.02) : 0;
      return doorsOpen[side];
    },
    doorOpen: (side) => Boolean(doorsOpen[side]),
    // 单侧大灯：side = -1 / 1 / null；传 mode 可同时定档（默认沿用当前档，关灯则点亮近光）
    setHeadlightSide(side, mode) {
      headlightSide = (side === -1 || side === 1) ? side : null;
      if (mode !== undefined) headlightMode = mode;
      if (headlightSide !== null && !HEADLIGHTS[headlightMode]) headlightMode = 1;
      applyHeadlights();
      updateBeamVisibility();
      return { side: headlightSide, mode: headlightMode };
    },
    // 轮毂自转演示；卡钳已 detach 到 vehicle，会保持静止
    spinWheel(id) {
      wheelSpinGroup = id ? vehicle.getObjectByName(`wheel_${id.slice(6).toLowerCase()}`) : null;
      return Boolean(wheelSpinGroup);
    },
    // 引擎聚焦：Lexan 盖降到近乎全透，让 V8 结构成为主体
    setEngineFocus(on) {
      lexanMaterial.opacity = on ? 0.035 : 0.12;
      lexanMaterial.needsUpdate = true;
      return on;
    },
    setExploded(value) { exploded = value; },
    // 逐行揭示：begin 返回车身包围盒，切分位置由场景的模板掩膜按屏幕 Y 控制
    beginReveal,
    cutProfile,
    buildSamples,
    endReveal,
    revealActive: () => reveal.active,
    // 单件聚焦：只保留传入的实例对象集合，其余降为幽灵体块；
    // 返回目标包围盒供 Box3 兜底构图（有专属镜头时不使用）。
    setFocusObjects(objects) {
      const keep = new Set(objects || []);
      return applyFocus(keep, keep.size ? '__objects__' : null);
    },
    // 兼容旧接口：按 10 类类别聚焦（导演序列 ctx.focus / 回归工具仍走这里）
    setFocus(part) {
      const next = part || null;
      if (next === focused) return null;
      const keep = new Set(next ? selectable.filter((o) => o.userData.part === next) : []);
      return applyFocus(keep, next);
    },
    // 实例 ID → 参与聚焦的真实网格（拾取代理不在此列）
    partObjects(id) {
      // 用 traverse 而不是 children：程序化轮毂是「组 → 子组 → 网格」三层，
      // 只取直接子网格会让新轮毂在聚焦时被幽灵化。
      const meshes = (node) => {
        const list = [];
        node?.traverse((o) => { if (o.isMesh && selectable.includes(o)) list.push(o); });
        return list;
      };
      if (id.startsWith('wheel.')) {
        const list = meshes(vehicle.getObjectByName(`wheel_${id.slice(6).toLowerCase()}`));
        staticCalipers.filter((c) => c.id === id).forEach((c) => {
          if (selectable.includes(c.mesh)) list.push(c.mesh);
        });
        return list;
      }
      if (id.startsWith('door.')) return meshes(vehicle.getObjectByName(`${id.slice(5)}_door`));
      if (id === 'engine.cover' || id === 'engine.bay') {
        const cover = vehicle.getObjectByName('engine_cover');
        const bay = vehicle.getObjectByName('__engine_bay');
        return [...(cover && selectable.includes(cover) ? [cover] : []), ...meshes(bay)];
      }
      if (id === 'steering.wheel') return meshes(vehicle.getObjectByName('steering_wheel'));
      if (id === 'diffuser.rear') return selectable.filter((o) => o.userData.part === 'trim');
      if (id.startsWith('headlight.')) return selectable.filter((o) => o.userData.part === 'lights' && o.name !== 'lights_red');
      return selectable.filter((o) => o.userData.part === partCategory(id));
    },
    // 工程蓝图：材质换成深蓝体块 + 线框叠加，车身与舱盖额外生成特征边
    setBlueprint(on) {
      const value = Boolean(on);
      if (value === blueprint) return blueprint;
      blueprint = value;
      if (value) {
        selectable.forEach((object) => {
          if (!object.userData.solidMaterial) object.userData.solidMaterial = object.material;
          object.material = blueprintShell;
          if (!object.userData.wire) {
            const wire = new THREE.Mesh(object.geometry, blueprintWire);
            wire.name = '__bp_wire';
            wire.raycast = () => {};
            wire.scale.setScalar(1.0016);
            object.add(wire);
            object.userData.wire = wire;
          }
          object.userData.wire.visible = true;
        });
        ['body_shell', 'glass_shell'].forEach((name) => {
          const mesh = vehicle.getObjectByName(name);
          if (!mesh) return;
          if (!mesh.userData.outline) {
            const outline = new THREE.LineSegments(new THREE.EdgesGeometry(mesh.geometry, 34), blueprintEdge);
            outline.name = '__bp_outline';
            outline.raycast = () => {};
            outline.renderOrder = 2;
            mesh.add(outline);
            mesh.userData.outline = outline;
          }
          mesh.userData.outline.visible = true;
        });
        applyBlueprintHighlight();
      } else {
        selectable.forEach((object) => {
          if (object.userData.solidMaterial) {
            object.material = object.userData.solidMaterial;
            delete object.userData.solidMaterial;
          }
          if (object.userData.wire) object.userData.wire.visible = false;
        });
        ['body_shell', 'glass_shell'].forEach((name) => {
          const mesh = vehicle.getObjectByName(name);
          if (mesh?.userData.outline) mesh.userData.outline.visible = false;
        });
      }
      updateBeamVisibility();
      return blueprint;
    },
    // 全息扫描：整车上全息材质，关闭投影（全息体不该投实影）
    setHolo(on) {
      const value = Boolean(on);
      if (value === holo) return holo;
      holo = value;
      if (value) {
        selectable.forEach((object) => {
          if (!object.userData.solidMaterial) object.userData.solidMaterial = object.material;
          object.userData.solidCastShadow = object.castShadow;
          object.castShadow = false;
          object.material = object.userData.part === selected ? holoHiMat : holoMat;
          object.renderOrder = 2;
        });
      } else {
        selectable.forEach((object) => {
          if (object.userData.solidMaterial) {
            object.material = object.userData.solidMaterial;
            delete object.userData.solidMaterial;
          }
          if (object.userData.solidCastShadow !== undefined) {
            object.castShadow = object.userData.solidCastShadow;
            delete object.userData.solidCastShadow;
          }
          object.renderOrder = 0;
        });
      }
      updateBeamVisibility();
      return holo;
    },
    // 工程透视：按系统上色的半透明剖面，选中项加亮
    setXray(on) {
      const value = Boolean(on);
      if (value === xray) return xray;
      xray = value;
      if (value) {
        selectable.forEach((object) => {
          if (!object.userData.solidMaterial) object.userData.solidMaterial = object.material;
          const system = systemOf(object);
          object.material = xrayMats[system];
          // 全部关闭深度写入后，绘制顺序决定遮挡：壳体必须最后画，否则内饰会盖到车漆外面
          object.renderOrder = system === 'structure' ? 3 : 1;
        });
        applyXrayHighlight();
      } else {
        selectable.forEach((object) => {
          if (object.userData.solidMaterial) {
            object.material = object.userData.solidMaterial;
            delete object.userData.solidMaterial;
          }
          object.renderOrder = 0;
        });
      }
      updateBeamVisibility();
      return xray;
    },
    selectPart(part) {
      if (selected && materialParts.has(selected)) materialParts.get(selected).forEach((material) => {
        const original = materialOriginals.get(material);
        if (material.emissive && original) material.emissive.copy(original.emissive);
        const hlPreset = HEADLIGHTS[headlightMode];
        material.emissiveIntensity = selected === 'lights'
          ? (material === headlightMaterial
            ? (hlPreset ? hlPreset.emissive : 0.04)
            : (hlPreset ? hlPreset.tail : 0.07))
          : (original?.intensity ?? 1);
      });
      selected = part;
      if (part && materialParts.has(part)) materialParts.get(part).forEach((material) => {
        if (material.emissive) {
          material.emissive.set(0x5c080d);
          material.emissiveIntensity = 0.65;
        }
      });
      applyBlueprintHighlight();
      applyXrayHighlight();
      applyHoloHighlight();
      return PARTS[part];
    },
    update(delta, camera) {
      orientBeams(camera);
      updateGlare(camera);
      updateExhaust(delta, camera);
      // 全息纹路与扫描带统一走一个时间轴；
      // 揭示期的克隆材质是 clone() 出来的独立 uniform，必须同步，否则切换那一秒纹路是冻住的
      if (holo) {
        holoTime.value += delta;
        revealMaterialCache.forEach((material) => {
          if (material.uniforms?.uTime) material.uniforms.uTime.value = holoTime.value;
        });
      }
      // 全局进度走 damp，各部件再按 delay 映射到自己的局部曲线；
      // 两端做吸附，否则渐近永远差一点点，部件停不到精确位置。
      explodeAmount = THREE.MathUtils.damp(explodeAmount, exploded ? 1 : 0, 3.0, delta);
      if (exploded && explodeAmount > 0.9994) explodeAmount = 1;
      if (!exploded && explodeAmount < 0.0006) explodeAmount = 0;
      explodeTargets.forEach(({ object, original, offset, delay }) => {
        const local = THREE.MathUtils.clamp((explodeAmount - delay) / (1 - delay), 0, 1);
        const eased = local * local * (3 - 2 * local);      // smoothstep，避免起步顿一下
        object.position.copy(original).addScaledVector(offset, eased);
      });
      Object.entries(doors.pivots).forEach(([side, pivot]) => {
        pivot.rotation.y = THREE.MathUtils.damp(pivot.rotation.y, pivot.userData.targetRotation, 5, delta);
      });
      // P0：轮毂绕自身轴缓慢自转，卡钳（已挂回 vehicle）静止不跟转
      if (wheelSpinGroup) wheelSpinGroup.rotateOnAxis(WHEEL_AXIS, delta * 0.55);
      // 揭示期间克隆体要跟着原件走：拆解、开门、BOOST 不能掉队
      if (reveal.active) {
        reveal.twins.forEach(({ twin, source }) => {
          twin.position.copy(source.position);
          twin.quaternion.copy(source.quaternion);
          twin.scale.copy(source.scale);
        });
      }

      if (boostFlashStart) {
        const t = (performance.now() - boostFlashStart) / 1000;
        if (t > 1.2) {
          boostFlashStart = 0;
          applyHeadlights();          // 按当前档位还原，不能写死近光
          group.position.y = 0;
          group.rotation.z = 0;
        } else {
          // 三次衰减爆闪，与音爆同步
          const flicker = Math.exp(-t * 2.8) * (0.55 + 0.45 * Math.cos(t * 32));
          headlightMaterial.emissiveIntensity = 0.04 + 10 * flicker;
          tailMaterial.emissiveIntensity = 0.07 + 6 * flicker;
          beams.forEach((light) => { light.intensity = 120 * flicker; });
          // 悬挂压缩回弹 + 扭矩侧倾
          group.position.y = -0.024 * Math.exp(-t * 4) * Math.cos(t * 13);
          group.rotation.z = 0.007 * Math.exp(-t * 5) * Math.sin(t * 17);
        }
      } else {
        // BOOST 期间由上面接管；其余时候车身抖动由转速驱动
        group.position.y = shakeY;
        group.rotation.z = shakeRoll;
        group.rotation.x = shakePitch;
      }
    },
    // 引擎状态由 main.js 每帧喂入：rpm 驱动火焰长度与抖动幅度，load 驱动喷油量
    setEngine(rpm, throttle, phase, limiter) {
      engineRpm = rpm;
      engineLoad = throttle;
      enginePhase = phase;
      // 方向盘换挡灯：1000rpm 起逐格点亮，绿→黄→红；断油限速器时全红闪烁
      const norm = phase === 'running'
        ? THREE.MathUtils.clamp((rpm - 1000) / 7000, 0, 1) : 0;
      const lit = Math.round(norm * SHIFT_LED_COUNT);
      const flash = Boolean(limiter) && (performance.now() % 150 < 75);
      for (let i = 0; i < SHIFT_LED_COUNT; i++) {
        const material = shiftLedMats[i];
        if (flash) {
          material.color.setHex(0xff2626);
          material.opacity = 1;
        } else if (i < lit) {
          material.color.setHex(i < 3 ? 0x3dff88 : i < 6 ? 0xffcf3a : 0xff3b30);
          material.opacity = 0.96;
        } else {
          material.color.setHex(0x101a14);
          material.opacity = 0.7;
        }
      }
    },
    // 着车瞬间：尾管先暗燃一下，再随转速升起火焰；尾灯同时亮一记
    ignitionFlash() {
      igniteGlow = 1;
      popFlash = 0.85;
      popSmoke = 0.9;
      emitSmoke(10, 1.5);
    },
    // 松油回火：火焰与烟雾脉冲一次，与音频的爆音对齐
    overrunFlash(strength = 1) {
      popFlash = Math.max(popFlash, 0.5 + 0.5 * Math.min(1, strength));
      popSmoke = Math.max(popSmoke, 0.55 + 0.45 * Math.min(1, strength));
      emitSmoke(6, 1.1);
    },
    // 起动机阶段的尾气：轻微白烟，让"在转但没着"有视觉
    crankingSmoke() {
      emitSmoke(2, 0.5);
    },
    boostFlash() {
      boostFlashStart = performance.now();
    },
    getState() {
      const hl = HEADLIGHTS[headlightMode];
      return {
        exploded, explodeAmount, lightsOn,
        headlightMode,
        headlightLabel: hl ? hl.label : '关闭',
        headlightTag: hl ? hl.tag : 'OFF',
        doorsOpen: { ...doorsOpen }, selected,
        paint: `#${bodyMaterial.color.getHexString()}`, caliperYellow, focused, blueprint, xray, holo,
      };
    },
    dispose() { draco.dispose(); },
  };
  return car;
}
