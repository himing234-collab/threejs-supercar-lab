import './style.css';
import * as THREE from 'three';
import { createStudio } from './scene.js';
import { loadCar, PARTS } from './car.js';
import { createUI } from './ui.js';
import { createModeTransition } from './transition.js';
import { createDirector } from './director.js';
import { EngineAudio } from './audio.js';
import { installBVH, buildBVH } from './bvh.js';
import { TUNING } from './tuning.js';
import { PART_REGISTRY, CATEGORY_DEFAULT, PROXY_SPECS, resolvePartId, partInfo, partShot } from './parts.js';
import { createStudioEnvironment } from './studio-env.js';
import { SPACES, spaceOf } from './spaces.js';
import { LIGHT_MOODS, LIGHT_MOOD_ORDER } from './lighting-moods.js';
import { setEngineHeat } from './engine-materials.js';
import { createEngineStudy, ENGINE_PANEL } from './engine.js';
import { createWheelStudy, WHEEL_PANEL } from './wheel.js';
import { createCinematicDirector } from './cinema/director.js';
import { createCameraStudio } from './cinema/workbench.js';
import { SHOT_LIBRARY, partShotId, applyOverrides, loadOverrides, serializeShots } from './cinema/shots.js';
import { createHorseIntro } from './intro/horse-intro.js';

// 先把 BVH 扩展挂到 three 原型上，之后所有 raycast / 曲面切线都走加速结构
installBVH();

const QUERY = new URLSearchParams(location.search);
// 入场动画是独立入口：只有 ?intro=horse 才播，默认流程与 ?nointro 完全不受影响
const HORSE_INTRO = QUERY.get('intro') === 'horse';
const NO_INTRO = QUERY.has('nointro');
let horseIntro = null;
let horseIntroActive = false;   // 入场播放期间压住电影开场镜头
let openingPending = false;     // 入场播完时场景已就绪但当时被压住，这里记账

const $ = (selector) => document.querySelector(selector);
let studio;
let car;
let ui;
let transition;
let ready = false;
let activeView = 'front';
let director;
let cinema;                     // V2.0 电影相机导演
let currentSpace = 'showroom';  // 四空间：展厅 / 工程 / 座舱 / 风洞
let lightMood = 'gallery';      // 光照氛围：画廊 / 夜战 / 影棚 / 熔炉
let heatLevel = 0;              // 排气/涡轮热态 0–1，随转速上升
let cameraStudio;               // 相机调试台（按 C 开合）
let engineOn = false;
let gaugeProgress = 0;
let lastBoost = 0;
let focusedPart = null;        // P0：现在保存实例 partId（'wheel.FL'），不是类别
let focusSnapshot = null;      // 进入聚焦前的相机快照，供弧线反向回程
let focusLightMode = null;     // 进入聚焦前的大灯档位
// P1：ISOLATE 单件研究台
const studies = { engine: null, wheel: null };   // 两套程序化构件，首次进入时创建
let studySubject = null;                        // 'engine' | 'wheel'
let isolated = false;
let isolateSnapshot = null;    // 进入研究台前的相机快照（= 聚焦前的整车机位）
let isolateLightMode = null;
let isolateView = 'front';
let observeMode = 'solid';
let appliedMode = 'solid';
let viewBeforeFocus = 'front';
const audio = new EngineAudio();
const raycaster = new THREE.Raycaster();
const pointer = new THREE.Vector2();

// 空间标注开关：默认关，顶部特性开关里可开。标签本体由 studio.setLabels 挂在车上。
let labelsOn = false;
const LABEL_ANCHORS = [
  ['lights', '自适应大灯', 'FULL LED', 0.22, 0.0],
  ['brakes', '碳陶制动', 'CARBON CERAMIC', 0.20, 0.0],
  ['steering_wheel', '转向系统', 'STEERING', 0.20, 0.0],
  ['engine_cover', 'Lexan 引擎盖', 'POLYCARBONATE', 0.22, 0.0],
  ['interior_dark', '运动座舱', 'COCKPIT', 0.16, 0.0],
];
function buildPartLabels() {
  if (!car || !studio) return;
  const entries = LABEL_ANCHORS.map(([name, title, sub, rise, side]) => {
    const object = car.group.getObjectByName(name);
    if (!object) return null;
    // 锚点取包围盒顶 + 上浮，标签不会陷进车体里
    const box = new THREE.Box3().setFromObject(object);
    const center = box.getCenter(new THREE.Vector3());
    const anchor = new THREE.Object3D();
    anchor.position.set(center.x + side, box.max.y + rise, center.z);
    object.parent.add(anchor);
    return { object: anchor, title, sub };
  }).filter(Boolean);
  studio.setLabels(entries);
  studio.setLabelsVisible(labelsOn);
}

// —— 引擎状态机 ——
// off → cranking（起动机拖转）→ running（怠速 / 轰油门）
// 断裂点在 running 内部：转速撞到断油转速后点火被切断，掉下来再接上，形成"嗒嗒嗒"
const IDLE_RPM = 860;
// F8 Tributo 的 F154 CG 红线 8000（面板与实车一致；原来 8600 是 458 的调校）
const REDLINE_RPM = 8000;
const CUT_RPM = 7900;
const engine = { phase: 'off', rpm: 0, throttle: 0, crankT: 0, limiter: false, smokeT: 0 };

// 揭示阶段 3D 光环的颜色：与各模式的扫描线主色一致
const REVEAL_SCAN_COLOR = { solid: 0xffd9c8, blueprint: 0x5cb2ec, xray: 0xf0a72c };

function loading(percent, stage) {
  $('#loader-bar').style.width = `${percent}%`;
  $('#loader-percent').textContent = `${String(Math.round(percent)).padStart(2, '0')}%`;
  if (stage) $('#loader-stage').textContent = stage;
}

// 用户任何主动操作都让导演序列让位，避免自动运镜和手动操作互相打架
function stopTour() {
  director?.stop();
  ui?.setPressed('#tour-button', false);
}

function goToView(name, fromTour = false) {
  if (!studio) return;
  if (!fromTour) stopTour();
  if (focusedPart) exitFocus(false);
  activeView = name;
  const view = studio.setView(name);
  ui?.setView(name, view?.label);
}

// P0：点击即进入局部展示 —— 左侧目录与直接点模型共用这一条逻辑
function fallbackShot(objects) {
  const bounds = new THREE.Box3();
  objects.forEach((o) => bounds.expandByObject(o));
  if (bounds.isEmpty()) return null;
  const center = bounds.getCenter(new THREE.Vector3());
  const size = bounds.getSize(new THREE.Vector3());
  const radius = Math.max(size.length() * 0.46, 0.36);
  const dir = studio.camera.position.clone().sub(studio.controls.target).normalize();
  const vFov = THREE.MathUtils.degToRad(studio.camera.fov);
  const fitFov = Math.min(vFov, 2 * Math.atan(Math.tan(vFov * 0.5) * studio.camera.aspect));
  const distance = Math.max(radius / Math.tan(fitFov * 0.5) * 1.34, 1.4);
  const position = center.clone().addScaledVector(dir, distance);
  position.y = Math.max(position.y, center.y + radius * 0.22, 0.42);
  return { position: position.toArray(), target: center.toArray(), fovDelta: 0 };
}

// ——————————— V2.0 电影相机：被摄体包围盒 + 动作总线 ———————————
// 镜头库只写「做什么」（字符串 + 参数），真正执行在这里：
// 这样镜头定义可以整份 JSON 导出、导入、被调试台改写，而不会把业务逻辑也带出去。
// 优先用拾取代理的盒子当作"被摄体范围"：尺寸是照着零件本身量出来的，
// 而 partObjects 的集合常常横跨左右（大灯是一条贯通灯组，包围盒中心在车头正中），
// 拿它做构图会把视线拽回车心 —— 实测大灯特写的注视点被拉偏 0.8m。
const PROXY_BOX = new Map(PROXY_SPECS.map((p) => [p.id, p]));
function boxFor(subject) {
  if (!car || !subject) return null;
  if (subject === 'car') return new THREE.Box3().setFromObject(car.vehicle);
  const spec = PROXY_BOX.get(subject);
  if (spec) {
    return new THREE.Box3().setFromCenterAndSize(
      new THREE.Vector3(...spec.at),
      new THREE.Vector3(...spec.size)
    );
  }
  if (subject === 'body.shell') return new THREE.Box3().setFromObject(car.vehicle.getObjectByName('body_shell') || car.vehicle);
  const objects = car.partObjects(subject);
  if (!objects.length) return null;
  const box = new THREE.Box3();
  objects.forEach((o) => box.expandByObject(o));
  return box.isEmpty() ? null : box;
}

function runCue(action, args = {}) {
  switch (action) {
    case 'light':
      // 预设名传 null 就是回到基准布光；整个过程只改 intensity，不碰 visible
      studio?.setCinemaLight(args.preset || null, args.weight ?? 1);
      break;
    case 'headlight': {
      const side = args.side === 0 || args.side === null ? null : args.side;
      car?.setHeadlightSide(side, args.mode);
      ui?.setLights?.(car.getState());
      break;
    }
    case 'door': {
      if (!car?.doorsSupported) break;
      if (car.getState().doorsOpen[args.side] === args.open) break;
      car.setDoor(args.side, args.open);
      ui?.setPressed?.(args.side === 'left' ? '#left-door-button' : '#right-door-button', args.open);
      break;
    }
    case 'spin': car?.spinWheel(args.part || null); break;
    case 'engine':
      if (args.on && engine.phase === 'off') startEngine();
      else if (!args.on) stopEngine();
      break;
    case 'throttle': actions.setThrottle(Boolean(args.held)); break;
    case 'engineFocus': car?.setEngineFocus(Boolean(args.on)); break;
    // 演示的换态：quick=true 跳过 980ms 扫描，用于风洞收尾；
    // 蓝图保留完整扫描（quick=false），由 TourDirector 冻结机位
    case 'mode':
      if (args.mode) setMode(args.mode, { quick: Boolean(args.quick) });
      break;
    case 'explode':
      car?.setExploded(Boolean(args.on));
      ui?.setPressed?.('#explode-button', Boolean(args.on));
      break;
    case 'toast': if (args.text) ui?.toast(args.text); break;
    default: break;
  }
}

function runPartAction(partId, entry) {
  if (focusedPart !== partId) return;   // 镜头已被打断或切走，丢弃旧动作
  const side = entry.side === -1 ? 'left' : 'right';
  switch (entry.action) {
    case 'headlight':
      // 用近光做单侧演示：远光在近景里会过曝，规格也要求「避免灯具过曝」
      car.setHeadlightSide(entry.side, 1);
      ui?.setLights?.({ mode: 1, label: '近光', tag: 'LOW' });
      ui?.toast(`${entry.info.name} · 单独点亮近光`);
      break;
    case 'door':
      if (!car.doorOpen(side)) {
        car.setDoor(side, true);
        ui?.setPressed?.(`#${side}-door-button`, true);
      }
      ui?.toast(`${entry.info.name} · 开启演示`);
      break;
    case 'wheel':
      car.spinWheel(partId);
      ui?.toast(`${entry.info.name} · 轮毂转动，卡钳静止`);
      break;
    case 'engine':
      car.setEngineFocus(true);
      ui?.toast('V8 动力总成 · Lexan 舱盖已透视');
      break;
    default: break;
  }
}

function focusPart(partId, { force = false, fromTour = false } = {}) {
  if (!car || !studio || !partId) return false;
  const entry = PART_REGISTRY[partId];
  if (!entry) return false;
  // 连点同一实例 → 退出聚焦（中途可取消、可重复点击）
  if (focusedPart === partId && !force) { exitFocus(true); return false; }

  // 导演序列自己发起的聚焦不能反过来把序列停掉
  if (!fromTour) stopTour();
  const first = !focusedPart;
  // 每次进入或切换聚焦都先收掉上一轮的部件动作，避免连点不同部件时旧动作残留
  car.spinWheel(null);
  car.setEngineFocus(false);
  if (first) {
    viewBeforeFocus = activeView;
    focusSnapshot = studio.captureCamera();
    focusLightMode = car.getState().headlightMode;
  }
  car.setHeadlightSide(null, focusLightMode ?? undefined);
  car.selectPart(entry.category);
  ui?.selectPart(entry.category, partInfo(partId));
  const objects = car.partObjects(partId);
  const shotDef = SHOT_LIBRARY[partShotId(partId)];
  // 座舱类镜头不做幽灵化：镜头在车里，几十层半透明壳体叠起来就是一片白雾
  if (shotDef?.ghost === false) car.setFocusObjects([]);
  else car.setFocusObjects(objects);
  studio.setFocusLighting(true);
  focusedPart = partId;
  ui?.setFocus(true);

  // V2.0：每个零件都有专属电影镜头；镜头库里编排了动作（大灯/轮毂/车门/V8/排气）
  // 就交给 cue 总线，没有编排的（车身/玻璃/内饰）用 hero 构图 + 原来的演示动作兜底。
  const shotId = partShotId(partId);
  const box = boxFor(partId);
  studio.aimFocus(box);
  const played = cinema?.playShot(shotId, { box });
  if (!played) {
    const shot = partShot(partId) || fallbackShot(objects);
    if (shot) studio.focusShot(shot, { box, onDone: () => runPartAction(partId, entry) });
    else runPartAction(partId, entry);
  } else if (!SHOT_LIBRARY[shotId]?.cues?.length) {
    window.setTimeout(() => runPartAction(partId, entry), 620);
  }
  updateIsolateHint();
  ui?.toast(`聚焦 · ${entry.info?.name || partId} · ESC 退出`);
  return true;
}

function exitFocus(restoreView = true) {
  if (!focusedPart) return false;
  const snapshot = focusSnapshot;
  const lightMode = focusLightMode;
  const view = viewBeforeFocus;
  focusedPart = null;             // 先清，回程途中再点击不会被当成「连点同部件」
  const finish = () => {
    car?.setFocusObjects([]);
    car?.setHeadlightSide(null, lightMode ?? undefined);
    car?.spinWheel(null);
    car?.setEngineFocus(false);
    studio?.setFocusLighting(false);
    studio?.setCinemaLight(null);
    ui?.setFocus(false);
    ui?.selectPart(null);
    car?.selectPart(null);
    updateIsolateHint();
    if (restoreView) { activeView = view; ui?.setView?.(view); }
  };
  if (restoreView && snapshot) studio.restoreShot(snapshot, finish);
  else { studio?.cancelShot(); finish(); }
  focusSnapshot = null;
  focusLightMode = null;
  return false;
}

// ——————————— P1：ISOLATE 单件研究台 ———————————
// 入口只有一个：先聚焦动力总成，再按 I（或点浮层按钮）把引擎抽到制图台上。
// 研究台用独立程序化 V8：整车 GLB 的舱内只有一块灰板，拿它做特写会直接露怯。
// 两套研究台共用同一套环境/灯光/镜头，只在「挂载高度 + 机位 + 面板」上不同
const STUDY_SETUP = {
  engine: { create: createEngineStudy, panel: ENGINE_PANEL, mount: { position: [0, 0.72, 0], scale: 0.9 } },
  wheel: { create: createWheelStudy, panel: WHEEL_PANEL, mount: { position: [0, 0.50, 0], scale: 0.92 } },
};
function ensureStudy(subject) {
  if (!studio) return null;
  if (!studies[subject]) {
    const setup = STUDY_SETUP[subject];
    const study = setup.create();
    study.panel = setup.panel;
    studio.attachStudy(study.root, study.deck, setup.mount);
    studies[subject] = study;
  }
  return studies[subject];
}

function updateIsolateHint() {
  ui?.setIsolateHint?.(focusedPart);
}

function enterIsolate(subject) {
  if (!car || !studio || !ready) return false;
  if (isolated) return false;
  // 没指定构件时按当前聚焦推断：轮毂进轮毂台，其余进引擎台
  const subj = subject === 'wheel' ? 'wheel' : 'engine';
  const prefix = subj === 'wheel' ? 'wheel.' : 'engine.';
  if (!focusedPart || !focusedPart.startsWith(prefix)) {
    ui?.toast(subj === 'wheel' ? '先点开锻造轮毂，再进入轮毂研究台' : '先点开动力总成，再进入单件研究台');
    return false;
  }
  stopTour();
  const study = ensureStudy(subj);
  if (!study) return false;
  // 回程目标就是进入聚焦前的整车机位：研究台是从聚焦再下沉一层
  isolateSnapshot = focusSnapshot || studio.captureCamera();
  isolateLightMode = focusLightMode;
  isolateView = viewBeforeFocus || activeView;
  // 撤掉聚焦的幽灵化与演示动作后整车整体退场（一次 visible 比逐件隐藏省）
  car.spinWheel(null);
  car.setEngineFocus(false);
  car.setHeadlightSide(null, focusLightMode ?? undefined);
  car.setFocusObjects([]);
  car.group.visible = false;
  studio.cancelShot();
  study.mount();
  studySubject = subj;
  studio.setStudy(true);
  studio.setCinemaLight(null);
  // 转场用镜头库里的专用轨迹：先抬头脱离整车构图，绕过尾翼再俯冲到制图台。
  // 直接 moveTo 的话路径是条直线，会从车身里穿过去。
  studio.studyShot(subj, { shot: SHOT_LIBRARY[subj === 'wheel' ? 'studyWheel' : 'studyEngine'] });
  isolated = true;
  focusedPart = null;
  ui?.setFocus(false);
  ui?.setIsolate(true, study.panel);
  ui?.setIsolateLayer(null);
  updateIsolateHint();
  document.documentElement.dataset.isolate = 'true';
  ui?.toast(subj === 'wheel' ? '轮毂剖解台 · 拖动旋转，1–5 切换总成，ESC 退出' : '单件研究台 · 拖动旋转，1–5 切换总成，ESC 退出');
  return true;
}

function exitIsolate() {
  if (!isolated || !studio) return false;
  isolated = false;
  // 先合拢再离场：unmount 会把 root 挂回原父级并写回进入前的局部矩阵
  studies[studySubject]?.unmount();
  studySubject = null;
  studio.setStudy(false);
  if (car) {
    // 回程起点在制图台上（正好是车的位置），立刻显示整车会让相机穿进车里。
    // 等镜头把相机带出去再亮车 —— 420ms 大约走过全程的 40%，已在车身之外。
    car.group.visible = false;
    window.setTimeout(() => { if (car) car.group.visible = true; }, 420);
    car.setFocusObjects([]);
    car.setHeadlightSide(null, isolateLightMode ?? 0);
    car.selectPart(null);
    car.spinWheel(null);
    car.setEngineFocus(false);
  }
  ui?.setIsolate(false);
  ui?.setFocus(false);
  ui?.selectPart(null);
  updateIsolateHint();
  document.documentElement.dataset.isolate = 'false';
  const snapshot = isolateSnapshot;
  isolateSnapshot = null;
  isolateLightMode = null;
  if (snapshot) {
    studio.restoreShot(snapshot, () => {
      activeView = isolateView;
      ui?.setView?.(isolateView);
    });
  } else {
    activeView = 'front';
    goToView('front', true);
  }
  ui?.toast('已退出研究台 · 机位与车辆状态精确复原');
  return false;
}

// 目录里的「单件研究台」入口：没聚焦过引擎就先飞过去，等镜头停稳再下沉，
// 否则两段 startShot 会互相 cancel，画面会从半路跳进研究台。
let studyEntryTimer = 0;
function openStudy(subject) {
  if (!car || !studio || !ready) return false;
  if (isolated) return exitIsolate();
  const subj = subject === 'wheel' ? 'wheel' : 'engine';
  const prefix = subj === 'wheel' ? 'wheel.' : 'engine.';
  clearTimeout(studyEntryTimer);
  if (focusedPart && focusedPart.startsWith(prefix)) return enterIsolate(subj);
  focusPart(subj === 'wheel' ? 'wheel.FR' : 'engine.cover', { force: true });
  // 镜头时长随距离自适应（1.0s 接入 + 2.9s 运镜），不能用固定延时猜测。
  // 每 120ms 问一次 rig 是否收镜，停稳后再下沉；最多等 7 秒。
  const startedAt = performance.now();
  const wait = window.setInterval(() => {
    const done = !studio?.shotActive() || performance.now() - startedAt > 7000;
    if (!done) return;
    window.clearInterval(wait);
    if (!isolated && ready) enterIsolate(subj);
  }, 120);
  studyEntryTimer = wait;
  return true;
}

// index: 1–5 对应 01–05；0 / 重复同一层 = 合拢
function setStudyLayer(index) {
  const study = studies[studySubject];
  if (!isolated || !study) return null;
  const def = index > 0 ? study.defs[index - 1] : null;
  const focus = study.setLayer(def ? def.id : null);
  // 单层抽出时也稍微后撤一点，避免抽出的那层顶到画框
  studio.studyDolly(def ? 1.14 : 1);
  ui?.setIsolateLayer(focus, def || null);
  return focus;
}

function toggleStudyExplode() {
  const study = studies[studySubject];
  if (!isolated || !study) return null;
  if (study.mode === 'all') {
    study.setClosed();
    studio.studyDolly(1);
    ui?.setIsolateLayer(null);
    return null;
  }
  study.setAll();
  // 引擎总成比轮毂宽一倍，展开后要多退一点才不会出画
  studio.studyDolly(studySubject === 'engine' ? 1.42 : 1.24);
  ui?.setIsolateLayer('all');
  return 'all';
}

// 真正落地材质：旧模式先彻底关闭，否则会把上一套材质当成"实体材质"存下来
function applyMode(mode) {
  if (!car || !studio) return appliedMode;
  const previous = appliedMode;
  appliedMode = mode;
  const started = performance.now();
  if (previous === 'blueprint') { car.setBlueprint(false); studio.setBlueprint(false); }
  if (previous === 'xray') { car.setXray(false); studio.setXray(false); }
  if (previous === 'holo') { car.setHolo(false); studio.setHolo(false); }
  if (mode === 'blueprint') { car.setBlueprint(true); studio.setBlueprint(true); }
  if (mode === 'xray') { car.setXray(true); studio.setXray(true); }
  if (mode === 'holo') { car.setHolo(true); studio.setHolo(true); }
  // UI 主题由 setMode 统一负责：连点时补执行旧模式不能把主题拽回去
  window.__MODE_COST__ = Math.round(performance.now() - started);
  return appliedMode;
}

function setMode(mode, options = {}) {
  // 只有「目标 / 观测 / 已应用」三者一致才允许跳过：
  // 过渡中连点会让 observeMode 先变、appliedMode 后变，只比 observeMode 会卡在旧材质上。
  if (!car || !studio || (mode === observeMode && mode === appliedMode)) return observeMode;
  if (focusedPart) {
    // P2：四种工程视图在聚焦特写里可直接切换，镜头不动。
    // 先撤幽灵化 → 换材质 → 重新幽灵化；走即时切换而不是扫描动画，
    // 否则屏幕空间扫描光带会和特写机位错位（项目里已踩过这个坑）。
    const objects = car.partObjects(focusedPart);
    car.setFocusObjects([]);
    applyMode(mode);
    car.setFocusObjects(objects);
    observeMode = mode;
    document.documentElement.dataset.mode = mode;
    ui?.setMode(mode);
    return observeMode;
  }
  observeMode = mode;
  // UI 主题和按钮即时响应，3D 材质交给扫描光带逐行揭开
  document.documentElement.dataset.mode = mode;
  ui?.setMode(mode);
  ui?.markModeSwitching(mode);
  // 揭示用的克隆体在切换开始时才建：快速/立即切换不会走到这里
  const reveal = (options.immediate || options.quick) ? null : () => {
    const box = car.beginReveal(mode);
    if (!box) return null;
    const band = studio.screenBand(box);
    if (!band || band.bottom - band.top < 4) { car.endReveal(); return null; }
    return {
      box,
      band,
      // 环境（地面/网格/补光）在车身开始转化时就切过去，
      // 否则会在落地瞬间整块地板突然消失，抢掉逐行揭示的注意力
      enter() {
        studio.setBlueprint(mode === 'blueprint');
        studio.setXray(mode === 'xray');
      },
      // 切线：先按整条水平线兜底，再用车身三角面与水平面的精确交线覆盖成曲面曲线
      frame(screenY, progress, weight) {
        studio.setRevealCut(screenY);
        const lineY = box.min.y + (box.max.y - box.min.y) * progress;
        if (TUNING.curve && window.__FX_CURVE__ !== false && progress > 0.002 && progress < 0.998) {
          const profile = car.cutProfile(studio.camera, lineY);
          studio.setRevealCurve(profile && profile.map((y) => y / innerHeight));
        } else {
          studio.setRevealCurve(null);
        }
        studio.revealScan(lineY, weight, REVEAL_SCAN_COLOR[mode]);
        return screenY;
      },
      end() {
        studio.setRevealCut(null);
        car.endReveal();
        studio.endRevealScan();
      },
    };
  };
  transition?.play(mode, () => applyMode(mode), { ...options, reveal });
  return observeMode;
}

// 调参面板：面板代码与 lil-gui 都是按需加载，只有真正打开时才下载
async function toggleTuning() {
  if (!studio) return false;
  const { toggleTuningPanel } = await import('./devtools.js');
  const opened = await toggleTuningPanel({
    studio,
    setMode,
    replay: replayTransition,
  });
  ui?.toast(opened ? '调参台已打开 · 再按 D 收起' : '调参台已收起');
  return opened;
}

// 改完参数想立刻看效果：先瞬切到另一模式，再动画切回来
function replayTransition() {
  const current = observeMode;
  const other = current === 'solid' ? 'blueprint' : 'solid';
  setMode(other, { immediate: true, quick: true });
  requestAnimationFrame(() => setMode(current));
  return current;
}

// ————————————————————— 引擎：点火 / 熄火 / 每帧转速模型 —————————————————————

async function startEngine() {
  if (engine.phase !== 'off' || !car) return;
  engine.phase = 'cranking';
  engine.crankT = 0;
  engine.rpm = 0;
  engine.limiter = false;
  // 只让尾灯随点火亮一记，不打开前照灯 —— 光束从车后看是一道白光，会毁掉构图
  ui?.setEngineState('cranking');
  ui?.toast('起动机拖转 · 等待点火');

  const fired = audio.start(0.95);
  // 拖转期间断续冒一点白烟，让"在转但没着"有视觉
  const puff = setInterval(() => car.crankingSmoke(), 280);
  await fired;
  clearInterval(puff);
  if (engine.phase !== 'cranking') return;      // 中途被关掉

  // 着车：转速冲高再回落到怠速，这一下就是"轰"的来源
  engine.phase = 'running';
  engine.rpm = 2450;
  engineOn = true;
  car.ignitionFlash();
  studio?.ignition();
  ui?.setEngineState('running');
  // 触屏设备没有空格键，提示改成 BOOST —— 长按/点击 BOOST 同样会把油门踩到底
  const touch = matchMedia('(pointer: coarse)').matches;
  ui?.toast(touch ? 'V8 已着车 · 点按 BOOST 轰油门' : 'V8 已着车 · 按住空格轰油门');
}

function stopEngine() {
  if (engine.phase === 'off') return;
  engine.phase = 'off';
  engine.throttle = 0;
  engine.limiter = false;
  engineOn = false;
  audio.stop();
  car?.setEngine(0, 0, 'off');
  ui?.setEngineState('off');
  ui?.toast('动力系统已关闭');
}

// 收油：高转速才有回火，低转只是安静地掉下来
function releaseThrottle() {
  const rpm = engine.rpm;
  if (rpm > 3200) {
    audio.overrun(rpm);
    car?.overrunFlash(Math.min(1, (rpm - 3000) / 5000));
    if (rpm > 5200) audio.blowOff();
  }
}

function updateEngine(dt) {
  if (!car) return;
  if (engine.phase === 'cranking') {
    engine.crankT += dt;
    // 起动机带动的转速：与音频里 8.5Hz 的压缩脉冲同源，看起来才像在"拖"
    engine.rpm = 190 + Math.sin(engine.crankT * 53) * 55;
  } else if (engine.phase === 'running') {
    const reving = engine.throttle > 0.05;
    const target = reving ? REDLINE_RPM : IDLE_RPM;
    // 升转快、回落慢：收油后靠惯性和泵气损失慢慢掉，这是 V8 的性格
    engine.rpm += (target - engine.rpm) * Math.min(1, dt * (reving ? 6.4 : 2.05));
    if (reving && engine.rpm >= CUT_RPM) {
      // 断油：转速被按住不动，靠点火切断产生"嗒嗒嗒"
      engine.rpm = CUT_RPM + Math.sin(performance.now() * 0.05) * 22;
      if (!engine.limiter) { engine.limiter = true; audio.setLimiter(true); }
    } else if (engine.limiter && engine.rpm < CUT_RPM - 240) {
      engine.limiter = false;
      audio.setLimiter(false);
    }
  } else {
    engine.rpm += (0 - engine.rpm) * Math.min(1, dt * 2.6);
    if (engine.rpm < 1) engine.rpm = 0;
  }
  audio.update(engine.rpm, engine.throttle, engine.phase);
  car.setEngine(engine.rpm, engine.throttle, engine.phase, engine.limiter);
  ui?.setTach(engine.rpm, engine.phase, engine.limiter);
  // 热态：怠速只有一点回火色（0.28），红线烧到 1.0；熄火留一点余温再冷下去。
  // 只改材质自发光，不碰任何灯 —— 与全项目的灯光纪律一致。
  const load = engine.phase === 'running'
    ? Math.min(1, Math.max(0, (engine.rpm - IDLE_RPM) / (REDLINE_RPM - IDLE_RPM)))
    : 0;
  const heatTarget = engine.phase === 'running' ? 0.28 + load * 0.72 : 0.06;
  heatLevel += (heatTarget - heatLevel) * Math.min(1, dt * 1.5);
  setEngineHeat(heatLevel);
}

// ——————————— 四空间：换房间，不换内容 ———————————
// 只做三件事：先写环境覆盖（底色/雾/地面/建筑）、再套默认显示模式、最后走一条入场镜头。
// 拆解、研究台、点火声浪、全息扫描全部复用，不在这里重新实现。
function enterSpace(id, { silent = false, fromTour = false } = {}) {
  const space = SPACES[id];
  if (!space || !studio || !car) return false;
  if (silent && id === currentSpace) return true;
  // 演示中的换房间不能走 exitFocus/exitIsolate/stopTour：
  // stopTour 会把正在播的 TourDirector 自己停掉
  if (!fromTour) {
    if (focusedPart) exitFocus(false);
    if (isolated) exitIsolate();
    stopTour();
  }
  currentSpace = id;
  // 环境必须先写：setMode 里的 setBlueprint/setXray/setHolo 会立刻 applyEnv，
  // 晚一步写就会先闪一帧工程底色再变回来。
  studio.setSpaceEnv(space.env);
  setMode(space.mode, { quick: true, immediate: true });
  // 风洞是这个空间独有的内容：流线不是「模式」，是房间里的东西
  studio.setAeroFlow(id === 'aero');
  ui?.setSpace(id);
  if (silent) return true;
  cinema?.playShot(space.shot, { box: boxFor(space.subject) });
  ui?.toast(`${space.num} · ${space.title}`);
  return true;
}

// ——————————— 光照氛围：四个"房间里的灯" ———————————
// 不新增灯、不切 visible，只改现有棚灯的乘算权重 + 雾/曝光/辉光/倒影。
// 氛围只在展厅生效（scene 内部按 spaceEnv.hall 判断），进工程/座舱会自动让位。
function setLightMood(id, { silent = false } = {}) {
  const mood = LIGHT_MOODS[id];
  if (!mood) return lightMood;
  lightMood = id;
  studio?.setLightMood(id);
  car?.setBeamGain?.(mood.beam);
  ui?.setLightMood?.(id);
  if (!silent) ui?.toast(`光照 · ${mood.cn} / ${mood.en} — ${mood.note}`);
  return lightMood;
}

// ——————————— 自动演示（13 镜 / 52.93s）的桥 ———————————
// 相机唯一写入者仍然是 studio.rig；导演只调这些桥。
function playTourShot(shot, { cut = false } = {}) {
  if (!studio || !shot) return null;
  // 竖屏视野只有横屏的一半：同一机位会把车切成两半。
  // 远距离镜头后撤 1.22×，所有镜头加 18° 竖直视角；近景只加视角，不把人推出车外。
  if (innerWidth <= 800) {
    const p0 = new THREE.Vector3();
    const t0 = new THREE.Vector3();
    shot = {
      ...shot,
      keys: shot.keys.map((key) => {
        p0.set(...key.pos);
        t0.set(...key.target);
        const dist = p0.distanceTo(t0);
        if (dist > 3.2) {
          p0.sub(t0).multiplyScalar(1.40).add(t0);
        }
        return { ...key, pos: p0.toArray(), fov: Math.min(74, key.fov + 20) };
      }),
    };
  }
  if (cut) studio.rig.snap(shot.keys[0]);
  return studio.rig.play(shot, {
    box: null,
    framing: 0,
    fromCurrent: !cut,
    dolly: false,
    targetEase: 1,
    // rig.finish 会临时打开 controls；下一镜在同一帧/下一帧就接管
    onDone: () => { if (studio && director?.isActive()) studio.controls.enabled = false; },
  });
}

// 演示用的软复位：不 stopTour（会被导演自己调），也不弹 toast
function softTourReset() {
  if (engine.phase !== 'off') {
    engine.phase = 'off';
    engine.throttle = 0;
    engine.limiter = false;
    engineOn = false;
    audio.stop();
    car?.setEngine(0, 0, 'off');
    ui?.setEngineState('off');
  }
  if (focusedPart) exitFocus(false);
  if (isolated) exitIsolate();
  car?.setExploded(false);
  car?.setEngineFocus(false);
  car?.setHeadlightSide(null, 0);
  car?.setDoor('left', false);
  car?.setDoor('right', false);
  car?.selectPart(null);
  car?.spinWheel(null);
  car?.setPaint('#b50916');
  observeMode = 'solid';
  applyMode('solid');
  document.documentElement.dataset.mode = 'solid';
  ui?.setMode?.('solid');
  ui?.markModeSwitching?.(null);
  currentSpace = 'showroom';
  studio?.setSpaceEnv(SPACES.showroom.env);
  studio?.setCinemaLight(null);
  ui?.setSpace('showroom');
  setLightMood('gallery', { silent: true });
  labelsOn = false;
  studio?.setLabelsVisible(false);
  studio?.setFx(true);
  ui?.reset();
  ui?.setSpace('showroom');
  ui?.setLightMood?.('gallery');
}

// 章节跳转用：引擎已经着车，不再走 0.95s 起动机
function primeEngineRunning() {
  engine.phase = 'running';
  engine.rpm = 900;
  engine.throttle = 0;
  engine.limiter = false;
  engineOn = true;
  car?.setEngine(900, 0, 'running', false);
  ui?.setEngineState('running');
  audio.start(0.01)?.catch?.(() => {});
}

function prepareTourChapter(index) {
  softTourReset();
  if (index === 1) {
    // 点火章：引擎还没着，只把尾部夜景布光提前铺好
    studio?.setCinemaLight('exhaust');
  }
  if (index >= 2 && index <= 6) {
    primeEngineRunning();
    car?.setHeadlightSide(null, 1);
    ui?.setLights?.(car?.getState());
  }
  if (index === 2) studio?.setCinemaLight('headlight');
  if (index === 3) {
    car?.setDoor('left', true);
    ui?.setPressed?.('#left-door-button', true);
    studio?.setCinemaLight('door');
  }
  if (index === 4) {
    car?.setDoor('left', true);
    ui?.setPressed?.('#left-door-button', true);
    enterSpace('cockpit', { silent: true, fromTour: true });
    studio?.setCinemaLight('cockpit');
  }
  if (index === 5) {
    car?.setExploded(true);
    car?.setEngineFocus(false);
    enterSpace('engineering', { silent: true, fromTour: true });
    setMode('xray', { quick: true, immediate: true });
    studio?.setCinemaLight('stage');
  }
  if (index === 6) {
    car?.setExploded(false);
    car?.setHeadlightSide(null, 0);
    enterSpace('aero', { silent: true, fromTour: true });
    studio?.setCinemaLight('stage');
  }
  if (index === 7) {
    car?.setHeadlightSide(null, 0);
    enterSpace('showroom', { silent: true, fromTour: true });
    studio?.setCinemaLight('silhouette');
  }
}

function handoffTour() {
  ui?.setPressed?.('#tour-button', false);
  if (studio?.rig?.isActive()) studio.rig.settle(0.28);
  else studio?.rig?.stop({ handoff: true });
  ui?.toast('相机已交还 · 当前车辆状态保留');
}

function restoreTour() {
  softTourReset();
  goToView('front');
  ui?.setPressed?.('#tour-button', false);
  ui?.toast('演示已结束 · 已回到展厅');
}

function cycleLightMood() {
  const index = LIGHT_MOOD_ORDER.indexOf(lightMood);
  const next = LIGHT_MOOD_ORDER[(index + 1) % LIGHT_MOOD_ORDER.length];
  return setLightMood(next);
}

function reset() {
  if (!car || !studio) return;
  stopTour();
  studio.cancelShot();
  focusedPart = null; focusSnapshot = null; focusLightMode = null;
  car.setFocusObjects([]);
  car.setHeadlightSide(null, 0);
  car.spinWheel(null);
  car.setEngineFocus(false);
  studio.setFocusLighting(false);
  // 硬复位：不走扫描、不等动画。先把未完成的揭示克隆体清掉，
  // 再把瞬态量（BOOST / 点火冲击 / 焦距 / 辉光 / 曝光）显式归零，
  // 否则连点复位会叠在上一次的动画上，越点越亮。
  car.endReveal?.();
  studio.resetTransient();
  setLightMood('gallery', { silent: true });
  observeMode = 'solid';
  applyMode('solid');
  document.documentElement.dataset.mode = 'solid';
  ui?.setMode?.('solid');
  ui?.markModeSwitching?.(null);
  car.setExploded(false);
  ['left', 'right'].forEach((side) => { if (car.getState().doorsOpen[side]) car.toggleDoor(side); });
  car.toggleLights(false);
  car.setPaint('#b50916');
  if (!car.getState().caliperYellow) car.cycleCalipers();
  car.selectPart(null);
  engineOn = false;
  engine.phase = 'off';
  engine.throttle = 0;
  engine.rpm = 0;
  audio.stop();
  // 特效与标签回到默认：特效开、标签关
  labelsOn = false;
  studio.setLabelsVisible(false);
  studio.setFx(true);
  ui.reset();
  currentSpace = 'showroom';
  studio.setSpaceEnv(SPACES.showroom.env);
  ui.setSpace('showroom');
  goToView('front');
  ui.toast('车辆与观测系统已复位');
}

const actions = {
  setView: goToView,
  // 顶栏「开场动画」：重播烈马入场，结束后交还当前场景（不抢相机）
  replayIntro() { return startHorseIntro({ revealOpening: false }); },
  // 四空间
  enterSpace(id) { return enterSpace(id); },
  currentSpace: () => currentSpace,
  // 光照氛围
  setLightMood(id) { return setLightMood(id); },
  cycleLightMood() { return cycleLightMood(); },
  lightMood: () => lightMood,
  lightMoods: () => LIGHT_MOODS,
  // P0：目录与模型点击都进同一条聚焦闭环
  selectPart(part) {
    if (!car) return;
    if (part) focusPart(CATEGORY_DEFAULT[part] || 'body.shell');
    else exitFocus(true);
  },
  focusPart(partId, opts) { return focusPart(partId, opts); },
  exitFocus() { return exitFocus(true); },
  // P1：单件研究台
  openStudy(subject) { return openStudy(subject); },
  enterIsolate(subject) { return enterIsolate(subject); },
  exitIsolate() { return exitIsolate(); },
  setStudyLayer(index) { return setStudyLayer(index); },
  toggleStudyExplode() { return toggleStudyExplode(); },
  setPaint(color) { car?.setPaint(color); },
  toggleFocus() {
    if (!car || !studio) return 'empty';
    if (focusedPart) { exitFocus(true); return false; }
    const selected = car.getState().selected;
    if (!selected) return 'empty';
    const id = CATEGORY_DEFAULT[selected] || 'body.shell';
    focusPart(id);
    return PART_REGISTRY[id]?.info?.name || true;
  },
  setMode,
  toggleExplode() {
    const value = !car.getState().exploded;
    car.setExploded(value);
    stopTour();
    return value;
  },
  toggleDoor(side) {
    if (!car.doorsSupported) return null;
    stopTour();
    return car.toggleDoor(side);
  },
  toggleLights() { return car.toggleLights(); },
  // 大灯三档循环：关闭 → 近光 → 远光
  cycleHeadlights() { return car.cycleHeadlights(); },
  toggleTour() {
    if (director?.isActive()) {
      director.stop();
      ui?.setPressed?.('#tour-button', false);
      return false;
    }
    if (!ready) return false;
    if (cinema?.isOpening()) cinema.abort();
    softTourReset();
    const started = director?.start(0) ?? false;
    ui?.setPressed?.('#tour-button', Boolean(started));
    return started;
  },
  stopTour() { director?.stop(); ui?.setPressed?.('#tour-button', false); },
  skipChapter() { return director?.skipChapter() ?? false; },
  tourActive: () => Boolean(director?.isActive()),
  // ——— V2.0 电影相机 ———
  cinemaActive: () => Boolean(cinema?.isOpening()),
  skipOpening: () => cinema?.skip(),
  playShot(id, opts) {
    if (!cinema) return false;
    if (focusedPart) exitFocus(false);
    stopTour();
    const shot = SHOT_LIBRARY[id];
    return cinema.playShot(id, { box: boxFor(shot?.subject), ...opts });
  },
  toggleCameraStudio: () => cameraStudio?.toggle(),
  /** 开场：只在没有任何聚焦/研究台状态时启动，避免抢用户的操作 */
  playOpening() {
    if (!cinema || focusedPart || isolated) return false;
    return cinema.playShot('opening', { opening: true });
  },
  async toggleEngine() {
    if (engine.phase !== 'off') {
      stopEngine();
      return false;
    }
    await startEngine();
    return engine.phase === 'running';
  },
  // 按住 → 全油门；松开 → 收油（高转速会触发回火与泄压阀）
  setThrottle(held) {
    if (!car) return;
    if (held && engine.phase === 'off') {
      // 没着车时按油门，先把车点着；油门保持按下，着车后立刻拉转速
      startEngine();
    }
    if (!held && engine.throttle > 0.5) releaseThrottle();
    engine.throttle = held ? 1 : 0;
  },
  getEngine: () => ({ ...engine }),
  boost() {
    if (!car || !studio) return false;
    if (engine.phase !== 'running') {
      // BOOST 依赖动力系统，没着车先点着，用户体验上不该点了没反应
      startEngine();
      return false;
    }
    const now = performance.now();
    if (now - lastBoost < 1500) return false;
    lastBoost = now;
    stopTour();
    // 视觉立即响应，音频异步跟上，避免等 AudioContext 恢复而迟滞
    car.boostFlash();
    studio.boost();
    audio.boost().catch(() => {});
    // BOOST 顺带把油门顶到限速器，让断油声接上
    engine.throttle = 1;
    setTimeout(() => { if (engine.throttle > 0.5) engine.throttle = 0; }, 900);
    return true;
  },
  reset,
  setQuality(high) { studio.setQuality(high); },
  toggleMute() { return audio.toggleMute(); },
  toggleDebug() { return toggleTuning(); },
  // 空间标注开关
  toggleLabels() {
    labelsOn = !labelsOn;
    studio?.setLabelsVisible(labelsOn);
    return labelsOn;
  },
  // 特效总开关（辉光 / 体积装饰）
  toggleFx() {
    return studio?.setFx(!studio.fxOn) ?? true;
  },
};
ui = createUI(actions);

try {
  loading(4, '初始化 WebGL 渲染器');
  studio = createStudio($('#scene'));
  // 拖动画面时暂停而不是直接结束，用户松手后可以继续看
  studio.onUserInteraction = () => { director?.pause?.(); };
  transition = createModeTransition({ studio, audio });
  // 导演序列：13 镜 / 6 章 / 52.93s。相机全部经 playTourShot 走 rig，
  // 换房间/氛围/模式经下面的桥；导演本身不 import three。
  director = createDirector({
    playShot: playTourShot,
    space: (id) => enterSpace(id, { silent: true, fromTour: true }),
    mood: (id) => setLightMood(id, { silent: true }),
    mode: (mode, opts = {}) => setMode(mode, { quick: Boolean(opts.quick) }),
    light: (preset, weight = 1) => studio?.setCinemaLight(preset || null, weight),
    engine: (on) => { if (on) startEngine(); else stopEngine(); },
    throttle: (held) => actions.setThrottle(Boolean(held)),
    door: (side, open) => {
      if (!car?.doorsSupported) return;
      if (car.getState().doorsOpen[side] === open) return;
      car.setDoor(side, open);
      ui?.setPressed(side === 'left' ? '#left-door-button' : '#right-door-button', open);
    },
    headlight: (side, mode) => {
      car?.setHeadlightSide(side, mode);
      ui?.setLights?.(car?.getState());
    },
    engineFocus: (on) => car?.setEngineFocus(Boolean(on)),
    explode: (on) => {
      car?.setExploded(Boolean(on));
      ui?.setPressed?.('#explode-button', Boolean(on));
    },
    spin: (part) => car?.spinWheel(part || null),
    prepareChapter: (index) => prepareTourChapter(index),
    handoff: () => handoffTour(),
    restore: () => restoreTour(),
    onEnd: () => {
      ui?.setPressed?.('#tour-button', false);
      // 最后一镜的 rig 已结束，playTourShot 的 onDone 把 controls 关了：
      // 自然收尾后必须显式交还，否则用户拖不动
      if (studio) {
        studio.controls.enabled = true;
        studio.controls.minDistance = 2.15;
        studio.controls.update();
      }
    },
  });
  // ——————————— V2.0 电影相机 ———————————
  // 先套用调试台存下的镜头覆盖（localStorage），再建导演
  const overrides = loadOverrides();
  if (overrides) applyOverrides(overrides);
  cinema = createCinematicDirector({
    rig: studio.rig,
    boxFor: (subject) => {
      TRACE.subject = subject;
      return boxFor(subject);
    },
    runCue: (action, args) => runCue(action, args),
    onFinish: (wasOpening) => {
      if (wasOpening) {
        // 开场结束停在尾部英雄机位，交还控制权（不入库视角，直接给用户）
        ui?.toast('相机已交还 · 拖动自由观察，或点击部件进入电影特写');
      }
    },
    onSkip: () => {
      // 跳过开场：回到标准整车 3/4，而不是停在半路上
      goToView('front');
      ui?.toast('已跳过开场');
    },
  });
  cameraStudio = createCameraStudio({
    studio,
    director: cinema,
    playShot: (id) => {
      const shot = SHOT_LIBRARY[id];
      if (!shot) return;
      if (focusedPart) exitFocus(false);
      stopTour();
      const box = boxFor(shot.subject);
      studio.setFocusLighting(false);
      cinema.playShot(id, { box });
    },
    onReplayOpening: () => {
      if (focusedPart) exitFocus(false);
      isolated && exitIsolate();
      cinema.playShot('opening', { opening: true });
    },
  });
  // 特效层第一次出现时，合成器要为蒙版渐变、辉光、模糊字幕一次性光栅化好几张大图层。
  // 此时加载页还完整盖着屏幕，正好把三种配色各渲染两帧，把这份开销提前吃掉。
  if (!location.search.includes('nowarm')) transition.warm();
} catch (error) {
  $('#loader').classList.add('finished');
  $('#error-panel').hidden = false;
  $('#error-message').textContent = '当前浏览器无法启动 WebGL。请开启硬件加速，或使用最新版 Chrome / Edge。';
  throw error;
}

let pointerStart = null;
studio.renderer.domElement.addEventListener('pointerdown', (event) => {
  // 开场期间任何一次点击都是"跳过"，不落到拾取上
  if (cinema?.isOpening()) { cinema.skip(); return; }
  // 演示期间一拖动就交还控制权：走 settle 减速，不用 cancelShot 直接冻结
  if (director?.isActive()) {
    pointerStart = null;
    director.handoff();
    return;
  }
  if (isolated) return;          // 研究台里拖拽只交给 OrbitControls，不打断也不拾取
  pointerStart = { x: event.clientX, y: event.clientY };
  // 任意点击/拖拽都能中途打断镜头导演，把控制权交还用户
  studio.cancelShot();
});
studio.renderer.domElement.addEventListener('pointerup', (event) => {
  if (isolated) return;          // 制图台上的单击不应再触发整车拾取闭环
  if (!ready || !car || !pointerStart) return;
  if (Math.hypot(event.clientX - pointerStart.x, event.clientY - pointerStart.y) > 5) return;
  const rect = studio.renderer.domElement.getBoundingClientRect();
  pointer.set((event.clientX - rect.left) / rect.width * 2 - 1, -(event.clientY - rect.top) / rect.height * 2 + 1);
  raycaster.setFromCamera(pointer, studio.camera);
  // 低面数拾取代理优先：细灯带、孔洞也能稳定点中；
  // 但代理不能越过明显更近的真实部件，否则会挡住车身其它区域的点击。
  const proxy = raycaster.intersectObjects(car.pickProxies, false)[0];
  const mesh = raycaster.intersectObjects(car.selectable, false)[0];
  const hit = proxy && (!mesh || proxy.distance <= mesh.distance + 0.12) ? proxy : mesh;
  if (!hit) return;
  const partId = hit.object.userData.isProxy
    ? hit.object.userData.partId
    : resolvePartId(hit.object, hit.point);
  focusPart(partId);
});

// 电影开场镜头的唯一入口：场景就绪且没有聚焦/研究台占着相机才播。
// 烈马入场播完、场景已就绪时会重新调一次，所以开场不会被入场吞掉。
function playOpeningIfFree() {
  if (!ready || focusedPart || isolated) { openingPending = true; return false; }
  openingPending = false;
  cinema?.playShot('opening', { opening: true });
  return true;
}

// 入场动画的唯一创建口：首次自动播放和「开场动画」按钮重播都走这里。
// revealOpening=true（首次）时结束后接电影开场镜头；重播只把画面交还当前场景，
// 不再抢相机——用户可能正停在某个视角或研究台上。
function startHorseIntro({ revealOpening = true } = {}) {
  if (horseIntroActive || !ready) return false;
  horseIntroActive = true;
  let revealed = false;
  horseIntro = createHorseIntro({
    // 第 04 幕：黑幕开始淡出时就让开场镜头起，车粒子与实车同框交接
    onReveal: () => {
      revealed = true;
      horseIntroActive = false;
      if (revealOpening && !NO_INTRO) playOpeningIfFree();
    },
    // 跳过/异常提前结束时，仍然保证主场景的开场镜头照常起
    onDone: () => {
      horseIntroActive = false;
      if (revealOpening && !NO_INTRO && !revealed) playOpeningIfFree();
    },
  });
  horseIntro.start();
  return true;
}

async function initialize() {
  try {
    loading(8, '构建摄影棚环境反射与车辆 AO');
    // 环境反射用程序化影棚（见 studio-env.js）：黑棚 + 顶部柔光箱 + 两条竖直灯带。
    // 通用 HDR 会把墙与天花反射到漆面上，车漆永远出不来广告片那种长条高光。
    const environment = createStudioEnvironment(studio.renderer);
    const carPromise = loadCar((ratio) => loading(10 + ratio * 78, ratio < 0.98 ? '传输 Ferrari 458 Italia 模型' : '解码 Draco 几何与构建部件'));
    const loadedCar = await carPromise;
    loading(91, '调校清漆、玻璃与金属材质');
    studio.scene.environment = environment;
    studio.scene.environmentIntensity = 1.0;
    car = loadedCar;
    studio.scene.add(car.group);
    // 空间标注：把标签挂到代表性部件的包围盒顶，随车移动、随拆解飞散。
    // 锚点对象名是稳定的，取不到就静默跳过，不阻塞加载。
    buildPartLabels();
    // 相机要判断"是不是正在从车身内部起飞"，需要车身包围盒
    studio.rig.setBoxProvider(boxFor);
    // 建 BVH：拾取从 5.5 万三角面全量遍历降到包围盒下降，曲面切线也靠它做精确求交。
    // 放在加载页还在的这段时间里做，进场后不会有可见停顿。
    loading(92, '构建车身包围盒层次结构');
    try {
      const bvh = buildBVH(car.selectable);
      window.__BVH__ = bvh;
    } catch (error) {
      console.warn('BVH build skipped:', error);
    }
    studio.setView('front', true);
    // 预生成蓝图特征边与透视材质：第一次点模式时不必再等几何计算，扫描动画才不会卡
    loading(96, '预编译工程线框与透视材质');
    try {
      const warmStart = performance.now();
      car.setXray(true);
      car.setXray(false);
      car.setBlueprint(true);
      car.setBlueprint(false);
      studio.setBlueprint(true);
      studio.setBlueprint(false);
      studio.setXray(true);
      studio.setXray(false);
      // 揭示用到的克隆材质与模板状态，只有真正画一帧才会生成 D3D 管线；
      // 只调 compile() 不够，首次切换仍会卡住半秒以上
      const warmCarBox = new THREE.Box3().setFromObject(car.vehicle);
      const warmHeight = (t) => warmCarBox.min.y + (warmCarBox.max.y - warmCarBox.min.y) * t;
      const warmReveal = (target) => {
        const box = car.beginReveal(target);
        if (!box) return;
        try {
          studio.setRevealCut(innerHeight * 0.5);
          // 剖面求解的冷路径成本远高于稳态（JIT 未热、几何包围盒未算），
          // 在这里连跑几次把它跑热，正式切换的第一帧就不会掉帧
          car.cutProfile(studio.camera, warmHeight(0.3));
          car.cutProfile(studio.camera, warmHeight(0.55));
          car.cutProfile(studio.camera, warmHeight(0.75));
          studio.setRevealCurve([0.5, 0.5]);
          studio.revealScan((box.min.y + box.max.y) * 0.5, 1, 0xffffff);
          // 必须走 composer 而不是 renderer.render：前者渲染到线性 render target，
          // 后者直出画布。两者的输出色彩空间不同，着色器变体也不同
          // （LinearTransferOETF vs sRGBTransferOETF），直出预热出来的程序运行时用不上
          studio.render();
        } finally {
          studio.setRevealCut(null);
          studio.setRevealCurve(null);
          car.endReveal();
          studio.endRevealScan();
        }
      };
      warmReveal('xray');            // 实体 → 透视
      car.setXray(true);
      warmReveal('solid');           // 透视 → 实体
      car.setXray(false);
      warmReveal('blueprint');       // 实体 → 蓝图
      car.setBlueprint(true);
      studio.setBlueprint(true);
      studio.render();
      car.setBlueprint(false);
      studio.setBlueprint(false);
      // 全息是自定义着色器，落地那一刻才编译会直接吃掉 150ms，必须一起预热
      warmReveal('holo');            // 实体 → 全息
      car.setHolo(true);
      studio.setHolo(true);
      studio.render();
      car.setHolo(false);
      studio.setHolo(false);
      // 回到实体态再画一帧，把线性色彩空间的实体程序也过一遍
      studio.setXray(true);
      studio.render();
      studio.setXray(false);
      studio.render();
      window.__MODE_WARMUP__ = Math.round(performance.now() - warmStart);
    } catch (error) {
      console.warn('Mode warm-up skipped:', error);
    }
    loading(100, `${car.meshCount} 个部件节点已连接`);
    // 四空间：默认落在展厅。这里只套环境不播镜头 —— 开场序列马上要接管相机。
    studio.setSpaceEnv(spaceOf('showroom').env);
    ui.setSpace('showroom');
    // 光照氛围落在"画廊"：与 v12 的中性冷光一致，不改变用户已经认可的默认观感
    setLightMood('gallery', { silent: true });
    ready = true;
    // 电影开场：等加载页淡到一半再起，第一帧就已经是低机位轮廓，
    // 不会先给一秒标准 3/4 再"跳"进镜头。（?nointro 可关，回归工具用）
    // 烈马入场在这里起，而不是启动时就起：GLB 解析会把主线程堵住几十秒，
    // 提前起会让入场画面冻在半路。场景就绪后再播，加载交给加载页，各管一段。
    if (HORSE_INTRO) {
      startHorseIntro();
    } else if (!NO_INTRO) {
      window.setTimeout(() => {
        if (horseIntroActive) { openingPending = true; return; }
        playOpeningIfFree();
      }, 820);
    }
    document.documentElement.dataset.ready = 'true';
    // 音频图挪到空闲时预建：new AudioContext 的硬件初始化要一百多毫秒，
    // 留到首次切换模式时做会直接吃掉动画的前几帧。
    // 空闲回调负责常规情况（加载页还在淡出，停顿看不见）；首次交互兜底。
    let audioPrimed = false;
    const primeAudio = () => {
      if (audioPrimed) return;
      audioPrimed = true;
      audio.prime();
    };
    window.addEventListener('pointerdown', primeAudio, { once: true, capture: true, passive: true });
    window.addEventListener('keydown', primeAudio, { once: true, capture: true });
    if (typeof requestIdleCallback === 'function') requestIdleCallback(primeAudio, { timeout: 900 });
    else setTimeout(primeAudio, 600);
    // 立即置 finished（不依赖可能被节流的定时器），由 CSS 延迟制造停顿感
    const loaderElement = $('#loader');
    loaderElement.classList.add('finished');
    setTimeout(() => { loaderElement.style.display = 'none'; }, 1300);
    if (NO_INTRO) ui.toast('数字孪生车辆已就绪 · 点击部件开始探索');
  } catch (error) {
    console.error('Vehicle initialization failed:', error);
    $('#loader').classList.add('finished');
    $('#error-panel').hidden = false;
    $('#error-message').textContent = `请确认模型、Draco 解码器与 HDRI 资源完整。${error.message || ''}`;
    document.documentElement.dataset.ready = 'error';
  }
}

// ——————————— 验收轨迹 ———————————
// ?trace=1 时逐帧记录机位、注视点、焦距、速度、被摄体投影。
// 抽帧看不出"加速度有没有断"，但这条曲线能算出来 —— 验收报告里的
// 速度/加加速度/角速度/构图占比全部来自它。
const TRACE = {
  on: new URLSearchParams(location.search).has('trace'),
  frames: [],
  max: 6200,
  subject: null,
};
const boxCache = new Map();
const _projPoint = new THREE.Vector3();
function boxForCached(subject) {
  if (!subject) return null;
  if (!boxCache.has(subject)) boxCache.set(subject, boxFor(subject));
  return boxCache.get(subject);
}
function recordTrace(t) {
  if (!TRACE.on || TRACE.frames.length >= TRACE.max) return;
  const cam = studio.camera;
  const target = studio.controls.target;
  const state = cinema?.state() || {};
  const metrics = studio.rig.metrics();
  const frame = {
    t: +t.toFixed(3),
    p: [+cam.position.x.toFixed(3), +cam.position.y.toFixed(3), +cam.position.z.toFixed(3)],
    g: [+target.x.toFixed(3), +target.y.toFixed(3), +target.z.toFixed(3)],
    f: +cam.fov.toFixed(2),
    s: state.shot || null,
    l: studio.rig.label() || 'idle',
    n: studio.rig.finished(),
    v: +studio.rig.speed().toFixed(3),
    c: +(metrics.coverage || 0).toFixed(3),
    d: +(metrics.dolly || 1).toFixed(3),
    u: studio.controls.enabled ? 1 : 0,
  };
  // 目标零件在屏幕上的位置与尺寸：直接判"HUD 有没有挡住""有没有尺寸突变"
  // 研究台/回程没有"被摄体"，此时不记录构图数据，避免用上一条镜头的零件算占比
  const box = state.subject ? boxForCached(state.subject) : null;
  if (box && !box.isEmpty()) {
    let minX = 9; let maxX = -9; let minY = 9; let maxY = -9;
    let minZ = 9;
    for (let i = 0; i < 8; i += 1) {
      _projPoint.set(
        i & 1 ? box.max.x : box.min.x,
        i & 2 ? box.max.y : box.min.y,
        i & 4 ? box.max.z : box.min.z
      ).project(cam);
      minX = Math.min(minX, _projPoint.x); maxX = Math.max(maxX, _projPoint.x);
      minY = Math.min(minY, _projPoint.y); maxY = Math.max(maxY, _projPoint.y);
      minZ = Math.min(minZ, _projPoint.z);
    }
    frame.b = [
      +(((minX + 1) / 2) * innerWidth).toFixed(0),
      +(((1 - maxY) / 2) * innerHeight).toFixed(0),
      +(((maxX - minX) / 2) * innerWidth).toFixed(0),
      +(((maxY - minY) / 2) * innerHeight).toFixed(0),
      minZ < 0 ? 1 : 0,
    ];
  }
  // 相机有没有钻进车身：包围盒收缩 5cm 后做点测试，直接判"穿模"
  const carBox = boxForCached('car');
  if (carBox) frame.x = carBox.clone().expandByScalar(-0.05).containsPoint(cam.position) ? 1 : 0;
  TRACE.frames.push(frame);
}

const clock = new THREE.Clock();
let fpsFrames = 0;
let fpsTime = performance.now();
function animate() {
  requestAnimationFrame(animate);
  const delta = Math.min(clock.getDelta(), 0.05);
  const elapsed = clock.elapsedTime;
  studio.update(elapsed);
  director?.update(delta);
  cinema?.update();
  updateEngine(delta);
  car?.update(delta, studio.camera);
  studies.engine?.update(delta);
  studies.wheel?.update(delta);
  gaugeProgress = THREE.MathUtils.damp(gaugeProgress, ready ? 1 : 0, 2.4, delta);
  ui.updateGauges(gaugeProgress * (engineOn ? 1 + Math.sin(elapsed * 7) * 0.018 : 1));
  studio.render();
  cameraStudio?.update(performance.now());
  recordTrace(elapsed);
  fpsFrames++;
  const now = performance.now();
  if (now - fpsTime > 1000) {
    const fps = Math.round(fpsFrames * 1000 / (now - fpsTime));
    if (fps > 0) $('#fps-counter').textContent = `${fps} FPS`;
    fpsFrames = 0;
    fpsTime = now;
  }
}

window.__STUDIO__ = () => studio;
window.__CAR__ = () => car;
window.__AUDIO__ = () => audio;
window.__THREE__ = THREE;
window.__TUNING__ = TUNING;
window.__F8_LAB__ = {
  director: () => director,
  // 烈马入场（仅 ?intro=horse 时存在）
  introHorse: () => horseIntro,
  replayIntroHorse: () => startHorseIntro({ revealOpening: false }),
  // V2.0 电影相机：镜头库 / rig / 导演 / 调试台 / 验收轨迹
  // 四空间
  space: () => currentSpace,
  enterSpace: (id) => enterSpace(id),
  spaces: () => SPACES,
  mood: () => lightMood,
  setMood: (id) => setLightMood(id, { silent: true }),
  moods: () => LIGHT_MOODS,
  cine: {
    director: () => cinema,
    play: (id, opts) => actions.playShot(id, opts),
    opening: () => actions.playOpening(),
    skip: () => cinema?.skip(),
    abort: () => cinema?.abort(),
    state: () => cinema?.state(),
    shots: () => cinema?.shots(),
    rig: () => ({
      active: studio.rig.isActive(), label: studio.rig.label(),
      speed: +studio.rig.speed().toFixed(3), progress: +studio.rig.progress().toFixed(3),
      lead: +studio.rig.lead().toFixed(3), metrics: studio.rig.metrics(),
    }),
    trace: () => TRACE.frames,
    clearTrace: () => { TRACE.frames.length = 0; },
    config: () => serializeShots(),
    safeRect: () => studio.safeRect(),
    light: (preset) => studio.setCinemaLight(preset),
    studioOpen: () => Boolean(cameraStudio?.isOpen()),
    toggleStudio: () => cameraStudio?.toggle(),
  },
  // P0 回归入口：直接按 partId 触发聚焦，不必算屏幕坐标
  focus: (id, opts) => focusPart(id, opts),
  exitFocus: () => exitFocus(true),
  shotActive: () => Boolean(studio?.shotActive()),
  // P1 回归入口：研究台进入 / 分层 / 全展开 / 状态快照
  openStudy: (subject) => openStudy(subject),
  isolate: {
    enter: (subject) => enterIsolate(subject),
    exit: () => exitIsolate(),
    layer: (index) => setStudyLayer(index),
    all: () => toggleStudyExplode(),
    state: () => {
      const study = studies[studySubject];
      return {
        active: isolated,
        subject: studySubject,
        mounted: Boolean(study?.mounted),
        mode: study?.mode || null,
        focus: study?.focus || null,
        progress: study?.progress || null,
        deckVisible: Boolean(study?.deck?.visible),
        study: Boolean(studio?.studyActive?.()),
        carVisible: car ? car.group.visible : null,
      };
    },
  },
  proxies: () => (car ? car.pickProxies.map((o) => o.userData.partId) : []),
  partObjects: (id) => (car ? car.partObjects(id).length : 0),
  getState: () => ({
    ready, activeView, tourActive: () => Boolean(director?.isActive()), director, engineOn,
    engine: { ...engine },
    mode: observeMode, applied: appliedMode, focused: focusedPart, isolated,
    shotActive: Boolean(studio?.shotActive()), controlsEnabled: studio?.controls.enabled,
    car: car?.getState() || null,
    meshCount: car?.meshCount || 0,
    doorsSupported: car?.doorsSupported || false,
    doorDiagnostics: car?.doorDiagnostics || null,
    camera: studio.camera.position.toArray(),
    fov: +studio.camera.fov.toFixed(2),
    target: studio.controls.target.toArray(),
    calls: studio.renderer.info.render.calls,
    revealActive: car?.revealActive?.() || false,
  }),
  meshes: () => (car ? car.selectable.map((o) => {
    const p = new THREE.Vector3();
    o.getWorldPosition(p);
    return {
      name: o.name, part: o.userData.part, mat: o.material?.name,
      color: o.material?.color ? `#${o.material.color.getHexString()}` : null,
      emissive: o.material?.emissive ? `#${o.material.emissive.getHexString()}` : null,
      emissiveIntensity: o.material?.emissiveIntensity,
      matName: o.material?.name,
      metal: o.material?.metalness, rough: o.material?.roughness,
      opacity: o.material?.opacity, transparent: o.material?.transparent,
      world: [+p.x.toFixed(2), +p.y.toFixed(2), +p.z.toFixed(2)],
    };
  }) : []),
  boost: () => actions.boost(),
  switchMode: (mode, options) => actions.setMode(mode, options),
  benchEdges: () => {
    if (!car) return null;
    const out = {};
    ['body_shell', 'glass_shell'].forEach((name) => {
      const mesh = car.vehicle.getObjectByName(name);
      if (!mesh) { out[name] = 'missing'; return; }
      const t0 = performance.now();
      const edges = new THREE.EdgesGeometry(mesh.geometry, 34);
      out[name] = {
        tris: mesh.geometry.attributes.position.count / 3,
        edges: edges.attributes.position.count / 2,
        ms: Math.round(performance.now() - t0),
      };
      edges.dispose();
    });
    return out;
  },
  // 调试：显示/隐藏指定网格 + 材质与面数信息
  setVisible: (name, visible) => {
    if (!car) return false;
    const mesh = car.vehicle.getObjectByName(name);
    if (!mesh) return false;
    mesh.visible = Boolean(visible);
    return true;
  },
  matInfo: (names = []) => (car ? names.map((name) => {
    const m = car.vehicle.getObjectByName(name);
    if (!m) return { name, missing: true };
    const g = m.geometry;
    return {
      name,
      mat: m.material?.uuid?.slice(0, 8),
      matType: m.material?.type,
      verts: g?.attributes?.position?.count ?? 0,
      indexed: Boolean(g?.index),
      visible: m.visible,
    };
  }) : []),
  // 调试：给指定网格染色（分割线核对）
  tintMesh: (name, hex = 0xff00ff) => {
    if (!car) return false;
    const mesh = car.vehicle.getObjectByName(name);
    if (!mesh?.material) return false;
    mesh.material.color.setHex(hex);
    mesh.material.emissive?.setHex(0x000000);
    mesh.material.emissiveIntensity = 0;
    return true;
  },
  // 调试：给门板染色，用来看切割范围（0x00ff66 之类）
  tintDoor: (hex = 0x00ff66) => {
    if (!car) return null;
    const out = [];
    ['left', 'right'].forEach((side) => {
      const mesh = car.vehicle.getObjectByName(`body_${side}_door`);
      if (!mesh) { out.push({ side, missing: true }); return; }
      mesh.material.color.setHex(hex);
      mesh.material.emissive?.setHex(0x000000);
      mesh.material.emissiveIntensity = 0;
      out.push({ side, ok: true });
    });
    return out;
  },
  // 调试：列出车辆节点名（找独立门板/分件用）
  nodes: () => {
    if (!car) return [];
    const out = [];
    car.vehicle.traverse((o) => {
      if (o.isMesh) out.push({ name: o.name, parent: o.parent?.name || '', tris: (o.geometry.attributes.position?.count || 0) / 3 });
    });
    return out;
  },
  // 调试：按节点名取本地包围盒（车门切割/构件范围核对用）
  bounds: (names = []) => {
    if (!car) return null;
    return names.map((name) => {
      const mesh = car.vehicle.getObjectByName(name);
      if (!mesh) return { name, missing: true };
      mesh.geometry.computeBoundingBox();
      const b = mesh.geometry.boundingBox.clone();
      b.applyMatrix4(mesh.matrixWorld);
      const r = (v) => +v.toFixed(3);
      return {
        name,
        min: [r(b.min.x), r(b.min.y), r(b.min.z)],
        max: [r(b.max.x), r(b.max.y), r(b.max.z)],
        tris: (mesh.geometry.attributes.position?.count || 0) / 3,
      };
    });
  },
  probe: (cx, cy) => {
    if (!car || !studio) return [];
    const rect = studio.renderer.domElement.getBoundingClientRect();
    pointer.set((cx - rect.left) / rect.width * 2 - 1, -(cy - rect.top) / rect.height * 2 + 1);
    raycaster.setFromCamera(pointer, studio.camera);
    return raycaster.intersectObjects(car.selectable, false).slice(0, 3).map((h) => ({
      name: h.object.name, part: h.object.userData.part,
      color: h.object.material?.color ? `#${h.object.material.color.getHexString()}` : null,
      metal: h.object.material?.metalness, roughness: h.object.material?.roughness,
      dist: +h.distance.toFixed(2),
    }));
  },
};

animate();
initialize();
