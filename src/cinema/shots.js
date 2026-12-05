// 电影相机 V2.0 · 镜头库（纯数据，可直接 JSON 序列化 / 由调试台导入导出）
//
// 一条镜头 = 若干关键帧 + 布光预设 + 动作提示。关键帧的 t 是「镜头内时间」（秒），
// 真正播放时相机会先花 0.2–1.6s（按距离自适应）从当前机位接到第一帧，
// 所以这里第一帧写的是「进入这个镜头的起始机位」，不是绝对坐标。
//
// 机位语言：
//  · 特写一律「从外侧斜入 → 贴着安全距离停靠 → 最后 0.9s 几乎不动」，
//    最后两帧重合，速度收敛到 0，停靠后不会有任何漂移或回弹。
//  · 大灯 / 轮毂 / 车门 / 进气道都成对镜像：左右用同一套运镜，画面语言统一。
//  · 焦距只在 25–33mm 之间缓慢变化（等效 55–75mm），不做快速变焦。

import { mirrorShot } from './spline.js';

const k = (t, pos, target, fov) => ({ t, pos, target, fov });

// ——————————————————— 蓝图式机位（整车比例参考） ———————————————————
// −Z 车头 / +Z 车尾 / +X 车右；车头 z≈−2.35、车尾 z≈+2.35、车顶 y≈1.20。

const headlightR = {
  id: 'headlightR',
  cn: '右前大灯特写',
  en: 'HEADLAMP / RIGHT',
  duration: 2.9,
  light: 'headlight',
  subject: 'headlight.right',
  ghost: false,
  framing: 0.72,
  keys: [
    k(0.00, [2.95, 1.16, -4.20], [0.32, 0.74, -2.05], 33),
    k(0.95, [2.52, 1.18, -3.46], [0.70, 0.665, -1.95], 28),
    k(1.95, [2.42, 1.14, -3.34], [0.705, 0.665, -1.94], 27.5),
    k(2.90, [2.42, 1.14, -3.34], [0.705, 0.665, -1.94], 27.5),
  ],
  cues: [
    { at: 0.90, do: 'headlight', args: { side: 1, mode: 1 } },
    { at: 0.90, do: 'toast', args: { text: '右前大灯 · 近光灯单独点亮' } },
  ],
};

const wheelFR = {
  id: 'wheelFR',
  cn: '右前锻造轮毂',
  en: 'FORGED WHEEL / FR',
  duration: 3.0,
  light: 'wheel',
  subject: 'wheel.FR',
  framing: 0.74,
  keys: [
    k(0.00, [3.85, 0.96, -2.85], [0.92, 0.52, -1.38], 30),
    k(1.05, [3.08, 0.64, -2.16], [0.88, 0.42, -1.23], 26),
    k(2.05, [2.98, 0.62, -2.06], [0.878, 0.415, -1.225], 25.6),
    k(3.00, [2.98, 0.62, -2.06], [0.878, 0.415, -1.225], 25.6),
  ],
  cues: [
    { at: 0.55, do: 'spin', args: { part: 'wheel.FR' } },
    { at: 1.70, do: 'spin', args: { part: null } },
    { at: 0.55, do: 'toast', args: { text: '锻造轮毂 · 卡钳固定，轮辋旋转' } },
  ],
};

const brakeFR = {
  id: 'brakeFR',
  cn: '碳陶制动卡钳',
  en: 'BRAKE / CALIPER',
  duration: 3.1,
  light: 'wheel',
  subject: 'wheel.FR',
  framing: 0.7,
  ghost: false,
  keys: [
    k(0.00, [3.10, 0.80, -1.00], [0.86, 0.45, -1.14], 26),
    k(1.15, [2.38, 0.58, -1.00], [0.80, 0.42, -1.19], 21.5),
    k(2.15, [2.30, 0.565, -1.04], [0.80, 0.42, -1.19], 21),
    k(3.10, [2.30, 0.565, -1.04], [0.80, 0.42, -1.19], 21),
  ],
  cues: [
    { at: 0.70, do: 'toast', args: { text: '碳陶制动 · 六活塞卡钳与通风盘' } },
  ],
};

const ductFR = {
  id: 'ductFR',
  cn: '前保险杠进气道',
  // 风道本身没有独立网格（是车身的一部分），幽灵化等于没幽灵化，保持整车实体
  ghost: false,
  en: 'AIR INTAKE / FRONT',
  duration: 3.0,
  light: 'wheel',
  // 被摄体用进气口的拾取代理盒，不用整车：整车包围盒中心在车心，
  // 会让构图把进气口一路推到画面边缘（实测只有 33% 的帧落在安全区）
  subject: 'duct.front',
  framing: 0.7,
  keys: [
    k(0.00, [2.35, 0.80, -3.55], [0.66, 0.62, -2.10], 33),
    k(1.05, [1.55, 0.46, -3.05], [0.90, 0.55, -1.96], 27),
    k(2.05, [1.46, 0.44, -2.98], [0.91, 0.54, -1.95], 26.5),
    k(3.00, [1.46, 0.44, -2.98], [0.91, 0.54, -1.95], 26.5),
  ],
  cues: [
    { at: 0.85, do: 'toast', args: { text: '前部进气道 · 制动与中冷导流' } },
  ],
};

const doorL = {
  id: 'doorL',
  cn: '左车门开启',
  en: 'DOOR / LEFT',
  duration: 3.2,
  light: 'door',
  subject: 'door.left',
  ghost: false,
  // 从车头另一侧过来时，直线会从车顶上掠过；先绕到左前翼子板外再进
  escape: [-2.70, 1.26, -2.30],
  // 车门板很薄（0.16m），相机贴着它飞过去时投影半径剧烈变化，
  // 再叠加构图平移会在某一帧甩出去（实测 1300°/s）。机位本身已经对着门心。
  framing: 0,
  keys: [
    k(0.00, [-4.05, 1.30, -2.95], [-0.72, 0.86, -0.45], 33),
    k(1.10, [-3.20, 1.17, -2.10], [-0.80, 0.84, -0.10], 29),
    k(2.15, [-3.08, 1.14, -2.00], [-0.80, 0.84, -0.08], 28.5),
    k(3.20, [-3.08, 1.14, -2.00], [-0.80, 0.84, -0.08], 28.5),
  ],
  cues: [
    { at: 0.05, do: 'door', args: { side: 'left', open: true } },
    { at: 0.90, do: 'toast', args: { text: '左车门 · 双点铰链 58° 开启' } },
  ],
};

const cockpit = {
  id: 'cockpit',
  // 收镜点在驾驶位，任何后续镜头都要先从左侧门洞退出来（rig 会插这一帧）
  escape: [-2.35, 1.22, -0.30],
  // 座舱里"幽灵化其它部件"等于给镜头糊一层白纱：保持整车实体，只做灯光
  ghost: false,
  cn: '座舱进入',
  en: 'COCKPIT / ENTRY',
  duration: 3.75,
  light: 'cockpit',
  subject: null,
  framing: 0,
  keys: [
    k(0.00, [-2.95, 1.32, -2.00], [-0.72, 0.86, -0.40], 33),
    k(0.85, [-1.82, 1.20, -1.10], [-0.50, 0.84, -0.85], 38),
    k(1.78, [-0.90, 1.10, -0.36], [-0.34, 0.855, -1.30], 43),
    k(2.82, [-0.42, 1.05, 0.18], [-0.28, 0.85, -1.62], 47),
    k(3.75, [-0.395, 1.045, 0.22], [-0.28, 0.85, -1.62], 47),
  ],
  cues: [
    { at: 0.02, do: 'door', args: { side: 'left', open: true } },
    { at: 1.30, do: 'light', args: { preset: 'cockpit' } },
    { at: 1.55, do: 'toast', args: { text: '驾驶位视角 · 方向盘与换挡灯' } },
  ],
};

const steering = {
  id: 'steering',
  escape: [-2.35, 1.22, -0.30],
  ghost: false,
  cn: '多功能方向盘',
  en: 'STEERING WHEEL',
  duration: 3.3,
  light: 'cockpit',
  subject: 'steering.wheel',
  framing: 0,
  keys: [
    k(0.00, [-1.55, 1.30, -0.72], [-0.42, 0.90, -0.46], 36),
    k(1.25, [-1.02, 1.21, 0.42], [-0.36, 0.875, -0.44], 34),
    k(2.35, [-0.96, 1.195, 0.50], [-0.355, 0.875, -0.44], 33.5),
    k(3.30, [-0.96, 1.195, 0.50], [-0.355, 0.875, -0.44], 33.5),
  ],
  cues: [
    { at: 0.02, do: 'door', args: { side: 'left', open: true } },
    { at: 1.40, do: 'throttle', args: { held: true } },
    { at: 2.05, do: 'throttle', args: { held: false } },
    { at: 1.40, do: 'toast', args: { text: 'Manettino 旋钮 · 顶部换挡指示灯' } },
  ],
};

const engine = {
  id: 'engine',
  cn: 'V8 动力总成',
  en: 'POWERTRAIN / V8',
  duration: 3.1,
  light: 'engine',
  subject: 'engine.cover',
  framing: 0.7,
  keys: [
    k(0.00, [3.15, 3.15, 4.30], [0.12, 1.05, 1.58], 33),
    k(1.15, [1.72, 2.88, 2.96], [0.02, 1.02, 1.46], 30),
    k(2.15, [1.42, 2.74, 2.72], [0.02, 1.02, 1.44], 29.5),
    k(3.10, [1.42, 2.74, 2.72], [0.02, 1.02, 1.44], 29.5),
  ],
  cues: [
    { at: 0.85, do: 'engineFocus', args: { on: true } },
    { at: 0.85, do: 'toast', args: { text: 'V8 动力总成 · Lexan 舱盖已透视' } },
  ],
};

const exhaust = {
  id: 'exhaust',
  cn: '排气系统与回火',
  // 从座舱出来要绕过左后翼子板，直线会从发动机舱上面擦过去
  escape: [-2.50, 1.22, 1.15],
  en: 'EXHAUST / OVERRUN',
  duration: 3.8,
  light: 'exhaust',
  subject: 'diffuser.rear',
  ghost: false,
  framing: 0.6,
  keys: [
    k(0.00, [3.30, 1.22, 5.30], [0.28, 0.56, 2.16], 32),
    k(1.10, [2.92, 1.02, 4.72], [0.03, 0.50, 2.14], 30),
    k(2.10, [2.84, 0.99, 4.60], [0.02, 0.50, 2.14], 29.5),
    k(3.80, [2.84, 0.99, 4.60], [0.02, 0.50, 2.14], 29.5),
  ],
  cues: [
    { at: 0.10, do: 'engine', args: { on: true } },
    { at: 1.95, do: 'throttle', args: { held: true } },
    { at: 2.65, do: 'throttle', args: { held: false } },
    { at: 1.10, do: 'toast', args: { text: '排气系统 · 收油回火' } },
  ],
};

const hero = {
  id: 'hero',
  cn: '整车英雄镜头',
  en: 'HERO / 3-4',
  duration: 3.3,
  light: 'stage',
  subject: 'car',
  framing: 0.8,
  keys: [
    k(0.00, [-6.30, 1.45, -7.55], [0, 0.56, -0.15], 32),
    k(1.25, [-5.55, 1.24, -6.65], [0, 0.52, -0.05], 31),
    k(2.35, [-5.40, 1.21, -6.48], [0, 0.52, -0.02], 31),
    k(3.30, [-5.40, 1.21, -6.48], [0, 0.52, -0.02], 31),
  ],
};

// ——————————————————— 开场：12.6s 一条连续轨迹 ———————————————————
// 不切镜、不硬切：一条 Hermite 曲线从低角度轮廓滑到大灯、轮毂、尾部点火，
// 最后拉成尾部英雄镜头。中途每个"停靠"都是把两帧压在一起做出来的减速，不是额外补间。
const OPENING = {
  id: 'opening',
  cn: '电影开场',
  en: 'OPENING SEQUENCE',
  duration: 12.6,
  light: 'silhouette',
  subject: 'car',
  // 开场不做构图求解：它一路从整车滑到灯腔、轮毂、尾管，
  // 用"整车包围盒"当被摄体会在特写段把视线拽回车心（实测偏 0.6m）。
  // 这一段的机位本来就是逐帧标定的，交给关键帧更准。
  framing: 0,
  keys: [
    k(0.00, [-4.55, 0.52, -5.35], [-0.30, 0.60, -1.55], 33),
    k(1.30, [-4.95, 0.72, -4.95], [-0.22, 0.62, -1.35], 32),
    k(2.40, [-5.05, 0.98, -4.15], [-0.12, 0.62, -1.15], 31),
    k(3.30, [-2.40, 0.86, -3.85], [0.05, 0.64, -2.00], 30),
    k(4.15, [0.20, 0.78, -3.60], [0.34, 0.66, -2.02], 28.5),
    k(4.75, [1.62, 1.02, -3.30], [0.64, 0.665, -1.98], 27),
    k(5.00, [2.14, 1.08, -3.16], [0.70, 0.665, -1.95], 26.5),
    k(5.62, [2.62, 0.66, -2.60], [0.86, 0.46, -1.42], 26.5),
    k(6.32, [3.14, 0.58, -2.18], [0.88, 0.42, -1.24], 25.5),
    k(7.20, [3.04, 0.55, -2.04], [0.88, 0.41, -1.22], 26),
    k(8.00, [3.35, 0.60, 0.55], [0.72, 0.46, 1.55], 28),
    k(8.80, [3.10, 1.00, 3.55], [0.30, 0.46, 2.05], 30),
    k(9.45, [2.95, 1.02, 4.42], [0.05, 0.45, 2.12], 30.5),
    k(9.90, [2.90, 1.02, 4.50], [0.03, 0.45, 2.12], 30.5),
    k(11.10, [2.90, 1.36, 5.55], [0.05, 0.60, 1.30], 30.5),
    k(12.60, [3.20, 1.52, 6.15], [0.02, 0.62, 0.95], 31),
  ],
  cues: [
    { at: 0.15, do: 'hud', args: { on: true } },
    // 片名只在前 4 秒压场，之后让位给车 —— 否则会一直压在轮毂和引擎上
    { at: 4.20, do: 'title', args: { on: false } },
    { at: 1.55, do: 'light', args: { preset: 'stage' } },
    { at: 3.35, do: 'headlight', args: { side: 1, mode: 1 } },
    { at: 5.55, do: 'spin', args: { part: 'wheel.FR' } },
    { at: 6.95, do: 'spin', args: { part: null } },
    { at: 7.55, do: 'engine', args: { on: true } },
    { at: 8.95, do: 'throttle', args: { held: true } },
    { at: 9.55, do: 'throttle', args: { held: false } },
    { at: 9.95, do: 'light', args: { preset: 'hero' } },
    { at: 11.85, do: 'hud', args: { on: false } },
    { at: 11.85, do: 'headlight', args: { side: 0, mode: 0 } },
  ],
};

// ——————————————————— 研究台进出 ———————————————————
// 引擎台：从整车 3/4 抬头、绕过尾翼、俯冲到制图台
const STUDY_ENGINE = {
  id: 'studyEngine',
  duration: 2.9,
  light: 'study',
  subject: null,
  framing: 0,
  keys: [
    k(0.00, [3.30, 3.10, 3.85], [0, 1.02, 0.90], 34),
    // 落位是「前上方 50°」：V 谷、红色 plenum 顶面、前端正时罩、
    // 以及挂在缸体两侧的涡轮能同时入画。低机位只会看到红色气门室盖的斜面。
    k(1.15, [2.55, 3.05, 1.05], [0, 0.88, 0.34], 33.5),
    k(2.20, [1.95, 2.82, -1.28], [0, 0.60, 0.06], 33),
    k(2.90, [1.95, 2.82, -1.28], [0, 0.60, 0.06], 33),
  ],
};

const STUDY_WHEEL = {
  id: 'studyWheel',
  duration: 2.8,
  light: 'study',
  subject: null,
  framing: 0,
  keys: [
    k(0.00, [2.70, 1.95, 2.70], [0, 0.78, 0.40], 33),
    k(1.20, [2.16, 1.58, 1.98], [0, 0.58, 0.10], 31),
    k(2.10, [1.88, 1.28, 1.32], [0, 0.46, 0], 29),
    k(2.80, [1.88, 1.28, 1.32], [0, 0.46, 0], 29),
  ],
};

// ——————————————————— 汇总 ———————————————————
// 展厅入场：从稍远、稍高的位置缓慢落到标准的 9.65m 前侧 3/4。
// 不能复用 hero —— hero 收在 7.1m，是"英雄特写"，车会撑满画面、把控制台压掉一半。
const showroom = {
  id: 'showroom',
  cn: '展厅空间入场',
  en: 'SPACE / SHOWROOM',
  duration: 3.6,
  light: 'stage',
  subject: 'car',
  framing: 0.4,
  keys: [
    k(0.00, [7.30, 1.62, -8.20], [0, 0.42, 0], 32),
    k(1.90, [6.56, 1.14, -7.36], [0, 0.10, 0], 31.5),
    k(3.60, [6.37, 1.02, -7.18], [0, 0.06, 0], 31),
  ],
};

// ——————————————————— 空间入场镜头 ———————————————————
// 这两条不是「零件特写」，是「换房间」：机位要让你先看清这个房间的语法，
// 所以都是缓慢的横向漂移，没有推进，也没有停靠后的二次运动。
const engineering = {
  id: 'engineering',
  cn: '工程空间入场',
  en: 'SPACE / ENGINEERING',
  duration: 3.4,
  light: 'stage',
  subject: 'car',
  // 整车镜头只做平移（导演已关闭自动推拉）：把车抬进面板与控制台之间的安全区
  framing: 0.62,
  keys: [
    k(0.00, [7.35, 4.35, -7.55], [0, 0.55, 0], 33),
    k(1.70, [6.55, 3.85, -6.70], [0, 0.52, 0], 32),
    k(3.40, [6.30, 3.70, -6.42], [0, 0.52, 0], 32),
  ],
};

const aero = {
  id: 'aero',
  cn: '风洞空间入场',
  en: 'SPACE / AERO LAB',
  duration: 3.6,
  light: 'stage',
  subject: 'car',
  framing: 0.55,
  // 贴地横向滑过去：低机位是风洞语言里最有说服力的角度
  keys: [
    k(0.00, [5.55, 0.74, -7.25], [0, 0.58, -0.60], 29),
    k(1.85, [4.75, 0.66, -6.35], [0, 0.58, -0.50], 28),
    k(3.60, [4.56, 0.645, -6.12], [0, 0.58, -0.50], 28),
  ],
};

const RAW = {
  hero, headlightR, wheelFR, brakeFR, ductFR, doorL, cockpit, steering, engine, exhaust,
  showroom, engineering, aero,
};

// 镜像出左侧 / 后轮的同族镜头
const MIRRORED = {
  headlightL: { ...mirrorShot(headlightR), id: 'headlightL', cn: '左前大灯特写', en: 'HEADLAMP / LEFT', subject: 'headlight.left' },
  wheelFL: { ...mirrorShot(wheelFR), id: 'wheelFL', cn: '左前锻造轮毂', en: 'FORGED WHEEL / FL', subject: 'wheel.FL' },
  brakeFL: { ...mirrorShot(brakeFR), id: 'brakeFL', cn: '左前碳陶制动', en: 'BRAKE / FL', subject: 'wheel.FL' },
  ductFL: { ...mirrorShot(ductFR), id: 'ductFL', cn: '左前进气道', en: 'AIR INTAKE / FL', subject: 'body.shell' },
  doorR: { ...mirrorShot(doorL), id: 'doorR', cn: '右车门开启', en: 'DOOR / RIGHT', subject: 'door.right' },
  cockpitR: { ...mirrorShot(cockpit), id: 'cockpitR', cn: '副驾进入', en: 'COCKPIT / PASSENGER' },
  steeringR: { ...mirrorShot(steering), id: 'steeringR', cn: '方向盘（右）', en: 'STEERING / RIGHT' },
};

// 后轮：沿用前轮的运镜，整体沿 z 平移
const rearWheel = (id, cn, en, subject) => ({
  ...wheelFR, id, cn, en, subject,
  keys: wheelFR.keys.map((f) => ({ ...f, pos: [f.pos[0], f.pos[1], f.pos[2] + 2.80], target: [f.target[0], f.target[1], f.target[2] + 2.80] })),
  cues: wheelFR.cues.map((c) => (c.do === 'spin' && c.args.part ? { ...c, args: { part: subject } } : c)),
});

export const SHOT_LIBRARY = {
  ...RAW,
  ...MIRRORED,
  wheelRL: rearWheel('wheelRL', '左后锻造轮毂', 'FORGED WHEEL / RL', 'wheel.RL'),
  wheelRR: rearWheel('wheelRR', '右后锻造轮毂', 'FORGED WHEEL / RR', 'wheel.RR'),
  opening: OPENING,
  studyEngine: STUDY_ENGINE,
  studyWheel: STUDY_WHEEL,
};

// 调试台/自动化按这个顺序列
export const SHOT_ORDER = [
  'opening', 'hero', 'headlightR', 'headlightL', 'wheelFR', 'wheelFL', 'wheelRR', 'wheelRL',
  'brakeFR', 'brakeFL', 'ductFR', 'ductFL', 'doorL', 'doorR', 'cockpit', 'steering',
  'engine', 'exhaust', 'studyEngine', 'studyWheel', 'showroom', 'showroom', 'engineering', 'aero',
];

// 零件 → 镜头。目录点击、模型点击、导演序列都从这里取
export const PART_SHOTS = {
  'headlight.left': 'headlightL',
  'headlight.right': 'headlightR',
  'wheel.FL': 'wheelFL',
  'wheel.FR': 'wheelFR',
  'wheel.RL': 'wheelRL',
  'wheel.RR': 'wheelRR',
  'door.left': 'doorL',
  'door.right': 'doorR',
  'engine.cover': 'engine',
  'engine.bay': 'engine',
  'steering.wheel': 'steering',
  'diffuser.rear': 'exhaust',
  'brake.front': 'brakeFR',
  'duct.front': 'ductFR',
  'cockpit.seat': 'cockpit',
};

export const partShotId = (partId) => PART_SHOTS[partId] || 'hero';

// 允许调试台用 JSON 覆盖镜头定义（写 localStorage，不改源码）
export function loadOverrides() {
  try {
    const raw = localStorage.getItem('f8.cinema.shots');
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return null;
    return parsed;
  } catch { return null; }
}

export function applyOverrides(overrides) {
  if (!overrides) return 0;
  let n = 0;
  Object.entries(overrides).forEach(([id, shot]) => {
    if (!SHOT_LIBRARY[id] || !Array.isArray(shot?.keys)) return;
    SHOT_LIBRARY[id] = { ...SHOT_LIBRARY[id], ...shot, id };
    n += 1;
  });
  return n;
}

export const serializeShots = (ids = SHOT_ORDER) => JSON.stringify(
  Object.fromEntries(ids.filter((id) => SHOT_LIBRARY[id]).map((id) => [id, SHOT_LIBRARY[id]])),
  null,
  2
);
