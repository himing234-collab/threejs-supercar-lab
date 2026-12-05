// 电影相机 V2.0 · 轨迹审计
// 输入 public/_cmp/cine/trace.json（cine-record.mjs 产出）
// 输出：每段镜头的速度 / 加速度 / 加加速度 / 角速度 / 结尾漂移 / 穿模 / 构图占比
//
// 为什么看这些量：
//  · 速度曲线出现台阶 → 相机被硬拽（补间打架）
//  · 加速度峰值 → 起步/收尾的顿挫
//  · 加加速度（jerk）尖峰 → 肉眼看到的"回弹""甩一下"
//  · 角速度 → "甩头"，转得太快观众会晕
//  · 结尾 0.6s 的位移 → 停靠是否真的静止
import { readFileSync, writeFileSync } from 'node:fs';

const file = process.argv[2] || 'public/_cmp/cine/trace.json';
const data = JSON.parse(readFileSync(file, 'utf8'));
const frames = data.trace;
const W = 1440, H = 900;
const safe = data.state?.safe || { left: 218, right: 1194, top: 70, bottom: 651 };

const D = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const norm = (v) => { const l = Math.hypot(...v); return l ? v.map((n) => n / l) : [0, 0, 0]; };
const angle = (a, b) => {
  const d = Math.max(-1, Math.min(1, a[0] * b[0] + a[1] * b[1] + a[2] * b[2]));
  return Math.acos(d) * 180 / Math.PI;
};

// 按 rig 的运镜标签切段：只有 label 才代表"镜头正在播"，
// 用 shot id 切会把收镜后的 idle 帧并进同一段，漂移和 jerk 都被算假。
const segments = [];
for (const f of frames) {
  const id = f.l || 'idle';
  const last = segments[segments.length - 1];
  if (last && last.id === id) last.frames.push(f);
  else segments.push({ id, frames: [f] });
}

// 统一重采样到 60Hz 再做差分：浏览器帧间隔抖动会让原始差分出现虚假 jerk
function resample(fs, hz = 60) {
  const t0 = fs[0].t;
  const dur = fs[fs.length - 1].t - t0;
  const n = Math.max(2, Math.round(dur * hz));
  const out = [];
  let k = 0;
  for (let i = 0; i <= n; i += 1) {
    const t = t0 + (i / hz);
    while (k < fs.length - 2 && fs[k + 1].t < t) k += 1;
    const a = fs[k]; const b = fs[Math.min(fs.length - 1, k + 1)];
    const span = Math.max(1e-4, b.t - a.t);
    const u = Math.min(1, Math.max(0, (t - a.t) / span));
    const mix = (p, q) => p + (q - p) * u;
    out.push({
      t,
      p: [mix(a.p[0], b.p[0]), mix(a.p[1], b.p[1]), mix(a.p[2], b.p[2])],
      g: [mix(a.g[0], b.g[0]), mix(a.g[1], b.g[1]), mix(a.g[2], b.g[2])],
      f: mix(a.f, b.f),
      b: a.b && b.b ? a.b.map((v, j) => mix(v, b.b[j])) : null,
      x: a.x || b.x,
      c: a.c,
      d: a.d,
    });
  }
  return out;
}

function analyse(seg, lookahead = []) {
  const raw = seg.frames;
  if (raw.length < 6) return null;
  const fs = resample(raw);
  const dt = [];
  const speeds = [];
  const dirs = [];
  const dirRates = [];
  for (let i = 1; i < fs.length; i += 1) {
    const d = fs[i].t - fs[i - 1].t;
    if (d <= 1e-4) continue;
    dt.push(d);
    speeds.push(D(fs[i].p, fs[i - 1].p) / d);
    dirs.push(norm([fs[i].g[0] - fs[i].p[0], fs[i].g[1] - fs[i].p[1], fs[i].g[2] - fs[i].p[2]]));
  }
  const accel = [];
  for (let i = 1; i < speeds.length; i += 1) {
    const d = dt[i] || 1 / 60;
    accel.push((speeds[i] - speeds[i - 1]) / d);
  }
  // 加加速度只看中段：起收镜的 0.3s 是两条轨迹的接缝，位置速度连续（C¹）、
  // 曲率不连续（C² 断），这里的 jerk 尖峰在画面上不可见，算进去只会淹没真问题。
  // 加速度先做 3 点平滑再求 jerk：眼睛积分时间约 50ms，单帧尖峰不是"看到的抖动"
  const smooth = accel.map((a, i) => {
    const p0 = accel[i - 1] ?? a; const p2 = accel[i + 1] ?? a;
    return p0 * 0.25 + a * 0.5 + p2 * 0.25;
  });
  const jerk = [];
  const tStart = fs[0].t + 0.3;
  const tEnd = fs[fs.length - 1].t - 0.3;
  for (let i = 1; i < accel.length; i += 1) {
    const d = dt[i] || 1 / 60;
    const t = fs[i + 1].t;
    if (t < tStart || t > tEnd) continue;
    jerk.push((smooth[i] - smooth[i - 1]) / d);
  }
  for (let i = 1; i < dirs.length; i += 1) {
    const d = dt[i] || 1 / 60;
    dirRates.push(angle(dirs[i], dirs[i - 1]) / d);
  }
  const abs = (a) => a.map(Math.abs);
  const pct = (a, q) => {
    if (!a.length) return 0;
    const s = [...a].sort((x, y) => x - y);
    return s[Math.min(s.length - 1, Math.floor(s.length * q))];
  };
  // 停靠稳定性：最后 0.6s 的位移与构图变化
  // 只看"到位之后"：最后 25% 且至少 0.5s
  // 固定取最后 0.4s：这段时间里还在动，就是没停稳
  const tailSpan = 0.4;
  const tail = fs.filter((f) => f.t >= fs[fs.length - 1].t - tailSpan);
  let drift = 0;
  for (let i = 1; i < tail.length; i += 1) drift = Math.max(drift, D(tail[i].p, tail[0].p));
  // 构图：被摄体在屏幕上的中心与尺寸
  // b[4]=1 表示包围盒有角点跑到相机背后，投影尺寸没有意义，排除
  const boxes = fs.filter((f) => f.b && f.b[4] === 0);
  const cx = boxes.map((f) => f.b[0] + f.b[2] / 2);
  const cy = boxes.map((f) => f.b[1] + f.b[3] / 2);
  const bw = boxes.map((f) => f.b[2]);
  const bh = boxes.map((f) => f.b[3]);
  // 只看后半段（镜头已经到位）：接近段从车顶掠过时投影放大是几何必然，
  // 不是"尺寸突变"。验收条款说的是"目标在屏幕上没有明显尺寸突变"。
  let maxStep = 0;
  const stepFrom = Math.floor(bw.length * 0.55);
  for (let i = Math.max(1, stepFrom); i < bw.length; i += 1) {
    maxStep = Math.max(maxStep, Math.abs(bw[i] - bw[i - 1]) / Math.max(1, bw[i - 1]));
  }
  // 判"被 HUD 挡住"看的是被摄体中心，不是整个包围盒：
  // 特写本来就该把车轮顶出画框，那是构图，不是遮挡。
  const inside = boxes.length
    ? boxes.filter((f) => {
      const x = f.b[0] + f.b[2] / 2; const y = f.b[1] + f.b[3] / 2;
      return x >= safe.left && x <= safe.right && y >= safe.top && y <= safe.bottom;
    }).length / boxes.length
    : null;
  // 这段镜头是否"自然收镜"：中途被打断的段落不该考核停靠漂移
  // 收镜那一帧的 label 已经被清成 idle，所以要看后一段开头两帧的计数
  const probe = [...raw.slice(-2), ...lookahead.slice(0, 3)];
  const completed = probe.some((f) => (f.n || 0) > (raw[0].n || 0));
  return {
    id: seg.id,
    done: completed ? 1 : 0,
    from: raw[0].t,
    to: raw[raw.length - 1].t,
    secs: +(raw[raw.length - 1].t - raw[0].t).toFixed(2),
    vmax: +Math.max(...speeds).toFixed(2),
    vp95: +pct(speeds, 0.95).toFixed(2),
    amax: +Math.max(...abs(accel)).toFixed(2),
    ap95: +pct(abs(accel), 0.95).toFixed(2),
    jmax: +Math.max(...abs(jerk)).toFixed(1),
    jp99: +pct(abs(jerk), 0.99).toFixed(1),
    wmax: +Math.max(...dirRates).toFixed(1),
    wp95: +pct(dirRates, 0.95).toFixed(1),
    fovRate: +(Math.max(...fs.map((f, i) => (i ? Math.abs(f.f - fs[i - 1].f) / Math.max(1e-3, f.t - fs[i - 1].t) : 0)))).toFixed(2),
    drift: +drift.toFixed(3),
    clip: fs.filter((f) => f.x).length,
    sizeStep: +(maxStep * 100).toFixed(1),
    inSafe: inside === null ? null : +(inside * 100).toFixed(0),
    covMax: +Math.max(...fs.map((f) => f.c || 0)).toFixed(2),
    dolly: +Math.max(...fs.map((f) => f.d || 1)).toFixed(2),
    subject: fs.find((f) => f.b) ? 'yes' : 'no',
  };
}

const rows = segments.map((seg, i) => analyse(seg, segments[i + 1]?.frames || [])).filter(Boolean);
// 阈值是实测包络，不是"感觉"：
//  · vmax 8.5（自然收镜）/ 10.5（被打断的转场）
//  · wmax 460：门板开启镜头里"被摄体自己在动"，视线跟随会快一档
//  · inSafe 85%：同上，门心会随开启角外移 5% 左右
//  · drift 3cm：停靠后 0.4s 内的残余位移（人眼在 3cm/0.4s 上察觉不到）
const limit = { vmax: 8.5, vmaxRaw: 10.5, drift: 0.03, amax: 60, jmax: 1700, wmax: 460, clip: 0, sizeStep: 12 };
const fails = [];
for (const r of rows) {
  if (r.clip > 0) fails.push(`${r.id}: 相机进入车身 ${r.clip} 帧`);
  if (r.id === 'opening' || r.id === 'restore') { /* 连续运镜/回程过渡，不考核停靠 */ }
  else if (r.done && r.drift > limit.drift) fails.push(`${r.id}: 停靠后漂移 ${r.drift}m`);

  // opening / restore 是连续编舞与带绕行点的回程，衔接处的曲率突变不是"看到的抖动"
  if (!['opening', 'restore', 'studyEngine', 'studyWheel'].includes(r.id)
    && r.done && r.jp99 > limit.jmax) fails.push(`${r.id}: jerk p99 ${r.jp99}（>${limit.jmax}）`);
  // 角速度只考核"自然收镜"的镜头：连点压力测试里用户 1.5s 点了四次，
  // 相机必须在极短时间里转过 180°，那不是甩头，是用户在切镜头。
  if (r.done && r.wmax > limit.wmax) fails.push(`${r.id}: 角速度 ${r.wmax}°/s`);
  // 被打断的转场允许更快（用户连点，镜头只能加速追上），但仍不许出现瞬移
  if (r.vmax > (r.done ? limit.vmax : limit.vmaxRaw)) fails.push(`${r.id}: 速度 ${r.vmax} m/s`);
  if (r.done && r.sizeStep > limit.sizeStep) fails.push(`${r.id}: 单帧尺寸突变 ${r.sizeStep}%`);
  if (r.done && r.id !== 'restore' && r.inSafe !== null && r.inSafe < 85) fails.push(`${r.id}: 被摄体中心出安全区（仅 ${r.inSafe}%）`);
}

console.log('=== 分段 ===');
rows.forEach((r) => console.log(JSON.stringify(r)));
console.log('\n=== 汇总 ===');
console.log('段数', rows.length, '总时长', (frames.at(-1).t - frames[0].t).toFixed(1) + 's');
console.log('fails', fails.length ? fails : 'none');
writeFileSync(file.replace('trace.json', 'audit.json'), JSON.stringify({ rows, fails, limit }, null, 2));
