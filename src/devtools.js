import { TUNING, resolveCutCols } from './tuning.js';

// 实时调参面板。
// lil-gui 走动态 import，只有真正打开面板时才会下载这个 chunk，不进主包。
// 面板只改 tuning.js 里的数值，不持有任何渲染状态。

let gui = null;
let statsTimer = 0;
let stats = null;

export async function toggleTuningPanel(ctx) {
  if (gui) {
    clearInterval(statsTimer);
    statsTimer = 0;
    stats = null;
    gui.destroy();
    gui = null;
    return false;
  }

  const { default: GUI } = await import('lil-gui');
  const { studio, setMode, replay } = ctx;

  const panel = new GUI({ title: 'F8 · 调参台', width: 272 });
  panel.domElement.style.left = '232px';
  panel.domElement.style.top = '82px';
  panel.domElement.style.right = 'auto';
  gui = panel;

  // —— 时间轴 ——
  const timeline = panel.addFolder('时间轴');
  timeline.add(TUNING, 'duration', 240, 3000, 20).name('切换时长 ms');
  timeline.add(TUNING, 'phaseIn', 0.04, 0.45, 0.01).name('入场占比');
  timeline.add(TUNING, 'phaseReveal', 0.2, 0.9, 0.01).name('揭示占比');
  timeline.add({ slow: 1 }, 'slow', 1, 10, 1).name('慢放倍数').onChange((v) => {
    window.__FX_SLOW__ = v > 1 ? v : undefined;
  });
  timeline.add({ replay }, 'replay').name('↻ 重放上次切换');

  // —— 切线 ——
  const curve = panel.addFolder('切线');
  curve.add(TUNING, 'curve').name('曲面切线').onChange(() => replay?.(true));
  curve.add(TUNING, 'cols', 8, 64, 4).name('列数').onChange(() => replay?.(true));
  curve.add(TUNING, 'smoothing', 0, 1, 0.05).name('平滑强度');

  // —— 辉光 ——
  const glow = panel.addFolder('辉光');
  const refresh = () => studio.refreshBloom?.();
  glow.add(TUNING.bloom, 'solid', 0, 1.6, 0.01).name('实体强度').onChange(refresh);
  glow.add(TUNING.bloom, 'blueprint', 0, 1.6, 0.01).name('蓝图强度').onChange(refresh);
  glow.add(TUNING.bloom, 'xray', 0, 1.6, 0.01).name('透视强度').onChange(refresh);
  glow.add(TUNING.bloom, 'holo', 0, 1.6, 0.01).name('全息强度').onChange(refresh);
  glow.add(TUNING.bloomThreshold, 'solid', 0.2, 2.5, 0.01).name('实体阈值').onChange(refresh);
  glow.add(TUNING.bloomThreshold, 'blueprint', 0.2, 2.5, 0.01).name('蓝图阈值').onChange(refresh);
  glow.add(TUNING.bloomThreshold, 'xray', 0.2, 2.5, 0.01).name('透视阈值').onChange(refresh);
  glow.add(TUNING.bloomThreshold, 'holo', 0.2, 2.5, 0.01).name('全息阈值').onChange(refresh);
  glow.add(TUNING, 'scanBoost', 0, 1, 0.02).name('扫描尖峰');

  // —— 地面 ——
  const ground = panel.addFolder('地面');
  ground.add(TUNING, 'groundOut', 2, 40, 1).name('淡出速度');
  ground.add(TUNING, 'groundIn', 2, 40, 1).name('淡入速度');

  // —— 模式 ——
  const modes = panel.addFolder('切换');
  modes.add({ m: () => setMode('solid') }, 'm').name('→ 实体');
  modes.add({ m: () => setMode('blueprint') }, 'm').name('→ 蓝图 (G)');
  modes.add({ m: () => setMode('xray') }, 'm').name('→ 透视 (X)');
  modes.add({ m: () => setMode('holo') }, 'm').name('→ 全息 (H)');

  // —— 状态（只读）——
  stats = panel.addFolder('状态').close();
  const readout = { fps: 0, calls: 0, tris: 0, cols: 0, mode: '-' };
  stats.add(readout, 'fps').name('FPS').listen().disable();
  stats.add(readout, 'calls').name('Draw Call').listen().disable();
  stats.add(readout, 'tris').name('三角面').listen().disable();
  stats.add(readout, 'cols').name('切线列数').listen().disable();
  stats.add(readout, 'mode').name('当前模式').listen().disable();

  statsTimer = window.setInterval(() => {
    const info = studio.renderer.info;
    readout.fps = Number(document.querySelector('#fps-counter')?.textContent?.replace(/\D/g, '') || 0);
    readout.calls = info.render.calls;
    readout.tris = info.render.triangles;
    readout.cols = resolveCutCols();
    readout.mode = document.documentElement.dataset.mode || '-';
  }, 400);

  // 折叠面板不占地方：默认只展开最常调的两组，其余收起，避免压住底部控制台
  timeline.open();
  curve.open();
  glow.close();
  ground.close();
  modes.close();
  return true;
}

export function isTuningPanelOpen() {
  return Boolean(gui);
}
