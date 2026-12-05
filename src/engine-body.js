// 程序化 F154 CG 双涡轮 V8 —— 纯几何，不含材质定义（材质见 engine-materials.js）
//
// 这一版的目标不是「更多零件」，而是图 3 那种机械密度 + 热态暴力感：
//   · 两颗涡轮挂在缸体外侧下方，蜗壳、压气机壳、叶片、废气门执行器齐全
//   · 8 根等长排气歧管汇入涡轮，管身走回火色渐变
//   · 中冷管、机油供回、冷却水、真空管四套管路各走各的路径
//   · 冲孔热盾、法兰螺栓、线束、F154 CG 铭牌
//
// 性能：同层同材质合并成一个 mesh（mergeGeometries），draw call 从 ~100 降到 ~30。
// 分层拆解只移动 group，合并不影响；幽灵化是整层换材质，也不受影响。

import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { textTexture } from './study-kit.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z);
const ONE = new THREE.Vector3(1, 1, 1);

// 五个总成：block / head / intake / exhaust / accessory。
// 位移方向按「前后错开」排：进气往车头飞、排气往车尾飞、附件前下、缸盖只是抬起。
export const LAYER_DEFS = [
  { id: 'block', index: '01', name: '缸体总成', en: 'BLOCK / CRANKCASE', dir: V(0, 0, 0), dist: 0, note: '90° V 型铝缸体，曲轴、干式油底壳与加强筋' },
  { id: 'head', index: '02', name: '缸盖总成', en: 'CYLINDER HEADS', dir: V(0.28, 1, 0.10), dist: 0.23, note: '两侧缸盖、红色气门室盖、点火线圈与火花塞' },
  { id: 'intake', index: '03', name: '进气系统', en: 'INDUCTION / PLENUM', dir: V(-0.38, 0.92, -0.26), dist: 0.38, note: '双 plenum、8 根等长歧管、双节气门与中冷管路' },
  { id: 'exhaust', index: '04', name: '排气与增压', en: 'TWIN-TURBO / HEADERS', dir: V(0.62, -0.22, 0.52), dist: 0.32, note: '8 根回火色歧管、双涡管涡轮、废气门与三元催化' },
  { id: 'accessory', index: '05', name: '附件与正时', en: 'TIMING / ACCESSORY', dir: V(-0.75, -0.48, 0.10), dist: 0.30, note: '正时罩、皮带轮系、发电机、干式油底壳油箱与飞轮' },
];

export function buildEngine(mats) {
  const root = new THREE.Group();
  root.name = '__engine_study_body';
  const layers = {};
  LAYER_DEFS.forEach((def) => {
    const group = new THREE.Group();
    group.name = `__iso_${def.id}`;
    group.userData.layer = def.id;
    layers[def.id] = group;
    root.add(group);
  });

  // —————— 收集器：按「层 + 材质」合并 ——————
  const bin = new Map();
  const _p = new THREE.Vector3();
  const _q = new THREE.Quaternion();
  const _s = new THREE.Vector3();
  const _e = new THREE.Euler();
  const _m = new THREE.Matrix4();

  function put(layer, geo, mat, pos = [0, 0, 0], rot = [0, 0, 0], parent = null) {
    const key = `${layer}|${mat.uuid}`;
    let b = bin.get(key);
    if (!b) { b = { layer, mat, geos: [] }; bin.set(key, b); }
    const g = geo.clone();
    _e.set(rot[0], rot[1], rot[2]);
    _q.setFromEuler(_e);
    _m.compose(_p.set(pos[0], pos[1], pos[2]), _q, _s.copy(ONE));
    if (parent) _m.premultiply(parent);
    g.applyMatrix4(_m);
    b.geos.push(g);
    return g;
  }

  // 独立 mesh：只有带贴图的文字/铭牌需要。
  // 朝向用几何旋转而不是 mesh.rotation —— Euler 顺序一变文字就贴错面。
  //   flatX  平放，文字沿 +X（俯视从左往右读）
  //   flatZ  平放，文字沿 -Z（俯视从车头往车尾读）
  //   sideX  竖直，法线朝 +X（贴在缸体右侧）
  function plate(layer, w, h, texture, pos, mode = 'flatZ') {
    const geo = new THREE.PlaneGeometry(w, h);
    if (mode === 'flatX') geo.rotateX(-Math.PI / 2);
    else if (mode === 'flatZ') { geo.rotateX(-Math.PI / 2); geo.rotateY(Math.PI / 2); }
    else if (mode === 'sideX') geo.rotateY(Math.PI / 2);
    const mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({
      map: texture, transparent: true, depthWrite: false, toneMapped: false, opacity: 0.94,
    }));
    mesh.position.set(...pos);
    mesh.renderOrder = 2;
    layers[layer].add(mesh);
    return mesh;
  }

  const rbox = (w, h, d, r = 0.02, seg = 3) => new RoundedBoxGeometry(w, h, d, seg, r);
  const tube = (points, radius, seg = 24, radial = 8) => new THREE.TubeGeometry(
    new THREE.CatmullRomCurve3(points.map((p) => V(...p))), seg, radius, radial, false
  );
  const cylZ = (r1, r2, len, seg = 20) => {
    const g = new THREE.CylinderGeometry(r1, r2, len, seg);
    g.rotateX(Math.PI / 2);
    return g;
  };
  const cylX = (r1, r2, len, seg = 20) => {
    const g = new THREE.CylinderGeometry(r1, r2, len, seg);
    g.rotateZ(Math.PI / 2);
    return g;
  };
  const ringYZ = (r, t, seg = 24) => {
    const g = new THREE.TorusGeometry(r, t, 8, seg);
    g.rotateY(Math.PI / 2);          // 平面转到 YZ，轴沿 X
    return g;
  };
  const flangeX = (r, t) => cylX(r, r, t, 16);   // 轴向 X 的法兰盘

  // 两侧缸列的父变换：+45° / -45°
  const bankM = (side) => new THREE.Matrix4()
    .makeTranslation(side * 0.095, 0.015, 0)
    .multiply(new THREE.Matrix4().makeRotationZ(-side * Math.PI / 4));

  // ══════════════ 01 缸体 ══════════════
  put('block', rbox(0.36, 0.28, 0.90, 0.035, 4), mats.block, [0, -0.02, 0]);
  put('block', rbox(0.32, 0.19, 0.78, 0.028, 3), mats.block, [0, -0.235, 0.01]);
  for (let i = 0; i < 4; i += 1) {
    put('block', rbox(0.30, 0.016, 0.72, 0.006, 2), mats.aluDark, [0, -0.315 - i * 0.019, 0.01]);
  }
  [-1, 1].forEach((side) => {
    const m = bankM(side);
    // 缸体外壁 + 水套加强筋
    put('block', rbox(0.25, 0.34, 0.84, 0.022, 3), mats.block, [0, 0.175, 0], [0, 0, 0], m);
    for (let i = 0; i < 5; i += 1) {
      put('block', rbox(0.262, 0.022, 0.80, 0.008, 2), mats.aluDark, [0, 0.05 + i * 0.062, 0], [0, 0, 0], m);
    }
    // 曲轴箱通风接口
    put('block', new THREE.CylinderGeometry(0.028, 0.028, 0.06, 10), mats.dark,
      [0, 0.30, -0.40], [Math.PI / 2, 0, 0], m);
    // 发动机悬置支架（铸铝臂 + 衬套）
    put('block', rbox(0.10, 0.055, 0.13, 0.012, 2), mats.aluCast,
      [side * 0.275, -0.005, -0.02], [0, 0, side * 0.18]);
    put('block', cylX(0.036, 0.036, 0.05, 14), mats.rubber,
      [side * 0.335, -0.012, -0.02]);
  });
  put('block', cylZ(0.038, 0.038, 0.052, 16), mats.dark, [0, -0.03, -0.474]);
  // 干式油底壳机油箱（缸体右侧，带两根油管）
  put('block', rbox(0.13, 0.16, 0.26, 0.02, 3), mats.aluCast, [0.255, -0.20, -0.14]);
  put('block', cylX(0.020, 0.020, 0.05, 12), mats.anodized, [0.325, -0.15, -0.20]);
  put('block', tube([[0.325, -0.15, -0.20], [0.36, -0.08, -0.24], [0.36, 0.02, -0.30]], 0.011, 16), mats.rubber);

  // ══════════════ 02 缸盖 ══════════════
  [-1, 1].forEach((side) => {
    const m = bankM(side);
    put('head', rbox(0.265, 0.118, 0.845, 0.018, 3), mats.aluCast, [0, 0.398, 0], [0, 0, 0], m);
    // 红色皱纹漆气门室盖
    put('head', rbox(0.252, 0.098, 0.808, 0.024, 4), mats.red, [0, 0.492, 0], [0, 0, 0], m);
    [-0.055, 0.055].forEach((x) => {
      put('head', rbox(0.022, 0.012, 0.74, 0.005, 2), mats.redDark, [x, 0.532, 0], [0, 0, 0], m);
    });
    put('head', rbox(0.13, 0.010, 0.30, 0.004, 2), mats.redDark, [0, 0.533, -0.10], [0, 0, 0], m);
    // 点火线圈 + 火花塞（火花塞从盖顶露出一点陶瓷白）
    [-0.30, -0.10, 0.10, 0.30].forEach((z) => {
      put('head', new THREE.CylinderGeometry(0.033, 0.036, 0.082, 12), mats.dark, [0, 0.565, z], [0, 0, 0], m);
      put('head', new THREE.CylinderGeometry(0.020, 0.020, 0.020, 10), mats.redDark, [0, 0.610, z], [0, 0, 0], m);
      put('head', new THREE.CylinderGeometry(0.012, 0.012, 0.016, 8), mats.chrome, [0, 0.623, z], [0, 0, 0], m);
    });
    // 缸盖螺栓
    [-0.112, 0.112].forEach((x) => {
      for (let i = 0; i < 8; i += 1) {
        put('head', new THREE.CylinderGeometry(0.011, 0.011, 0.010, 8), mats.aluDark,
          [x, 0.437, -0.355 + i * 0.1015], [0, 0, 0], m);
      }
    });
    // 排气侧法兰座
    put('head', rbox(0.028, 0.10, 0.80, 0.008, 2), mats.aluDark, [side * 0.145, 0.375, 0], [0, 0, 0], m);
    // 凸轮轴端盖（前后各一，圆盘 + 中螺栓）
    [-0.435, 0.435].forEach((z) => {
      put('head', cylZ(0.048, 0.048, 0.016, 18), mats.aluMachined, [0, 0.49, z], [0, 0, 0], m);
      put('head', cylZ(0.012, 0.012, 0.022, 8), mats.chrome, [0, 0.49, z + Math.sign(z) * 0.008], [0, 0, 0], m);
    });
    // 线束：沿缸盖外侧的黑色波纹管 + 接插件
    put('head', tube([
      [side * 0.345, 0.44, -0.40],
      [side * 0.360, 0.45, -0.10],
      [side * 0.355, 0.44, 0.20],
      [side * 0.330, 0.40, 0.42],
    ], 0.012, 22), mats.rubber);
    [-0.28, 0.0, 0.28].forEach((z) => {
      put('head', rbox(0.030, 0.022, 0.045, 0.005, 2), mats.dark, [side * 0.360, 0.452, z]);
    });
  });
  // F154 CG 铭牌：贴在缸体右侧（气门室盖是 45° 斜面，平贴会埋进铸件里）
  plate('block', 0.130, 0.032, textTexture('F154 CG'), [0.182, 0.030, 0.300], 'sideX');

  // ══════════════ 03 进气 ══════════════
  // 双 plenum：F154 是铸铝长方箱（不是香肠），带三条加强筋
  [-1, 1].forEach((side) => {
    put('intake', rbox(0.150, 0.120, 0.70, 0.034, 4), mats.red, [side * 0.118, 0.316, 0.02]);
    // 端部锥形收口（朝车头 -Z）
    put('intake', cylZ(0.052, 0.038, 0.10, 18), mats.red, [side * 0.118, 0.318, -0.355]);
    // 背面加强筋
    [-0.22, 0.0, 0.22].forEach((z) => {
      put('intake', rbox(0.138, 0.010, 0.028, 0.004, 2), mats.redDark, [side * 0.118, 0.378, z]);
    });
  });
  // FERRARI 字样（平贴 plenum 顶面）
  [-1, 1].forEach((side) => {
    plate('intake', 0.40, 0.066, textTexture('FERRARI'), [side * 0.118, 0.377, 0.03], 'flatZ');
  });
  // 8 根等长进气歧管 + 喇叭口
  [-1, 1].forEach((side) => {
    [-0.30, -0.10, 0.10, 0.30].forEach((z) => {
      put('intake', tube([
        [side * 0.178, 0.318, z],
        [side * 0.272, 0.392, z],
        [side * 0.352, 0.434, z * 0.94],
        [side * 0.425, 0.410, z * 0.88],
      ], 0.030, 18), mats.aluCast);
      const horn = new THREE.CylinderGeometry(0.042, 0.032, 0.030, 12);
      horn.rotateX(Math.PI / 2);
      put('intake', horn, mats.aluCast, [side * 0.432, 0.406, z * 0.87], [0, side * 0.24, 0]);
    });
  });
  // 双节气门（F154 每侧一个）+ 电子执行器
  [-1, 1].forEach((side) => {
    put('intake', cylZ(0.058, 0.058, 0.080, 20), mats.aluMachined, [side * 0.118, 0.318, -0.438]);
    put('intake', cylZ(0.064, 0.064, 0.014, 20), mats.aluDark, [side * 0.118, 0.318, -0.482]);
    put('intake', rbox(0.058, 0.062, 0.055, 0.010, 2), mats.dark, [side * 0.118, 0.386, -0.430]);
    // 中冷管：压气机出口 → 上翻 → 沿缸盖外侧 → 节气门
    put('intake', tube([
      [side * 0.742, -0.045, 0.235],
      [side * 0.700, 0.075, 0.060],
      [side * 0.615, 0.170, -0.150],
      [side * 0.430, 0.235, -0.330],
      [side * 0.215, 0.285, -0.420],
      [side * 0.150, 0.308, -0.455],
    ], 0.040, 30), mats.aluPipe);
    // 两处硅胶接头 + 卡箍
    [[side * 0.672, 0.128, -0.060], [side * 0.300, 0.268, -0.395]].forEach((p) => {
      const dir = p[1] > 0.2 ? [0.55, 0.55, -0.62] : [0.75, 0.62, -0.22];
      put('intake', new THREE.CylinderGeometry(0.046, 0.046, 0.052, 16), mats.rubber,
        p, [dir[1] * 0.6, 0, dir[0] * 0.5]);
      put('intake', ringYZ(0.045, 0.005, 18), mats.steel, [p[0], p[1] - 0.018, p[2] + 0.014]);
    });
  });
  // V 谷中央：红色小塔 + 盾徽 + 碳纤维隔热板
  put('intake', rbox(0.098, 0.080, 0.22, 0.018, 3), mats.redDark, [0, 0.262, -0.10]);
  put('intake', rbox(0.150, 0.010, 0.34, 0.004, 2), mats.carbon, [0, 0.232, 0.18]);
  const badgeGeo = new THREE.PlaneGeometry(0.082, 0.082);
  badgeGeo.rotateX(-Math.PI / 2);
  const badge = new THREE.Mesh(badgeGeo, new THREE.MeshBasicMaterial({
    map: textTexture('SF'), transparent: true, depthWrite: false, toneMapped: false, opacity: 0.9,
  }));
  badge.position.set(0, 0.304, -0.10);
  badge.renderOrder = 2;
  layers.intake.add(badge);
  // 燃油分配管 + 8 个喷油嘴
  [-1, 1].forEach((side) => {
    put('intake', cylZ(0.019, 0.019, 0.72, 10), mats.aluDark, [side * 0.318, 0.352, 0]);
    [-0.30, -0.10, 0.10, 0.30].forEach((z) => {
      put('intake', new THREE.CylinderGeometry(0.014, 0.014, 0.055, 8), mats.dark,
        [side * 0.318, 0.385, z], [0, 0, side * 0.5]);
    });
  });
  // 进气温度/压力传感器
  put('intake', rbox(0.028, 0.022, 0.034, 0.005, 2), mats.dark, [0.118, 0.392, -0.30]);
  put('intake', cylX(0.008, 0.008, 0.030, 8), mats.anodized, [0.150, 0.392, -0.30]);

  // ══════════════ 04 排气与双涡轮 ══════════════
  [-1, 1].forEach((side) => {
    const tx = side * 0.568;          // 涡轮中心 x：挂在缸体轮廓外，3/4 视角才看得见
    const ty = -0.128;
    const tz = 0.305;
    // 8 根等长歧管：缸盖 → 外侧下方 → 涡轮入口（回火色）
    [-0.32, -0.11, 0.11, 0.32].forEach((z, i) => {
      put('exhaust', tube([
        [side * 0.400, 0.335, z],
        [side * 0.500, 0.210, z * 0.98],
        [side * 0.545, 0.030, z * 0.72 + 0.10],
        [side * 0.500, -0.090, 0.245 + i * 0.010],
        [tx + side * 0.010, ty - 0.030, tz - 0.020],
      ], 0.027, 26), mats.heat);
      // 缸盖侧法兰 + 两颗螺栓
      put('exhaust', flangeX(0.036, 0.012), mats.aluDark, [side * 0.404, 0.335, z]);
      [-0.028, 0.028].forEach((dz) => {
        put('exhaust', cylX(0.007, 0.007, 0.016, 6), mats.steel, [side * 0.412, 0.335, z + dz]);
      });
    });
    // 4-1 集束短管
    put('exhaust', cylZ(0.048, 0.042, 0.16, 16), mats.heat, [side * 0.462, -0.160, 0.330]);
    // —— 涡轮蜗壳（热端）：1.6 圈螺旋 ——
    const volute = new THREE.TorusGeometry(0.098, 0.044, 12, 32, Math.PI * 1.78);
    volute.rotateY(Math.PI / 2);
    put('exhaust', volute, mats.heat, [tx, ty, tz], [0, 0, side * 0.35]);
    // 蜗壳中心体 + 外缘环
    put('exhaust', cylX(0.052, 0.052, 0.115, 20), mats.heat, [tx, ty, tz]);
    put('exhaust', ringYZ(0.148, 0.011, 28), mats.heat, [tx + side * 0.045, ty, tz]);
    // 涡轮出口 → 三元催化
    put('exhaust', tube([
      [tx + side * 0.020, ty - 0.055, tz + 0.030],
      [side * 0.470, -0.175, 0.420],
      [side * 0.430, -0.180, 0.520],
    ], 0.038, 16), mats.heat);
    // 三元催化 + 隔热罩
    put('exhaust', rbox(0.112, 0.102, 0.200, 0.020, 3), mats.aluCast, [side * 0.398, -0.182, 0.560]);
    put('exhaust', rbox(0.128, 0.010, 0.215, 0.004, 2), mats.aluDark, [side * 0.398, -0.120, 0.560]);
    // 氧传感器（催化前）
    put('exhaust', new THREE.CylinderGeometry(0.013, 0.017, 0.055, 8), mats.copper,
      [side * 0.398, -0.108, 0.505], [0.4, 0, 0]);
    // 排气尾段（研究台截止在台面内）
    put('exhaust', tube([
      [side * 0.398, -0.182, 0.660],
      [side * 0.380, -0.160, 0.730],
    ], 0.032, 10), mats.heat);

    // —— 涡轮压气机壳（冷端）——
    put('exhaust', cylX(0.074, 0.064, 0.062, 22), mats.aluDark, [side * 0.658, ty, tz]);
    put('exhaust', ringYZ(0.050, 0.010, 24), mats.aluCast, [side * 0.690, ty, tz]);
    put('exhaust', cylX(0.044, 0.044, 0.024, 20), mats.dark, [side * 0.678, ty, tz]);
    // 压气机叶片：12 片，绕 X 轴径向排列
    for (let i = 0; i < 12; i += 1) {
      const a = (i / 12) * Math.PI * 2;
      put('exhaust', new THREE.BoxGeometry(0.006, 0.052, 0.013), mats.aluMachined,
        [side * 0.680, ty + Math.cos(a) * 0.024, tz + Math.sin(a) * 0.024],
        [a, 0.45, 0]);
    }
    // 压气机进气管：从进气口向外的橡胶弯管，朝上收口（没有它就是一个大喇叭）
    put('exhaust', tube([
      [side * 0.700, ty, tz],
      [side * 0.705, ty + 0.075, tz - 0.020],
      [side * 0.690, ty + 0.150, tz - 0.060],
    ], 0.046, 16), mats.rubber);
    put('exhaust', ringYZ(0.048, 0.008, 18), mats.steel, [side * 0.690, ty + 0.148, tz - 0.060]);
    // 压气机进气管：从进气口向外的橡胶弯管，朝上收口（没有它就是一个大喇叭）
    put('exhaust', tube([
      [side * 0.700, ty, tz],
      [side * 0.705, ty + 0.075, tz - 0.020],
      [side * 0.690, ty + 0.150, tz - 0.060],
    ], 0.046, 16), mats.rubber);
    put('exhaust', ringYZ(0.048, 0.008, 18), mats.steel, [side * 0.690, ty + 0.148, tz - 0.060]);
    // 废气门执行器（蜗壳上方的黄铜罐 + 连杆）
    put('exhaust', cylZ(0.030, 0.030, 0.062, 12), mats.anodized, [tx, ty + 0.145, tz - 0.010]);
    put('exhaust', cylZ(0.009, 0.009, 0.095, 8), mats.steel, [tx, ty + 0.100, tz + 0.020], [0.5, 0, 0]);
    // 涡轮支架：缸体 → 蜗壳下缘
    put('exhaust', rbox(0.075, 0.038, 0.10, 0.010, 2), mats.aluDark,
      [side * 0.430, -0.145, tz + 0.060], [0, 0, side * 0.42]);
    // 涡轮隔热罩：碳纤维实心罩 + 两条金属压条。
    // 冲孔铝板在深色背景里会读成「纱窗」，实心罩才有铸造件的重量感。
    put('exhaust', rbox(0.235, 0.014, 0.255, 0.008, 2), mats.carbon,
      [tx - side * 0.008, ty + 0.176, tz - 0.015], [0, 0, side * 0.10]);
    [-0.078, 0.078].forEach((dz) => {
      put('exhaust', rbox(0.243, 0.008, 0.017, 0.003, 2), mats.aluDark,
        [tx - side * 0.008, ty + 0.185, tz - 0.015 + dz], [0, 0, side * 0.10]);
    });
    // 机油供油（铜）与回油（橡胶）
    put('exhaust', tube([
      [side * 0.360, 0.060, 0.180],
      [side * 0.470, -0.020, 0.240],
      [tx, ty + 0.010, tz - 0.055],
    ], 0.008, 18), mats.copper);
    put('exhaust', tube([
      [tx, ty - 0.075, tz + 0.010],
      [side * 0.470, -0.235, 0.250],
      [side * 0.330, -0.285, 0.190],
    ], 0.016, 18), mats.rubber);
    // 冷却水管（两根）
    put('exhaust', tube([
      [side * 0.300, -0.040, 0.060],
      [side * 0.420, -0.060, 0.160],
      [tx - side * 0.030, ty - 0.050, tz - 0.040],
    ], 0.017, 16), mats.rubber);
    put('exhaust', tube([
      [side * 0.310, -0.120, 0.020],
      [side * 0.430, -0.140, 0.150],
      [tx - side * 0.035, ty - 0.100, tz + 0.020],
    ], 0.014, 16), mats.rubber);
    // 真空管：plenum → 废气门
    put('exhaust', tube([
      [side * 0.180, 0.300, -0.120],
      [side * 0.330, 0.180, 0.080],
      [tx, ty + 0.150, tz + 0.035],
    ], 0.006, 18), mats.dark);
  });

  // ══════════════ 05 附件与正时 ══════════════
  put('accessory', rbox(0.285, 0.300, 0.045, 0.022, 3), mats.aluCast, [0, 0.158, -0.458]);
  [-1, 1].forEach((side) => {
    put('accessory', cylZ(0.078, 0.078, 0.030, 18), mats.aluDark, [side * 0.083, 0.365, -0.517]);
    put('accessory', cylZ(0.030, 0.030, 0.038, 10), mats.aluMachined, [side * 0.083, 0.365, -0.536]);
  });
  put('accessory', cylZ(0.048, 0.048, 0.024, 24), mats.dark, [0, -0.03, -0.512]);
  put('accessory', cylZ(0.034, 0.034, 0.020, 20), mats.aluMachined, [0, -0.03, -0.530]);
  put('accessory', cylZ(0.040, 0.040, 0.026, 16), mats.aluDark, [0.162, 0.128, -0.512]);
  put('accessory', cylZ(0.030, 0.030, 0.024, 14), mats.aluMachined, [-0.172, 0.042, -0.512]);
  const belt = new THREE.TorusGeometry(0.048, 0.007, 6, 40);
  put('accessory', belt, mats.dark, [0, -0.03, -0.514]);
  // 发电机 + 水泵 + 空调压缩机
  put('accessory', cylX(0.062, 0.062, 0.135, 18), mats.aluCast, [-0.295, 0.075, -0.315]);
  put('accessory', cylX(0.052, 0.052, 0.020, 16), mats.dark, [-0.295, 0.075, -0.392]);
  put('accessory', cylX(0.058, 0.058, 0.110, 16), mats.aluCast, [0.285, 0.085, -0.330]);
  put('accessory', cylX(0.044, 0.044, 0.026, 14), mats.aluMachined, [0.285, 0.085, -0.395]);
  put('accessory', rbox(0.115, 0.115, 0.130, 0.016, 3), mats.dark, [0.245, -0.150, -0.335]);
  put('accessory', cylX(0.040, 0.040, 0.024, 14), mats.anodized, [0.245, -0.150, -0.410]);
  // 飞轮 + 齿圈
  put('accessory', cylZ(0.104, 0.104, 0.024, 36), mats.dark, [0, 0, 0.462]);
  put('accessory', new THREE.TorusGeometry(0.104, 0.007, 6, 44), mats.steel, [0, 0, 0.462]);
  put('accessory', cylZ(0.040, 0.040, 0.044, 14), mats.aluDark, [0, 0, 0.500]);
  // 机油滤芯 + 机油尺
  put('accessory', new THREE.CylinderGeometry(0.046, 0.046, 0.105, 16), mats.yellow, [0.235, -0.255, 0.235]);
  put('accessory', new THREE.CylinderGeometry(0.030, 0.030, 0.020, 12), mats.aluDark, [0.235, -0.192, 0.235]);
  put('accessory', new THREE.CylinderGeometry(0.008, 0.008, 0.13, 8), mats.yellow, [0.30, 0.075, -0.10], [0, 0, 0.32]);

  // —————— 合并落盘 ——————
  bin.forEach(({ layer, mat, geos }) => {
    if (!geos.length) return;
    const mixed = geos.some((g) => g.index) && geos.some((g) => !g.index);
    const list = mixed ? geos.map((g) => (g.index ? g.toNonIndexed() : g)) : geos;
    const merged = mergeGeometries(list, false);
    geos.forEach((g) => g.dispose());
    if (!merged) return;
    merged.computeBoundingSphere();
    const mesh = new THREE.Mesh(merged, mat);
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    layers[layer].add(mesh);
  });

  return { root, layers };
}
