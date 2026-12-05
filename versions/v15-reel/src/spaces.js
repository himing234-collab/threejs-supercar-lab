// 四个核心体验空间。
//
// 这不是四个新功能，而是**一个空间层 + 三个内容插件**：
// 拆解、工程透视、研究台、点火声浪、全息扫描全都已经存在，
// 这里只负责给它们各自一个「房间」—— 底色、雾、地面、建筑、默认显示模式、入场镜头。
//
// 一条铁律：空间只覆盖环境，不改材质。模式（solid/xray/holo）由 setMode 管，
// 空间与模式正交，所以「工程空间里切全息」这种组合依然成立。

export const SPACE_ORDER = ['showroom', 'engineering', 'cockpit', 'aero'];

export const SPACES = {
  showroom: {
    id: 'showroom',
    num: '01',
    cn: '展厅',
    en: 'SHOWROOM',
    title: '极致展厅',
    note: '电影级光影 · 自由环绕 · 车漆与车门',
    // 中性冷灰：红色只留给车漆，环境让位，车才有雕塑感
    env: { bg: 0x050607, fog: 0.034, ground: true, hall: true },
    mode: 'solid',
    shot: 'showroom',
    subject: 'car',
    tip: '拖动环绕 · 点击任意部件进入电影特写',
  },

  engineering: {
    id: 'engineering',
    num: '02',
    cn: '工程',
    en: 'ENGINEERING',
    title: '机械实验室',
    note: '整车拆解 · 零件拾取 · 工程透视与蓝图',
    // 深蓝工程底 + 撤掉建筑与镜面：这里不需要「展厅」，只需要坐标
    env: { bg: 0x07182a, fog: 0.020, ground: false, hall: false },
    mode: 'xray',
    shot: 'engineering',
    subject: 'car',
    tip: '分层拆解看结构 · 1–4 键切换四种工程视图',
  },

  cockpit: {
    id: 'cockpit',
    num: '03',
    cn: '座舱',
    en: 'COCKPIT',
    title: '沉浸式驾驶舱',
    note: '第一人称视角 · 点火 · 油门 · 换挡灯',
    // 座舱里只有仪表的光，环境必须彻底黑下去
    env: { bg: 0x030304, fog: 0.05, ground: false, hall: false },
    mode: 'solid',
    shot: 'cockpit',
    subject: 'cockpit.seat',
    immersive: true,
    tip: '按住空格轰油门 · E 熄火 · ESC 退出座舱',
  },

  aero: {
    id: 'aero',
    num: '04',
    cn: '风洞',
    en: 'AERO LAB',
    title: '空气动力学实验室',
    // 明确说是视觉模拟，不冒充真实流体计算
    note: '流线可视化 · 主动尾翼 · 扩散器 · 视觉模拟',
    env: { bg: 0x02080d, fog: 0.014, ground: false, hall: false },
    mode: 'holo',
    shot: 'aero',
    subject: 'car',
    immersive: true,
    tip: '低机位看流场 · H 键复用全息扫描',
  },
};

export const spaceOf = (id) => SPACES[id] || SPACES.showroom;
