// 运行时调参表。
// 这些值原先散落在 transition / car / scene 三个模块的闭包里，改一次要重新构建，
// 现在集中到这里：lil-gui 面板只改这张表，各模块每帧（或每次切换）读它。
// 生产环境不引入面板，表里的值就是默认值，不产生额外开销。
export const TUNING = {
  // —— 时间轴（transition.js）——
  duration: 980,        // 整段切换时长 ms
  phaseIn: 0.22,        // 入场占比：光带从画面外升到车底
  phaseReveal: 0.6,     // 揭示占比：切线爬过整车

  // —— 曲线（car.js / scene.js）——
  curve: true,          // 曲面切线总开关
  cols: 32,             // 切线列数，越少越"折"，越多越贴
  smoothing: 1,         // 三点平滑强度 0..1

  // —— 辉光（scene.js）——
  bloom: { solid: 0.16, blueprint: 0.46, xray: 0.34, holo: 0.5 },
  bloomThreshold: { solid: 1.45, blueprint: 0.82, xray: 1.0, holo: 1.0 },
  scanBoost: 0.3,       // 扫描经过时叠加的辉光尖峰

  // —— 全息扫描（car.js）——
  holoOpacity: 0.38,    // 全息体基础不透明度
  holoLines: 30,        // 横向扫描纹密度（每米条数）
  holoSweep: 0.13,      // 整体扫描带上升速度

  // —— 地面（scene.js）——
  groundOut: 14,        // 地面淡出速度（越大越快）
  groundIn: 9,          // 地面淡入速度
};

// 切线列数的上限：列缓冲与曲线纹理按这个尺寸预分配，运行时只改有效长度
export const MAX_CUT_COLS = 64;

export function resolveCutCols() {
  const cols = Math.round(TUNING.cols);
  return Math.min(MAX_CUT_COLS, Math.max(8, cols));
}
