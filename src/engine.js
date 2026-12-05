// ISOLATE / 单件研究台 —— 程序化 4.5L V8 剖解模型 + 制图台
//
// 参考：Ferrari 458「Airflow Anatomy」工程海报（深蓝制图 + 01–05 分层编号 + 规格表）
//      与 F136 FB 引擎实拍（双红色 plenum 带 FERRARI 字样、中央盾徽、
//      镀铬排气弯管、红色气门室盖、黑色点火线圈）。
//
// 几何在 engine-body.js（F154 CG 双涡轮 V8），材质在 engine-materials.js。
// 二者与整车 Lexan 舱下引擎共用，保证「车间里拆开的那台」和「盖板下看到的那台」是同一台。
//
// 坐标：引擎局部坐标，曲轴沿 Z，V 型开口朝 +Y；
// 世界摆放由 scene.js 的 studyShot 机位决定（不放回车里，附精确复原）。

import * as THREE from 'three';
import { numberSprite } from './study-kit.js';
import { createEngineMaterials, setEngineHeat, engineHeat } from './engine-materials.js';
import { LAYER_DEFS, buildEngine } from './engine-body.js';

// —————————————————— 贴图 ——————————————————
// textTexture / badgeTexture 已抽到 study-kit.js，与轮毂剖解台共用。

// 制图台面：极坐标网格 + 刻度 + 十字准线，全部画在一张 canvas 上（单 draw call）
function deckTexture() {
  const S = 1024;
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const g = c.getContext('2d');
  const cx = S / 2, cy = S / 2, R = S / 2;
  const grad = g.createRadialGradient(cx, cy, R * 0.05, cx, cy, R);
  grad.addColorStop(0, '#0d1e2b');
  grad.addColorStop(0.62, '#091620');
  grad.addColorStop(1, '#050c13');
  g.fillStyle = grad;
  g.fillRect(0, 0, S, S);

  // 同心圆
  [0.16, 0.28, 0.40, 0.52, 0.64, 0.76, 0.88, 0.965].forEach((r, i) => {
    g.beginPath();
    g.arc(cx, cy, R * r, 0, Math.PI * 2);
    g.strokeStyle = i % 2 ? 'rgba(78,158,196,.20)' : 'rgba(78,158,196,.34)';
    g.lineWidth = i === 7 ? 2.4 : 1;
    g.stroke();
  });
  // 放射线
  for (let i = 0; i < 36; i++) {
    const a = (i / 36) * Math.PI * 2;
    g.beginPath();
    g.moveTo(cx + Math.cos(a) * R * 0.16, cy + Math.sin(a) * R * 0.16);
    g.lineTo(cx + Math.cos(a) * R * 0.88, cy + Math.sin(a) * R * 0.88);
    g.strokeStyle = 'rgba(70,146,182,.16)';
    g.lineWidth = 1;
    g.stroke();
  }
  // 外圈刻度
  for (let i = 0; i < 180; i++) {
    const a = (i / 180) * Math.PI * 2;
    const long = i % 15 === 0;
    const r1 = R * 0.90;
    const r2 = R * (long ? 0.955 : 0.935);
    g.beginPath();
    g.moveTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1);
    g.lineTo(cx + Math.cos(a) * r2, cy + Math.sin(a) * r2);
    g.strokeStyle = long ? 'rgba(110,205,240,.62)' : 'rgba(88,170,205,.26)';
    g.lineWidth = long ? 2 : 1;
    g.stroke();
  }
  // 方位角数字
  g.fillStyle = 'rgba(126,206,238,.55)';
  g.font = '500 18px "Barlow Condensed", sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2 - Math.PI / 2;
    g.fillText(String(i * 30).padStart(3, '0'), cx + Math.cos(a) * R * 0.815, cy + Math.sin(a) * R * 0.815);
  }
  // 中心十字 + 内圈
  g.strokeStyle = 'rgba(214,60,48,.75)';
  g.lineWidth = 2;
  g.beginPath();
  g.arc(cx, cy, R * 0.085, 0, Math.PI * 2);
  g.stroke();
  g.beginPath();
  g.moveTo(cx - R * 0.11, cy); g.lineTo(cx + R * 0.11, cy);
  g.moveTo(cx, cy - R * 0.11); g.lineTo(cx, cy + R * 0.11);
  g.stroke();

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

// —————————————————— 制图台 ——————————————————
function buildDeck() {
  const deck = new THREE.Group();
  deck.name = '__iso_deck';
  const tex = deckTexture();
  const top = new THREE.MeshStandardMaterial({
    map: tex, color: 0xffffff, metalness: 0.42, roughness: 0.55,
    emissive: 0x0a2334, emissiveIntensity: 0.55,
  });
  const edge = new THREE.MeshStandardMaterial({ color: 0x0a1a26, metalness: 0.9, roughness: 0.35 });
  const disc = new THREE.Mesh(new THREE.CylinderGeometry(2.30, 2.34, 0.05, 96), [edge, top, edge]);
  disc.position.y = 0.0;
  disc.receiveShadow = false;
  deck.add(disc);

  // 外缘金属环 + 两圈发光环（加法混合，不写深度）
  const rim = new THREE.Mesh(new THREE.TorusGeometry(2.31, 0.014, 6, 96), new THREE.MeshBasicMaterial({
    color: 0x5ec8f0, transparent: true, opacity: 0.5, blending: THREE.AdditiveBlending, depthWrite: false,
  }));
  rim.rotation.x = -Math.PI / 2;
  rim.position.y = 0.028;
  deck.add(rim);

  const glow = new THREE.Mesh(new THREE.RingGeometry(0.66, 0.70, 96), new THREE.MeshBasicMaterial({
    color: 0xd8393f, transparent: true, opacity: 0.42, side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending, depthWrite: false,
  }));
  glow.rotation.x = -Math.PI / 2;
  glow.position.y = 0.029;
  deck.add(glow);

  const glow2 = new THREE.Mesh(new THREE.RingGeometry(1.92, 1.955, 96), new THREE.MeshBasicMaterial({
    color: 0x4fb6de, transparent: true, opacity: 0.30, side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending, depthWrite: false,
  }));
  glow2.rotation.x = -Math.PI / 2;
  glow2.position.y = 0.029;
  deck.add(glow2);

  // 悬浮力场：把引擎「托」在台面上方 0.3m，否则会像断了线飘在空中
  const lift = new THREE.Mesh(
    new THREE.CylinderGeometry(0.50, 0.92, 0.46, 48, 1, true),
    new THREE.MeshBasicMaterial({
      color: 0x4fb6de, transparent: true, opacity: 0.075, side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending, depthWrite: false,
    })
  );
  lift.position.y = 0.245;
  deck.add(lift);

  const liftRing = new THREE.Mesh(new THREE.RingGeometry(0.86, 0.94, 72), new THREE.MeshBasicMaterial({
    color: 0x6fd0f2, transparent: true, opacity: 0.22, side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending, depthWrite: false,
  }));
  liftRing.rotation.x = -Math.PI / 2;
  liftRing.position.y = 0.032;
  deck.add(liftRing);
  return deck;
}

// —————————————————— 对外接口 ——————————————————
export function createEngineStudy() {
  const mats = createEngineMaterials();
  const { root: body, layers } = buildEngine(mats);
  const root = new THREE.Group();
  root.name = '__engine_study';
  root.add(body);
  root.visible = false;

  const deck = buildDeck();
  deck.visible = false;

  // 编号 Sprite：每层一个，提示 01–05 的对应关系
  const badges = {};
  // 编号贴在各层外侧，跟着层一起飞；depthTest 关掉 → 制图标注永远压在最上层
  const badgePos = {
    block: [0, -0.42, 0.50],
    head: [0.58, 0.42, 0.06],
    intake: [-0.56, 0.60, -0.18],
    exhaust: [0.52, -0.26, 0.34],
    accessory: [-0.54, -0.52, -0.16],
  };
  LAYER_DEFS.forEach((def) => {
    const sprite = numberSprite(def.index);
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
    mode: 'closed',        // closed | all | layer
    focus: null,           // 单层模式下的 layer id
    progress: Object.fromEntries(LAYER_DEFS.map((d) => [d.id, 0])),
    target: Object.fromEntries(LAYER_DEFS.map((d) => [d.id, 0])),
  };

  // 记录进入前的父级与局部矩阵，退出时原样写回 → 「精确复原」
  let home = null;
  let ghosted = new Set();

  function applyGhost(on, onlyKeep = null) {
    if (on) {
      LAYER_DEFS.forEach((def) => {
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
    LAYER_DEFS.forEach((def) => {
      if (state.mode === 'closed') state.target[def.id] = 0;
      else if (state.mode === 'all') state.target[def.id] = 1;
      else state.target[def.id] = def.id === state.focus ? 1 : 0.14;
    });
  }

  const api = {
    root, deck, layers, defs: LAYER_DEFS,
    // 热态：0 冷机 / 1 满负荷，驱动排气歧管与涡轮的自发光
    setHeat: (v) => setEngineHeat(v),
    heat: () => engineHeat(),
    get mode() { return state.mode; },
    get focus() { return state.focus; },
    get mounted() { return Boolean(home); },
    get progress() { return { ...state.progress }; },

    // 进入研究台：从 vault 取出，记下原位；位置/朝向由 scene 摆放
    mount() {
      root.visible = true;
      deck.visible = true;
      LAYER_DEFS.forEach((def) => { badges[def.id].visible = true; });
      if (!home) home = { parent: root.parent, matrix: root.matrix.clone() };
      state.mode = 'closed';
      state.focus = null;
      applyGhost(false);
      refreshTargets();
      LAYER_DEFS.forEach((def) => { state.progress[def.id] = 0; });
      LAYER_DEFS.forEach((def) => { layers[def.id].position.set(0, 0, 0); });
      return true;
    },
    unmount() {
      // 先合拢再离场，避免下次进来看到半拆状态
      LAYER_DEFS.forEach((def) => {
        state.progress[def.id] = 0;
        state.target[def.id] = 0;
        layers[def.id].position.set(0, 0, 0);
      });
      applyGhost(false);
      state.mode = 'closed';
      state.focus = null;
      root.visible = false;
      deck.visible = false;
      LAYER_DEFS.forEach((def) => { badges[def.id].visible = false; });
      if (home) {
        // 精确复原：回到原父级与原局部矩阵，不保留研究台的任何位移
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
    // 单层：传 null 或重复传当前层 → 合拢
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
    setBadgeVisible(on) {
      LAYER_DEFS.forEach((def) => { badges[def.id].visible = Boolean(on); });
    },
    update(dt) {
      const k = 1 - Math.exp(-dt * 7);
      LAYER_DEFS.forEach((def) => {
        const goal = state.target[def.id];
        state.progress[def.id] += (goal - state.progress[def.id]) * k;
        const p = state.progress[def.id];
        layers[def.id].position.set(def.dir.x * p * def.dist, def.dir.y * p * def.dist, def.dir.z * p * def.dist);
        // 编号跟着层走，单层模式下未选中的编号淡出
        const badge = badges[def.id];
        if (badge) {
          badge.position.set(
            badgePos[def.id][0] + def.dir.x * p * def.dist * 0.6,
            badgePos[def.id][1] + def.dir.y * p * def.dist * 0.6,
            badgePos[def.id][2] + def.dir.z * p * def.dist * 0.6
          );
          const dim = state.mode === 'layer' && def.id !== state.focus ? 0.28 : 0.92;
          badge.material.opacity += (dim - badge.material.opacity) * k;
        }
      });
    },
    dispose() {
      root.traverse((o) => { if (o.isMesh) { o.geometry?.dispose?.(); } });
      Object.values(mats).forEach((m) => m.dispose());
      ghost.dispose();
    },
  };
  return api;
}

// —————————————————— 面板数据 ——————————————————
// 研究台面板是数据驱动的：引擎与轮毂各给一份，ui.js 负责渲染。
export const ENGINE_PANEL = {
  kicker: 'ISO-01 / COMPONENT STUDY',
  title: 'V8 双涡轮动力总成',
  accent: '剖解台',
  sub: 'F8 TRIBUTO · 3.9 L 90° V8 · TWIN-TURBO',
  layers: LAYER_DEFS,
  // 对齐 F8 TRIBUTO 的 F154 CG：整车参数面板早就是 720 CV / 770 Nm / 3902 cc，
  // 研究台却还写着 458 的 4.5 L NA，两处对不上。
  specs: [
    ['Engine', '3.9 L Twin-Turbo V8', 'F154 CG'],
    ['Layout', '90° V8 · 32v DOHC', ''],
    ['Max power', '720 CV', '@ 8000 rpm'],
    ['Max torque', '770 Nm', '@ 3250 rpm'],
    ['Compression', '9.6 : 1', ''],
    ['Induction', 'Twin-scroll turbo', ''],
    ['Lubrication', 'Dry sump', ''],
  ],
  foot: { label: 'REDLINE', value: '8000', unit: 'RPM' },
  bars: [
    { label: 'TOP SPEED', value: '340', unit: 'km/h' },
    { label: '0–100 KM/H', value: '2.9', unit: 's' },
    { label: 'DISPLACEMENT', value: '3902', unit: 'cc' },
    { label: 'MAX POWER', value: '720', unit: 'CV' },
    { label: 'MAX TORQUE', value: '770', unit: 'Nm' },
    { label: 'COMPRESSION', value: '9.6', unit: ':1' },
  ],
  tip: '拖动旋转 · 滚轮缩放 · 1–5 切换总成',
  closed: { name: '整机合拢', note: '点击左侧总成或按 1–5，逐层抽出后对照制图台刻度' },
  all: { name: '五层全展开', note: '缸体 / 缸盖 / 进气 / 排气 / 附件沿各自轴向分离，编号与台面刻度对应' },
};
