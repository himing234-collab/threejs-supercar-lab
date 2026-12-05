import * as THREE from 'three';

/**
 * 程序化影棚环境反射（等距圆柱 / equirect）。
 *
 * 为什么不用现成 HDR：
 *   车漆的清漆层是镜面反射，它「看见」的不是 RectAreaLight，而是 scene.environment。
 *   RectAreaLight 只参与漫反射与高光计算，**不写进环境贴图**，所以无论把柔光板开多亮，
 *   车漆上都出不来广告片里那几条干净的长条高光。studio_small_09 是一张通用室内 HDR，
 *   里面有墙、有天花、有环境杂光，反射到漆面上就是一片没有形状的灰白。
 *
 * 做法：直接在 canvas 上画一张「黑棚 + 顶部柔光箱 + 左右两条长条灯 + 后方轮廓带」，
 * 过 PMREMGenerator 变成预过滤环境贴图。这样：
 *   1. 背景（scene.background / 天幕）与材质反射彻底分离；
 *   2. 车漆上能出现连续、锐利、位置可控的白色高光；
 *   3. 不依赖外部 HDRI，少一个 1.6MB 资源与一次网络加载。
 */
export function createStudioEnvironment(renderer, { width = 2048, softness = 14 } = {}) {
  const H = Math.round(width / 2);
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = H;
  const ctx = canvas.getContext('2d');

  // —— 底色：棚顶微光 → 地平线近黑 → 地面纯黑 ——
  const base = ctx.createLinearGradient(0, 0, 0, H);
  base.addColorStop(0.00, '#101216');
  base.addColorStop(0.26, '#07080a');
  base.addColorStop(0.46, '#040405');
  base.addColorStop(0.56, '#020203');
  base.addColorStop(1.00, '#000000');
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, width, H);

  // 面板 = 横向亮芯 × 纵向渐隐，画在临时画布上再叠进主图，才能两个方向都软
  function panel(w, h, peak, core = 0.5) {
    const p = document.createElement('canvas');
    p.width = Math.max(2, Math.round(w));
    p.height = Math.max(2, Math.round(h));
    const g = p.getContext('2d');

    const hx = g.createLinearGradient(0, 0, p.width, 0);
    hx.addColorStop(0, 'rgba(255,255,255,0)');
    hx.addColorStop(core, `rgba(255,253,248,${peak})`);
    hx.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = hx;
    g.fillRect(0, 0, p.width, p.height);

    g.globalCompositeOperation = 'destination-in';
    const vy = g.createLinearGradient(0, 0, 0, p.height);
    vy.addColorStop(0, 'rgba(0,0,0,0)');
    vy.addColorStop(0.18, 'rgba(0,0,0,1)');
    vy.addColorStop(0.82, 'rgba(0,0,0,1)');
    vy.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = vy;
    g.fillRect(0, 0, p.width, p.height);
    return p;
  }

  function place(p, cx, cy) {
    ctx.drawImage(p, Math.round(cx - p.width / 2), Math.round(cy - p.height / 2));
  }

  // 经度约定（three 的等距圆柱采样）：u=0.5 → +X（车右），u=0 → −X（车左），
  // u=0.25 → −Z（车头），u=0.75 → +Z（车尾）。第一版把 ±90° 写成 0.25/0.75，
  // 结果灯带全打在正前正后，肩线上反而没有高光。
  // 环绕整圈的「地平线柔光带」：真实车棚里车四周都是巨大的白色柔光布，
  // 肩线、翼子板、门板反射到的其实是这条连续的光带 —— 没有它，车漆永远是一块死红。
  const band = ctx.createLinearGradient(0, H * 0.385, 0, H * 0.575);
  band.addColorStop(0.00, 'rgba(255,252,248,0)');
  band.addColorStop(0.30, 'rgba(255,250,244,0.72)');
  band.addColorStop(0.52, 'rgba(255,248,240,0.56)');
  band.addColorStop(1.00, 'rgba(255,255,255,0)');
  ctx.fillStyle = band;
  ctx.fillRect(0, H * 0.385, width, H * 0.19);

  // 顶部大柔光箱（天顶偏前）：给车顶、引擎盖一条宽而柔的过渡
  place(panel(width * 0.62, H * 0.36, 1.0), width * 0.5, H * 0.10);
  // 左右两条竖直长条灯（±X）：车门肩线上那道标志性的锐高光
  place(panel(width * 0.045, H * 0.60, 1.0), 0, H * 0.38);
  place(panel(width * 0.045, H * 0.60, 1.0), width, H * 0.38);
  // 前侧低位补光（−Z，很淡）：让车头不至于全黑
  place(panel(width * 0.30, H * 0.18, 0.26), width * 0.25, H * 0.53);
  // 后方轮廓带（+Z）：勾出车尾与车顶边缘
  place(panel(width * 0.36, H * 0.10, 0.62), width * 0.75, H * 0.40);
  // 地平线以下一条极暗的反弹：给车身下缘一点暖光，别让底盘彻底糊死
  place(panel(width * 0.7, H * 0.10, 0.10), width * 0.5, H * 0.60);

  // 整体软化：硬边在漆面上会变成一条刀切线
  if (softness > 0) {
    const soft = document.createElement('canvas');
    soft.width = width;
    soft.height = H;
    const sctx = soft.getContext('2d');
    sctx.filter = `blur(${softness}px)`;
    sctx.drawImage(canvas, 0, 0);
    canvas.getContext('2d').clearRect(0, 0, width, H);
    ctx.drawImage(soft, 0, 0);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.mapping = THREE.EquirectangularReflectionMapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;

  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();
  const target = pmrem.fromEquirectangular(tex);
  pmrem.dispose();
  tex.dispose();
  return target.texture;
}
