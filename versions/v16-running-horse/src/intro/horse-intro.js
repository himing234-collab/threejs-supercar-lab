// 入场动画 · 烈马奔袭 → 跃起 → 化光 → 汇聚成车（0–11.25s，一条连贯镜头）
//
// 独立入口：只有 ?intro=horse 才启用。不改默认流程，也不影响 ?nointro（回归工具照旧）。
//
// 为什么是「形变场 + 实时粒子」而不是贴片：
//   交接包里的概念图是同一姿态的三张静态图，没有骨骼、没有序列帧。做「奔袭」不能靠叠化，
//   所以改成：把粒子态图逐像素采成粒子，再给每颗粒子标上部位（躯干 / 四条腿 / 头 / 鬃 / 尾）
//   和沿肢体的归一化距离 s，着色器里按部位做**连续形变**——腿绕肩髋摆动且小腿弯得更多，
//   鬃尾走行波，整体俯仰 + 缩放。部位之间不拆缝，所以马不会散架，只会被「跑起来」。
//   跃起后解除骨架约束（uDissolve），粒子按惯性外扩，再由 uMorph 收拢到车板种子。
//
// 结构：
//   0.00–0.40 黑场
//   0.40–1.60 黑暗中出现：远处的马开始跑
//   1.60–5.60 奔袭：由远及近（0.30× → 1.00×），四腿摆动、鬃尾翻飞、地面红光
//   5.60–6.60 跃起：抬头、腾空、前腿前伸后腿后蹬
//   6.30–7.50 解体：解除骨架，粒子外扩上飘
//   6.90–9.60 重生：按车身位置错峰归位，车头先成形、车尾跟上
//   9.60–10.60 定格：车的粒子轮廓
//   10.60–11.10 交棒：黑幕淡出，主场景开场镜头同时起（onReveal）
//   11.25 结束

const ASSETS = {
  particle: '/intro/04_particle_state.png',
  car: '/intro/05_car_plate.png',   // hero 机位无 UI 车板，第 04 幕的粒子目标
};

// 时间轴（秒）。所有节点集中在这里，改节奏只动这张表。
const T = {
  fadeIn: [0.40, 1.60],
  charge: [1.60, 5.60],
  leap: [5.60, 6.60],
  dissolve: [6.30, 7.30],
  morph: [6.70, 9.40],
  fadeOut: [10.60, 11.10],
  end: 11.25,
};

const GROUND = 0.195;    // 蹄底 uv（实测），倒影绕它镜像
const SEED_FLOOR = 0.194; // 蹄底以下不采
const CAR_GROUND = 0.325;
const CAR_FLOOR = 0.322;

// 部位编号（着色器用）
const PART = { torso: 0, frontA: 1, frontB: 2, hindA: 3, hindB: 4, head: 5, mane: 6, tail: 7 };
// 四个肩/髋枢轴（uv）
const LEG_PIVOTS = [
  [0.25, 0.56], // 前腿 A（画面最左那条）
  [0.36, 0.56], // 前腿 B
  [0.56, 0.55], // 后腿 A
  [0.80, 0.55], // 后腿 B
];
const HEAD_PIVOT = [0.30, 0.64];
const BODY_PIVOT = [0.52, 0.58];

const clamp01 = (v) => Math.max(0, Math.min(1, v));
const ramp = (t, a, b) => clamp01((t - a) / Math.max(1e-6, b - a));
const easeOut = (v) => 1 - Math.pow(1 - v, 3);
const easeIn = (v) => v * v * v;
const easeInOut = (v) => (v < 0.5 ? 4 * v * v * v : 1 - Math.pow(-2 * v + 2, 3) / 2);

// 部位判定：返回 [part, s]。s 是「离关节多远」，腿越往下、鬃尾越靠末端越大。
function classify(x, uvy) {
  if (uvy > 0.70 && x < 0.36) return [PART.head, clamp01((uvy - 0.70) / 0.30)];
  if (uvy > 0.67 && x >= 0.36) return [PART.mane, clamp01((x - 0.36) / 0.50)];
  if (x >= 0.78 && uvy > 0.56) return [PART.tail, clamp01((x - 0.78) / 0.22)];
  if (x >= 0.88) return [PART.tail, clamp01(Math.max((x - 0.78) / 0.22, (0.56 - uvy) / 0.40))];
  if (uvy <= 0.53) {
    const s = clamp01((0.53 - uvy) / 0.33);
    if (x < 0.29) return [PART.frontA, s];
    if (x < 0.44) return [PART.frontB, s];
    if (x < 0.68) return [PART.hindA, s];
    return [PART.hindB, s];
  }
  return [PART.torso, 0];
}

const VERT = `
attribute vec2 aOrigin;
attribute vec2 aTarget;
attribute vec3 aRand;
attribute float aSize;
attribute float aPart;
attribute float aS;
uniform float uTime;
uniform float uDissolve;
uniform float uMorph;
uniform float uOpacity;
uniform float uAlphaScale;
uniform float uMirror;
uniform float uGround;
uniform float uGroundB;
uniform vec2 uFitA;
uniform vec2 uFitB;
uniform float uDpr;
uniform float uGlow;
uniform float uLegAng[4];
uniform vec2 uLegPivot[4];
uniform float uHeadAng;
uniform vec2 uHeadPivot;
uniform vec4 uBody;      // xy 位移（uv）, z 缩放, w 俯仰
uniform vec2 uBodyPivot;
varying float vAlpha;
varying float vHeat;

vec2 rot(vec2 v, float a) {
  float c = cos(a), s = sin(a);
  return vec2(c * v.x - s * v.y, s * v.x + c * v.y);
}

void main() {
  // ── 骨架形变 ─────────────────────────────────────────────
  vec2 q = aOrigin;
  if (aPart > 0.5 && aPart < 4.5) {
    int li = int(aPart + 0.5) - 1;
    float ang = uLegAng[li];
    vec2 pv = uLegPivot[li];
    // 小腿比大腿摆得多：腿是弯的，不是整根绕轴转（倍数压到 0.6~1.3，
    // 再大就会把腿折进躯干，整匹马糊成一团）
    q = pv + rot(q - pv, ang * (0.6 + 0.7 * aS));
  } else if (aPart > 4.5 && aPart < 5.5) {
    q = uHeadPivot + rot(q - uHeadPivot, uHeadAng * (0.5 + 0.8 * aS));
  } else if (aPart > 5.5) {
    // 鬃毛 / 尾：沿自身走向的行波，越靠末端甩得越开
    q.x += sin(uTime * 8.0 + q.y * 26.0 + aRand.x * 3.0) * 0.014 * aS;
    q.y += cos(uTime * 6.5 + q.x * 18.0 + aRand.y * 3.0) * 0.008 * aS;
  }
  // 整体：俯仰 + 缩放 + 位移（奔袭由远及近、跃起腾空）
  vec2 r = q - uBodyPivot;
  r = rot(r, uBody.w) * uBody.z;
  q = uBodyPivot + r + uBody.xy;

  // ── 解体 / 重生 ───────────────────────────────────────────
  vec2 pA = (q - 0.5) * uFitA;
  vec2 pB = (aTarget - 0.5) * uFitB;

  // 归位顺序按目标位置（车身从左到右）错峰：车头先成形，车尾跟上
  float delay = aTarget.x * 0.45 + aRand.x * 0.10;
  float mi = clamp((uMorph - delay) / 0.55, 0.0, 1.0);
  mi = mi * mi * (3.0 - 2.0 * mi);

  vec2 p = mix(pA, pB, mi);

  // 飞行弧：中段沿垂直于航线方向鼓出去
  vec2 dirC = normalize(pB - pA + vec2(1e-4, 1e-4));
  p += vec2(-dirC.y, dirC.x) * sin(mi * 3.14159) * (0.05 + aRand.y * 0.12);

  // 解体位移只在还没收敛时生效。幅度收着：散得太开密度就掉光，
  // 中段会黑掉，「光粒子汇聚成车」就看不见了
  float d = uDissolve * (1.0 - mi);
  float d2 = d * d;
  vec2 dir = normalize(aRand.xy - 0.5 + vec2(1e-4, 1e-4));
  float speed = 0.05 + aRand.z * 0.22;
  p += dir * d2 * speed;
  p.y += d2 * (0.04 + aRand.x * 0.14);

  float w = uTime * (0.7 + aRand.y * 0.9);
  p += vec2(sin(w + aRand.z * 6.2831), cos(w * 0.83 + aRand.x * 6.2831)) * d2 * 0.035;

  vec2 clip = p * 2.0;
  // 地面线跟着整体形变走，倒影才贴着蹄子
  float gUv = mix(uGround * uBody.z + uBody.y, uGroundB, mi);
  float g = (gUv - 0.5) * mix(uFitA.y, uFitB.y, mi) * 2.0;
  if (uMirror > 0.5) {
    clip.y = 2.0 * g - clip.y;
    float below = clamp((g - clip.y) / 0.55, 0.0, 1.0);
    vAlpha = uOpacity * uAlphaScale * (1.0 - below * 0.92);
  } else {
    vAlpha = uOpacity * uAlphaScale;
  }

  // 边缘羽化按种子原始位置算，飞出去的粒子不被框边裁掉
  float ex = mix(abs(aOrigin.x - 0.5) * 2.0, abs(aTarget.x - 0.5) * 2.0, mi);
  vAlpha *= 1.0 - smoothstep(0.92, 1.0, ex);
  // 收敛后密度变高，单点压暗一点
  vAlpha *= mix(1.0, 0.75, mi);

  gl_Position = vec4(clip, 0.0, 1.0);
  // 远处的马点要小，近处的大；飞行段放大并提亮，读成「光粒子」
  float zoom = 0.45 + 0.55 * uBody.z;
  gl_PointSize = aSize * uDpr * zoom * (1.0 - 0.30 * d) * (0.8 + 0.4 * aRand.y) * mix(1.0, 0.78, mi) * (1.0 + 0.85 * uGlow);
  vHeat = clamp(max(smoothstep(0.90, 1.0, aRand.z) * (1.0 - 0.6 * d), uGlow * 0.72), 0.0, 1.0);
}
`;

const FRAG = `
precision mediump float;
varying float vAlpha;
varying float vHeat;
void main() {
  vec2 c = gl_PointCoord - 0.5;
  float r = length(c);
  if (r > 0.5) discard;
  float core = 1.0 - smoothstep(0.0, 0.5, r);
  vec3 col = mix(vec3(0.95, 0.05, 0.09), vec3(1.0, 0.80, 0.62), vHeat * 0.72);
  gl_FragColor = vec4(col * (1.05 + 1.1 * vHeat), core * core * 1.25 * vAlpha);
}
`;

function compile(gl, type, src) {
  const s = gl.createShader(type);
  gl.shaderSource(s, src);
  gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
    console.warn('[horse-intro] shader:', gl.getShaderInfoLog(s));
    return null;
  }
  return s;
}

function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`image failed: ${src}`));
    img.src = src;
  });
}

// 从图片采样粒子种子。亮度加权，亮部密、暗部稀；格内抖动避免点阵感。
function sampleSeeds(img, count, opts = {}) {
  const floor = opts.floor ?? SEED_FLOOR;
  const minLum = opts.minLum ?? 0.085;
  const rampTo = opts.rampTo ?? 0;
  const W = 360;
  const H = Math.max(2, Math.round((W * img.height) / img.width));
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(img, 0, 0, W, H);
  let data;
  try {
    data = ctx.getImageData(0, 0, W, H).data;
  } catch (e) {
    return null;
  }

  const xs = [];
  const ys = [];
  const ws = [];
  let total = 0;
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const i = (y * W + x) * 4;
      const lum = (data[i] * 0.3 + data[i + 1] * 0.59 + data[i + 2] * 0.11) / 255;
      const uvy = 1 - y / H;
      if (uvy < floor) continue;
      if (rampTo && uvy < rampTo) {
        const keep = lum > 0.75 ? 1 : (uvy - floor) / (rampTo - floor);
        if (Math.random() > keep) continue;
      }
      if (lum < minLum) continue;
      total += lum;
      xs.push(x / W);
      ys.push(1 - y / H);
      ws.push(total);
    }
  }
  if (!xs.length) return null;

  const origin = new Float32Array(count * 2);
  const rand = new Float32Array(count * 3);
  const size = new Float32Array(count);
  const part = new Float32Array(count);
  const along = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    const pick = Math.random() * total;
    let lo = 0;
    let hi = ws.length - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (ws[mid] < pick) lo = mid + 1;
      else hi = mid;
    }
    const ox = xs[lo] + (Math.random() - 0.5) / W;
    const oy = ys[lo] + (Math.random() - 0.5) / H;
    origin[i * 2] = ox;
    origin[i * 2 + 1] = oy;
    rand[i * 3] = Math.random();
    rand[i * 3 + 1] = Math.random();
    rand[i * 3 + 2] = Math.random();
    size[i] = 1.5 + Math.random() * 3.6;
    const [p, s] = opts.withParts ? classify(ox, oy) : [0, 0];
    part[i] = p;
    along[i] = s;
  }
  return { origin, rand, size, part, along, imgAspect: img.width / img.height };
}

export function createHorseIntro(opts = {}) {
  const onDone = opts.onDone || (() => {});
  // 黑幕开始淡出的同一刻通知主场景起开场镜头，车粒子与实车交接不留空档
  const onReveal = opts.onReveal || (() => {});

  const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  const small = window.innerWidth <= 800;
  const count = small ? 22000 : 60000;

  let root = null;
  let stage = null;
  let canvas = null;
  let gl = null;
  let program = null;
  let buffers = null;
  let uniform = {};
  let layers = {};
  let started = false;
  let finished = false;
  let raf = 0;
  let t0 = 0;
  let skipFade = -1;
  let seeds = null;
  let carSeeds = null;
  let revealed = false;
  let bloom = null;
  let bctx = null;
  let frameNo = 0;

  function buildDom() {
    root = document.createElement('div');
    root.id = 'horse-intro';
    root.setAttribute('aria-hidden', 'true');
    root.innerHTML = `
      <div class="hi-stage">
        <canvas class="hi-particles"></canvas>
        <canvas class="hi-bloom"></canvas>
        <div class="hi-horizon"></div>
        <div class="hi-glow"></div>
        <div class="hi-vignette"></div>
      </div>
      <div class="hi-skip">跳过 · ESC</div>`;
    document.body.appendChild(root);

    stage = root.querySelector('.hi-stage');
    canvas = root.querySelector('.hi-particles');
    bloom = root.querySelector('.hi-bloom');
    bctx = bloom.getContext('2d');
    layers = {
      horizon: root.querySelector('.hi-horizon'),
      glow: root.querySelector('.hi-glow'),
    };
  }

  function setupGL() {
    gl = canvas.getContext('webgl', {
      alpha: true,
      antialias: false,
      premultipliedAlpha: false,
      powerPreference: 'high-performance',
    });
    if (!gl) return false;

    const vs = compile(gl, gl.VERTEX_SHADER, VERT);
    const fs = compile(gl, gl.FRAGMENT_SHADER, FRAG);
    if (!vs || !fs) return false;

    program = gl.createProgram();
    gl.attachShader(program, vs);
    gl.attachShader(program, fs);
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      console.warn('[horse-intro] link:', gl.getProgramInfoLog(program));
      return false;
    }
    gl.useProgram(program);

    buffers = {
      origin: gl.createBuffer(),
      target: gl.createBuffer(),
      rand: gl.createBuffer(),
      size: gl.createBuffer(),
      part: gl.createBuffer(),
      along: gl.createBuffer(),
    };
    const upload = (buffer, data) => {
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
    };
    upload(buffers.origin, seeds.origin);
    upload(buffers.target, carSeeds?.origin || seeds.origin);
    upload(buffers.rand, seeds.rand);
    upload(buffers.size, seeds.size);
    upload(buffers.part, seeds.part);
    upload(buffers.along, seeds.along);

    const bind = (name, buffer, size) => {
      const loc = gl.getAttribLocation(program, name);
      if (loc < 0) return;
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(loc, size, gl.FLOAT, false, 0, 0);
    };
    bind('aOrigin', buffers.origin, 2);
    bind('aTarget', buffers.target, 2);
    bind('aRand', buffers.rand, 3);
    bind('aSize', buffers.size, 1);
    bind('aPart', buffers.part, 1);
    bind('aS', buffers.along, 1);

    const u = (name) => gl.getUniformLocation(program, name);
    uniform = {
      time: u('uTime'),
      dissolve: u('uDissolve'),
      morph: u('uMorph'),
      opacity: u('uOpacity'),
      alphaScale: u('uAlphaScale'),
      mirror: u('uMirror'),
      ground: u('uGround'),
      groundB: u('uGroundB'),
      fitA: u('uFitA'),
      fitB: u('uFitB'),
      dpr: u('uDpr'),
      glow: u('uGlow'),
      legAng: u('uLegAng[0]'),
      legPivot: u('uLegPivot[0]'),
      headAng: u('uHeadAng'),
      headPivot: u('uHeadPivot'),
      body: u('uBody'),
      bodyPivot: u('uBodyPivot'),
    };

    gl.disable(gl.DEPTH_TEST);
    gl.enable(gl.BLEND);
    // 加性混合：粒子叠亮而不是互相遮挡
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE);
    return true;
  }

  function resize() {
    if (!canvas) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.round(window.innerWidth * dpr);
    const h = Math.round(window.innerHeight * dpr);
    if (canvas.width === w && canvas.height === h) return;
    canvas.width = w;
    canvas.height = h;
    if (bloom) {
      bloom.width = Math.max(2, Math.round(w / 3));
      bloom.height = Math.max(2, Math.round(h / 3));
    }
    // 概念图是 contain 居中的：遮罩要按图片的实际渲染框来定
    const IMG_ASPECT = 1122 / 1402;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    let iw = vw;
    let ih = vw / IMG_ASPECT;
    if (ih > vh) { ih = vh; iw = vh * IMG_ASPECT; }
    root?.style.setProperty('--hi-img-w', `${Math.round(iw)}px`);
    root?.style.setProperty('--hi-img-h', `${Math.round(ih)}px`);

    if (gl) gl.viewport(0, 0, w, h);
  }

  function paint(t) {
    const fadeIn = ramp(t, T.fadeIn[0], T.fadeIn[1]);
    const charge = ramp(t, T.charge[0], T.charge[1]);
    const leap = easeOut(ramp(t, T.leap[0], T.leap[1]));
    const fadeOut = ramp(t, T.fadeOut[0], T.fadeOut[1]);

    // ── 奔袭：由远及近 ───────────────────────────────────────
    const phase = Math.PI * 2 * 2.3 * t;
    const scale = 0.30 + 0.70 * easeInOut(charge);
    const offX = -0.06 * (1 - charge);
    const offY = -0.03 * (1 - charge) + 0.010 * Math.sin(phase * 2) * (1 - leap) + 0.05 * leap;
    const pitch = 0.05 * Math.sin(phase + 0.5) * (1 - leap) - 0.16 * leap;

    // 跑动四腿；跃起时换成伸展姿态（前腿前伸、后腿后蹬），幅度收着，否则腿会折进躯干
    const A = 0.40 * (1 - leap);
    const legAng = new Float32Array([
      -A * Math.sin(phase) - 0.45 * leap,
      -A * Math.sin(phase + 0.9) - 0.38 * leap,
      A * Math.sin(phase + 0.4) + 0.42 * leap,
      A * Math.sin(phase + 1.3) + 0.48 * leap,
    ]);
    const headAng = 0.08 * Math.sin(phase + 0.6) * (1 - leap) - 0.18 * leap;

    // 地平线红光：奔袭时最亮，解体时收
    const horizon = easeOut(ramp(t, 0.60, 2.60)) * (1 - 0.96 * ramp(t, T.dissolve[0], T.dissolve[0] + 1.2));
    if (layers.horizon) {
      layers.horizon.style.opacity = (horizon * 0.9).toFixed(3);
      layers.horizon.style.transform = `scaleY(${(0.6 + 0.4 * horizon).toFixed(3)})`;
    }
    const glow = easeOut(ramp(t, 0.80, 3.40)) * (1 - 0.85 * ramp(t, T.dissolve[0], T.dissolve[1]));
    if (layers.glow) layers.glow.style.opacity = (glow * 0.85).toFixed(3);

    // 竖屏里 1.6 的车板会被压得很小，重生段随收敛放大一点
    const grow = small ? 0.16 : 0.03;
    if (stage) {
      const s = 1 + grow * easeOut(ramp(t, T.morph[0], T.morph[1]));
      stage.style.transform = `scale(${s.toFixed(4)})`;
    }
    if (root) root.style.opacity = String(1 - fadeOut);

    if (gl && uniform.dissolve) {
      const canvasAspect = canvas.width / canvas.height;
      const fitOf = (a) => [Math.min(1, a / canvasAspect), Math.min(1, canvasAspect / a)];
      const mr = ramp(t, T.morph[0], T.morph[1]);
      const morph = mr * mr * (3 - 2 * mr);
      const fitA = fitOf(seeds.imgAspect);
      const fitB = fitOf(carSeeds?.imgAspect || seeds.imgAspect);
      gl.useProgram(program);
      gl.uniform1f(uniform.time, t);
      gl.uniform1f(uniform.dissolve, easeIn(ramp(t, T.dissolve[0], T.dissolve[1])));
      gl.uniform1f(uniform.morph, morph);
      gl.uniform1f(uniform.opacity, fadeIn * (1 - fadeOut));
      gl.uniform2fv(uniform.fitA, fitA);
      gl.uniform2fv(uniform.fitB, fitB);
      gl.uniform1f(uniform.dpr, Math.min(window.devicePixelRatio || 1, 2));
      // 飞行段（解体 → 收拢）白热辉光：0 → 1 → 0，让中段读成「光粒子」而不是一片红雾
      const flight = ramp(t, T.dissolve[0], T.morph[1]);
      gl.uniform1f(uniform.glow, Math.sin(Math.PI * flight));
      gl.uniform1fv(uniform.legAng, legAng);
      gl.uniform2fv(uniform.legPivot, new Float32Array(LEG_PIVOTS.flat()));
      gl.uniform1f(uniform.headAng, headAng);
      gl.uniform2f(uniform.headPivot, HEAD_PIVOT[0], HEAD_PIVOT[1]);
      gl.uniform4f(uniform.body, offX, offY, scale, pitch);
      gl.uniform2f(uniform.bodyPivot, BODY_PIVOT[0], BODY_PIVOT[1]);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.uniform1f(uniform.ground, GROUND);
      gl.uniform1f(uniform.groundB, CAR_GROUND);
      gl.uniform1f(uniform.mirror, 1);
      gl.uniform1f(uniform.alphaScale, 0.10 * (1 - morph));
      gl.drawArrays(gl.POINTS, 0, count);
      gl.uniform1f(uniform.mirror, 0);
      gl.uniform1f(uniform.alphaScale, 1);
      gl.drawArrays(gl.POINTS, 0, count);

      // 隔帧把粒子层缩到 1/3 拷进 bloom 画布，CSS 负责模糊和叠加
      if (bctx && (frameNo++ & 1) === 0) {
        bctx.clearRect(0, 0, bloom.width, bloom.height);
        bctx.drawImage(canvas, 0, 0, bloom.width, bloom.height);
      }
    }
  }

  function loop(now) {
    if (finished) return;
    if (!t0) t0 = now;
    const t = (now - t0) / 1000;

    if (skipFade >= 0) {
      const k = (now - skipFade) / 280;
      if (root) root.style.opacity = String(1 - clamp01(k));
      if (k >= 1) { finish(true); return; }
      raf = requestAnimationFrame(loop);
      return;
    }

    if (t >= T.end) { finish(); return; }
    // 黑幕刚开始淡出就起开场镜头：等整层消失再起，实车会先静止一拍再动
    if (!revealed && t >= T.fadeOut[0]) { revealed = true; onReveal(); }
    paint(t);
    raf = requestAnimationFrame(loop);
  }

  function finish(immediate = false) {
    if (finished) return;
    finished = true;
    cancelAnimationFrame(raf);
    if (root) {
      if (immediate) {
        // 跳过路径已经手动淡到全黑，直接摘掉：再等 .42s 过渡会让全屏遮罩继续吞点击
        root.remove();
      } else {
        root.classList.add('is-done');
        window.setTimeout(() => root?.remove(), 420);
      }
    }
    window.removeEventListener('keydown', onKey, true);
    window.removeEventListener('resize', resize);
    onDone();
  }

  function skip() {
    if (!started || finished || skipFade >= 0) return;
    skipFade = performance.now();
  }

  function onKey(e) {
    if (e.key === 'Escape' || e.key === ' ' || e.key === 'Enter') {
      e.preventDefault();
      skip();
    }
  }

  async function start() {
    if (started) return;
    started = true;

    // 系统开了「减少动态效果」：直接交还主场景，不播
    if (reduced) { finished = true; onDone(); return; }

    buildDom();
    resize();
    window.addEventListener('resize', resize);
    window.addEventListener('keydown', onKey, true);
    root.addEventListener('pointerdown', skip);

    try {
      const [particleImg, carImg] = await Promise.all([
        loadImage(ASSETS.particle),
        loadImage(ASSETS.car),
      ]);
      seeds = sampleSeeds(particleImg, count, { floor: SEED_FLOOR, minLum: 0.085, rampTo: 0.26, withParts: true });
      // 车板：背景墙很暗，门限抬高到 0.13 只留车体与高光；轮底以下不采
      carSeeds = sampleSeeds(carImg, count, { floor: CAR_FLOOR, minLum: 0.13 });
      if (!carSeeds) console.warn('[horse-intro] 车板采样为空，第 04 幕退化为原地保持');
    } catch (error) {
      console.warn('[horse-intro] 素材加载失败，跳过入场:', error);
      finish();
      return;
    }

    // WebGL 起不来就直接交还，不阻塞流程
    if (!seeds || !setupGL()) {
      gl = null;
      finish();
      return;
    }

    root.classList.add('is-live');
    raf = requestAnimationFrame(loop);
  }

  return {
    start,
    skip,
    get active() { return started && !finished; },
    get progress() { return t0 ? Math.min(1, (performance.now() - t0) / 1000 / T.end) : 0; },
  };
}
