// AETHER–01 / P0 —— 实例级零件注册表、拾取代理与专属镜头预设
//
// 坐标基准：tools/probe-parts.mjs 在 1440×900 下实测的世界坐标（单位米）。
//   Y 向上、-Z 车头、+Z 车尾、+X 车右；group 无缩放平移，所以世界坐标 == group 局部坐标。
//   vehicle 自身 scale=1.0588 / position=[0,0.025,0]，仅影响 GLB 内部网格，
//   拾取代理挂在 group 下（与 __headlight_beams 同一空间），直接用世界坐标。
//
// 这里刻意不 import three：纯数据 + 纯函数，导演序列、UI、回归工具都能直接引用。

const SHOT = (position, target, fovDelta = 0, via = null) => ({ position, target, fovDelta, via });

// —————————————————— 专属镜头 ——————————————————
// 规格要求人工机位优先，Box3 只作未知部件兜底；下面数值是实测后的首版标定值。
export const SHOTS = {
  // 前侧低角度 3/4，留出右侧说明面板；左右镜像。
  // 距离刻意留到约 3.1m：再近车头会铺满画面，灯腔反而看不清。
  // 大灯特写：退到 3.6m 外 + fov 收 2°，灯腔、灯带与前保线条一起入画
  headlightL: SHOT([-3.35, 1.30, -4.45], [-0.62, 0.70, -1.88], 2),
  headlightR: SHOT([3.35, 1.30, -4.45], [0.62, 0.70, -1.88], 2),
  // 接近轮毂法线（轮轴沿 X），稍微俯视，保留一点 3/4 让辐条有立体感
  wheelFL: SHOT([-2.81, 0.96, -2.30], [-0.89, 0.41, -1.22], -2),
  wheelFR: SHOT([2.80, 0.97, -2.30], [0.88, 0.41, -1.22], -2),
  wheelRL: SHOT([-2.79, 0.96, 0.50], [-0.87, 0.41, 1.58], -2),
  wheelRR: SHOT([2.79, 0.96, 0.50], [0.87, 0.41, 1.58], -2),
  // 侧前 3/4 中距离，机位避开门板最大外摆范围（约 1m）。
  // 拉远 + 降低俯角 + 略放宽 FOV：否则开门后门板会被底部控制台切掉下半。
  doorL: SHOT([-4.20, 1.20, -2.55], [-0.78, 0.86, 0.05], 2),
  doorR: SHOT([4.20, 1.20, -2.55], [0.78, 0.86, 0.05], 2),
  // 后上方 3/4 俯视，先见舱盖与透明件，再推进到 V8
  engine: SHOT([2.30, 2.92, 3.26], [0, 1.02, 1.46], -3),
  // 座舱近景：从左侧靠近驾驶位，方向盘与换挡灯同时入画
  steering: SHOT([-1.36, 1.30, -0.98], [-0.36, 0.87, -0.41], -8),
  // 后低机位：拉到能看全车尾下半部的距离，否则只剩一条尾灯带、看不到扩散器区域
  diffuser: SHOT([2.30, 0.80, 4.70], [0, 0.40, 2.05], -2),
};

const INFO = (name, en, description, specs) => ({ name, en, description, specs });

// —————————————————— 实例零件表 ——————————————————
// category 保持指向现有 10 类 PARTS，materialParts / 四态材质分组不受影响；
// partId 只用于「识别实例 → 选专属镜头 → 单件幽灵化 → 触发动作」。
export const PART_REGISTRY = {
  'headlight.left': {
    category: 'lights', group: 'BodyRoot', side: -1,
    info: INFO('左前大灯', 'HEADLAMP / LEFT', '刀锋灯腔 · 全 LED 自适应照明', [['光源', '全 LED'], ['色温', '5500 K'], ['单侧功率', '35 W'], ['档位', '近光 / 远光']]),
    shot: SHOTS.headlightL, action: 'headlight',
  },
  'headlight.right': {
    category: 'lights', group: 'BodyRoot', side: 1,
    info: INFO('右前大灯', 'HEADLAMP / RIGHT', '刀锋灯腔 · 15° 拐点水平截止线', [['光源', '全 LED'], ['色温', '5500 K'], ['单侧功率', '35 W'], ['光型', 'Z 型截止']]),
    shot: SHOTS.headlightR, action: 'headlight',
  },
  'wheel.FL': { category: 'wheels', group: 'WheelRoot', side: -1, axle: 'front', info: INFO('左前轮总成', 'WHEEL / FRONT LEFT', '锻造铝轮毂 · 碳陶通风盘', [['轮毂', '锻造铝 20 寸'], ['前胎', '235 / 35 ZR20'], ['制动盘', '碳陶 398 mm']]), shot: SHOTS.wheelFL, action: 'wheel' },
  'wheel.FR': { category: 'wheels', group: 'WheelRoot', side: 1, axle: 'front', info: INFO('右前轮总成', 'WHEEL / FRONT RIGHT', '锻造铝轮毂 · 六活塞卡钳', [['轮毂', '锻造铝 20 寸'], ['前胎', '235 / 35 ZR20'], ['卡钳', '6 活塞']]), shot: SHOTS.wheelFR, action: 'wheel' },
  'wheel.RL': { category: 'wheels', group: 'WheelRoot', side: -1, axle: 'rear', info: INFO('左后轮总成', 'WHEEL / REAR LEFT', '锻造铝轮毂 · 低扁平比轮胎', [['轮毂', '锻造铝 20 寸'], ['后胎', '295 / 35 ZR20'], ['制动盘', '碳陶 360 mm']]), shot: SHOTS.wheelRL, action: 'wheel' },
  'wheel.RR': { category: 'wheels', group: 'WheelRoot', side: 1, axle: 'rear', info: INFO('右后轮总成', 'WHEEL / REAR RIGHT', '锻造铝轮毂 · 驱动轮', [['轮毂', '锻造铝 20 寸'], ['后胎', '295 / 35 ZR20'], ['驱动', '后轴']]), shot: SHOTS.wheelRR, action: 'wheel' },
  'door.left': { category: 'body', group: 'BodyRoot', side: -1, info: INFO('左车门', 'DOOR / LEFT', '铰链总成 · 分件钣金', [['开启角', '58°'], ['铰链', '双点式'], ['材质', '铝合金']]), shot: SHOTS.doorL, action: 'door' },
  'door.right': { category: 'body', group: 'BodyRoot', side: 1, info: INFO('右车门', 'DOOR / RIGHT', '铰链总成 · 分件钣金', [['开启角', '58°'], ['铰链', '双点式'], ['材质', '铝合金']]), shot: SHOTS.doorR, action: 'door' },
  'engine.cover': { category: 'body', group: 'PowertrainRoot', info: INFO('V8 动力总成', 'POWERTRAIN / V8', '90° V 型自然吸气 · 中置后驱 · Lexan 透视舱盖', [['布局', '90° V8'], ['排量', '4.5 L'], ['最大功率', '570 CV'], ['红线', '9000 rpm']]), shot: SHOTS.engine, action: 'engine' },
  'engine.bay': { category: 'body', group: 'PowertrainRoot', info: INFO('V8 动力总成', 'POWERTRAIN / V8', '90° V 型自然吸气 · 中置后驱', [['布局', '90° V8'], ['排量', '4.5 L'], ['最大功率', '570 CV'], ['红线', '9000 rpm']]), shot: SHOTS.engine, action: 'engine' },
  'steering.wheel': { category: 'steering', group: 'CockpitRoot', info: INFO('多功能方向盘', 'DRIVER INTERFACE', '碳纤维骨架 · 顶部换挡灯', [['骨架', '碳纤维'], ['换挡', '60 ms'], ['集成', 'Manettino 旋钮']]), shot: SHOTS.steering, action: 'none' },
  // 目录里没有独立网格的两个外露细节：靠拾取代理 + 专属镜头成立
  'brake.front': {
    category: 'brakes', group: 'ChassisRoot', side: 1,
    info: INFO('碳陶制动卡钳', 'BRAKE / CALIPER', '六活塞单体卡钳 · 398 mm 通风碳陶盘', [['卡钳', '6 活塞'], ['制动盘', '碳陶 398 mm'], ['轮毂', '锻造铝 20 寸']]),
    shot: SHOTS.brakeFR, action: 'wheel',
  },
  'duct.front': {
    category: 'body', group: 'BodyRoot', side: 1,
    info: INFO('前部进气道', 'AIR INTAKE', '前保侧进气口 · 制动与中冷导流', [['位置', '前保两侧'], ['功能', '制动冷却'], ['材质', '铝合金']]),
    shot: SHOTS.ductFR, action: 'none',
  },
  'diffuser.rear': { category: 'trim', group: 'ChassisRoot', info: INFO('尾部扩散器', 'REAR DIFFUSER', '空气动力学通道与导流叶片', [['下压力', '+ 210 kg @ 200'], ['叶片', '3 组'], ['材质', '碳纤维']]), shot: SHOTS.diffuser, action: 'none' },
  // 无专属镜头的类别入口：走 Box3 兜底，规格允许未知部件这样处理
  'body.shell': { category: 'body', group: 'BodyRoot', info: null, shot: null, action: 'none' },
  'glass.shell': { category: 'glass', group: 'BodyRoot', info: null, shot: null, action: 'none' },
  'interior.trim': { category: 'carbon', group: 'CockpitRoot', info: null, shot: null, action: 'none' },
  'cockpit.seat': { category: 'interior', group: 'CockpitRoot', info: null, shot: null, action: 'none' },
};

// 左侧目录是「类别」入口，映射到该类别里最有代表性的实例
export const CATEGORY_DEFAULT = {
  body: 'body.shell', glass: 'glass.shell', lights: 'headlight.right', trim: 'diffuser.rear',
  wheels: 'wheel.FR', brakes: 'brake.front', carbon: 'interior.trim',
  interior: 'cockpit.seat', steering: 'steering.wheel',
};

// —————————————————— 拾取代理 ——————————————————
// 规格：细灯带、孔洞处难以点中，用独立的不可见低面数 selectionProxy。
// 这些盒子挂在 group 下、material.visible=false（不渲染、零 draw call），
// 但 Mesh.raycast 仍然工作；代理命中比真实网格优先，仅当距离差在容差内。
export const PROXY_SPECS = [
  { id: 'headlight.left', shape: 'box', size: [0.36, 0.24, 0.22], at: [-0.75, 0.669, -1.96] },
  { id: 'headlight.right', shape: 'box', size: [0.36, 0.24, 0.22], at: [0.75, 0.669, -1.96] },
  { id: 'wheel.FL', shape: 'box', size: [0.34, 0.82, 0.82], at: [-0.892, 0.404, -1.223] },
  { id: 'wheel.FR', shape: 'box', size: [0.34, 0.82, 0.82], at: [0.877, 0.407, -1.222] },
  { id: 'wheel.RL', shape: 'box', size: [0.34, 0.82, 0.82], at: [-0.87, 0.404, 1.583] },
  { id: 'wheel.RR', shape: 'box', size: [0.34, 0.82, 0.82], at: [0.873, 0.404, 1.584] },
  { id: 'door.left', shape: 'box', size: [0.16, 0.62, 1.30], at: [-0.79, 0.80, -0.04] },
  { id: 'door.right', shape: 'box', size: [0.16, 0.62, 1.30], at: [0.79, 0.80, -0.04] },
  { id: 'engine.cover', shape: 'box', size: [1.16, 0.14, 1.36], at: [0, 1.113, 1.457] },
  { id: 'steering.wheel', shape: 'box', size: [0.42, 0.38, 0.24], at: [-0.366, 0.871, -0.409] },
  { id: 'brake.front', shape: 'box', size: [0.22, 0.26, 0.26], at: [0.80, 0.42, -1.19] },
  { id: 'duct.front', shape: 'box', size: [0.28, 0.30, 0.46], at: [0.90, 0.52, -1.94] },
  { id: 'diffuser.rear', shape: 'box', size: [1.50, 0.26, 0.36], at: [0, 0.28, 2.12] },
];

// 从一次射线命中反推实例 partId。
// 大灯是横跨左右的单网格，只能靠命中点的 x 分侧；其余靠对象/父节点名字。
export function resolvePartId(object, point) {
  if (!object) return null;
  if (object.userData?.partId) return object.userData.partId;
  const name = object.name || '';
  const parent = object.parent?.name || '';
  const category = object.userData?.part;

  const wheel = /^wheel_(fl|fr|rl|rr)$/.exec(parent) || /^wheel_(fl|fr|rl|rr)$/.exec(name);
  if (wheel) return `wheel.${wheel[1].toUpperCase()}`;

  const door = /^(left|right)_door$/.exec(parent);
  if (door) return `door.${door[1]}`;
  if (/^(body|glass)_(left|right)_door$/.test(name)) return `door.${name.includes('left') ? 'left' : 'right'}`;

  if (name === 'engine_cover' || object.userData?.engineCover) return 'engine.cover';
  if (object.userData?.engineBay || parent === '__engine_bay') return 'engine.bay';

  if (parent === 'steering_wheel' || /steering/.test(name)) return 'steering.wheel';
  if (/steering_red_lights/.test(name)) return 'steering.wheel';

  if (category === 'lights' || /lights|leds/.test(name)) {
    const x = point?.x ?? 0;
    if (/lights_red/.test(name)) return 'diffuser.rear';
    return x < 0 ? 'headlight.left' : 'headlight.right';
  }
  if (category === 'brakes' || /yellow_trim|brake/.test(name)) {
    return point && point.z > 0.6 ? 'wheel.RR' : 'wheel.FR';
  }
  if (category === 'wheels') return point && point.z > 0.6 ? (point.x < 0 ? 'wheel.RL' : 'wheel.RR') : (point?.x < 0 ? 'wheel.FL' : 'wheel.FR');

  return CATEGORY_DEFAULT[category] || 'body.shell';
}

export const partInfo = (id) => PART_REGISTRY[id]?.info || null;
export const partShot = (id) => PART_REGISTRY[id]?.shot || null;
export const partCategory = (id) => PART_REGISTRY[id]?.category || 'body';
