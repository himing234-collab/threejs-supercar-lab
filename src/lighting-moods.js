// 光照氛围预设。
//
// 一条硬规则：**不新增灯、不切 visible**。四个氛围只是在现有 12 盏棚灯上做
// 「相对基准的乘算」，再附带雾、曝光、辉光与镜面倒影的增益。灯的数量恒定，
// 所以切换氛围永远不会触发全场景 shader 重编译（本项目最贵的一次事故就是它）。
//
// 乘算值以 `applyLighting()` 写入的基准为 1.0：
//   画廊 = 当前中性冷光，作为基准；
//   夜战 = 黑场 + 红光轮廓，参考「黑镜地面上的红车」那张图；
//   影棚 = 白柔光箱，亮、干净、低反差；
//   熔炉 = 暖橙底光 + 排气侧热辐射，和冷蓝轮廓对撞。
//
// env 只在展厅空间生效（工程/座舱/风洞有自己的语义配色，不能被氛围覆盖）。

export const LIGHT_MOOD_ORDER = ['gallery', 'night', 'studio', 'furnace'];

export const LIGHT_MOODS = {
  gallery: {
    id: 'gallery',
    num: '01',
    cn: '画廊',
    en: 'GALLERY',
    note: '中性冷光 · 车漆层次',
    lights: {},
    bloom: 1.2,
    exposure: 0.88,
    reflect: 0.65,
    beam: 1.0,
    backdrop: 1.0,
    floor: 0xffffff,
    env: { bg: null, fog: null },
  },

  night: {
    id: 'night',
    num: '02',
    cn: '夜战',
    en: 'NIGHT',
    note: '黑场红光 · 高反差轮廓',
    // 顶部与正面补光几乎撤空，只留长条反射板与红色轮廓 —— 车从黑里被"切"出来
    lights: {
      top: 0.30,
      fillL: 0.18,
      fillR: 0.12,
      rimBack: 1.8,
      rimCool: 0.40,
      rearWarm: 1.0,
      stripL: 0.85,
      stripR: 0.85,
      noseFill: 0.35,
      key: 0.95,
      redRim: 3.0,
      redFill: 0.7,
    },
    bloom: 1.45,
    exposure: 0.84,
    reflect: 1.05,
    beam: 1.35,
    backdrop: 0.3,
    floor: 0xff8f7a,
    lightColors: { redRim: 0xff1420, redFill: 0x90040c, rearWarm: 0xffa58c },
    env: { bg: 0x010102, fog: 0.02 },
  },

  studio: {
    id: 'studio',
    num: '03',
    cn: '影棚',
    en: 'STUDIO',
    note: '白柔光箱 · 广告片质感',
    lights: {
      top: 1.8,
      fillL: 1.3,
      fillR: 1.4,
      rimBack: 0.85,
      rimCool: 1.1,
      rearWarm: 0.45,
      stripL: 1.5,
      stripR: 1.5,
      noseFill: 1.6,
      key: 1.3,
      redRim: 0.15,
      redFill: 0.3,
    },
    bloom: 0.8,
    exposure: 1.02,
    reflect: 0.32,
    beam: 0.75,
    backdrop: 2.8,
    floor: 0xdfe8f5,
    lightColors: { top: 0xffffff, stripL: 0xffffff, stripR: 0xffffff, noseFill: 0xfff6ee },
    env: { bg: 0x191c1f, fog: 0.026 },
  },

  furnace: {
    id: 'furnace',
    num: '04',
    cn: '熔炉',
    en: 'FURNACE',
    note: '暖橙底光 · 排气热辐射',
    lights: {
      top: 0.6,
      fillL: 0.45,
      fillR: 0.3,
      rimBack: 0.7,
      rimCool: 0.3,
      rearWarm: 3.0,
      stripL: 0.85,
      stripR: 0.85,
      noseFill: 0.55,
      key: 0.7,
      redRim: 2.2,
      redFill: 2.2,
    },
    bloom: 1.55,
    exposure: 0.9,
    reflect: 0.8,
    beam: 1.2,
    backdrop: 0.55,
    floor: 0xffb27a,
    lightColors: {
      top: 0xffd8b4, stripL: 0xffe6cc, stripR: 0xffe6cc,
      rearWarm: 0xff7a2a, redFill: 0xff2a08, redRim: 0xff3018, noseFill: 0xffc79a,
    },
    env: { bg: 0x080301, fog: 0.03 },
  },
};

export const moodOf = (id) => LIGHT_MOODS[id] || LIGHT_MOODS.gallery;
