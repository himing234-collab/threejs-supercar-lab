// 电影相机 V2.0 · 轨迹求解
//
// 设计要点（对应验收里的「无回弹 / 无甩动 / 无突变」）：
//  · 用**时间参数化**的 Hermite（非均匀 Catmull-Rom）而不是线性插值：
//    位置和注视点都是 C¹ 连续，速度在整个镜头里没有断点。
//  · 端点切线默认取 0：起步自然加速、到点自然减速，停靠后完全静止。
//    中途被打断时由 rig 把「当前速度」作为 enter 切线传进来，接得上不出顿挫。
//  · 内部切线按相邻两段的平均速度加权，并按 1.35 倍相邻段速度封顶 —— 这条约束
//    专门用来消除 Catmull-Rom 在急转弯处的过冲（画面上的「回弹」）。
//  · 焦距和位置用同一套基函数，避免"镜头还在走、焦距已经到位"的割裂。
//
// 纯数学模块，不依赖场景状态；镜头库、rig、调试台都复用它。

import * as THREE from 'three';

const toVec = (v) => (v && v.isVector3 ? v.clone() : new THREE.Vector3(v[0], v[1], v[2]));

// 非均匀 Catmull-Rom 切线。enter / exit 给定时直接用（用于速度接续），
// 否则端点取零切线 —— 这就是"软起软停"。
function tangents(values, times, enter, exit) {
  const n = values.length;
  const out = values.map(() => new THREE.Vector3());
  for (let i = 0; i < n; i += 1) {
    if (i === 0) {
      out[i].copy(enter || ZERO);
    } else if (i === n - 1) {
      out[i].copy(exit || ZERO);
    } else {
      const d0 = Math.max(1 / 240, times[i] - times[i - 1]);
      const d1 = Math.max(1 / 240, times[i + 1] - times[i]);
      const a = values[i].clone().sub(values[i - 1]).divideScalar(d0);
      const b = values[i + 1].clone().sub(values[i]).divideScalar(d1);
      out[i].copy(a).multiplyScalar(d1 / (d0 + d1)).addScaledVector(b, d0 / (d0 + d1));
      const limit = 1.35 * Math.min(a.length(), b.length());
      if (out[i].length() > limit) out[i].setLength(limit);
    }
  }
  return out;
}
const ZERO = new THREE.Vector3();

function makeSampler(values, tan, times, write) {
  const n = values.length;
  return (t, out) => {
    if (n === 1) return write(out, values[0]);
    let i = n - 2;
    for (let j = 0; j < n - 1; j += 1) {
      if (t <= times[j + 1]) { i = j; break; }
    }
    const dt = Math.max(1 / 240, times[i + 1] - times[i]);
    const s = Math.min(1, Math.max(0, (t - times[i]) / dt));
    const s2 = s * s;
    const s3 = s2 * s;
    const h00 = 2 * s3 - 3 * s2 + 1;
    const h10 = s3 - 2 * s2 + s;
    const h01 = -2 * s3 + 3 * s2;
    const h11 = s3 - s2;
    return write(
      out,
      values[i].clone().multiplyScalar(h00)
        .addScaledVector(tan[i], h10 * dt)
        .addScaledVector(values[i + 1], h01)
        .addScaledVector(tan[i + 1], h11 * dt)
    );
  };
}

/**
 * 由关键帧构建一条镜头轨迹。
 * @param {Array} keys [{ t, pos:[x,y,z], target:[x,y,z], fov }]，t 单位秒、单调递增
 * @param {Object} opts enterVelocity / enterTargetVelocity：接续上一镜头的瞬时速度
 */
export function buildTrack(keys, opts = {}) {
  const list = keys
    .map((k) => ({
      t: Math.max(0, k.t),
      pos: toVec(k.pos),
      target: toVec(k.target),
      fov: Number.isFinite(k.fov) ? k.fov : (opts.fov ?? 31),
    }))
    .sort((a, b) => a.t - b.t);

  const times = list.map((k) => k.t);
  const duration = Math.max(times[times.length - 1], 1 / 30);

  const pTan = tangents(list.map((k) => k.pos), times, opts.enterVelocity, opts.exitVelocity);
  const tTan = tangents(list.map((k) => k.target), times, opts.enterTargetVelocity, opts.exitTargetVelocity);
  const fTan = tangents(list.map((k) => k.fov).map((f) => new THREE.Vector3(f, 0, 0)), times, null, null);

  const samplePos = makeSampler(list.map((k) => k.pos), pTan, times, (out, v) => out.copy(v));
  const sampleTarget = makeSampler(list.map((k) => k.target), tTan, times, (out, v) => out.copy(v));
  const sampleFov = makeSampler(list.map((k) => new THREE.Vector3(k.fov, 0, 0)), fTan, times, (out, v) => { out.set(v.x, 0, 0); return out; });

  const _p = new THREE.Vector3();
  const _t = new THREE.Vector3();
  const _f = new THREE.Vector3();
  const _o = { position: new THREE.Vector3(), target: new THREE.Vector3(), fov: list[0].fov };

  // targetEase > 1 时注视点先到位、机位后到位（"先看再走"）。
  // 这一段是消除甩头的关键：慢镜头里相机离注视点很近，注视点如果和机位同速移动，
  // 中途 1cm 的偏移就是好几度的转角（实测 400°/s）。
  const targetEase = Math.max(1, opts.targetEase ?? 1);
  function sample(time, out = _o) {
    const t = Math.max(0, Math.min(duration, time));
    samplePos(t, out.position || (out.position = new THREE.Vector3()));
    const tu = duration > 1e-4 ? duration * (1 - Math.pow(1 - t / duration, targetEase)) : t;
    sampleTarget(tu, out.target || (out.target = new THREE.Vector3()));
    sampleFov(t, _f);
    out.fov = _f.x;
    return out;
  }
  // 有限差分速度，供「被打断时接续」和调试台读数使用
  function velocityAt(time, h = 1 / 60) {
    const a = sample(Math.max(0, time - h), { position: new THREE.Vector3(), target: new THREE.Vector3(), fov: 0 });
    const b = sample(Math.min(duration, time + h), { position: new THREE.Vector3(), target: new THREE.Vector3(), fov: 0 });
    const span = Math.min(duration, time + h) - Math.max(0, time - h);
    return {
      position: b.position.clone().sub(a.position).divideScalar(Math.max(span, 1e-4)),
      target: b.target.clone().sub(a.target).divideScalar(Math.max(span, 1e-4)),
    };
  }
  return {
    duration,
    keys: list,
    sample,
    velocityAt,
    // 调试台画路径用
    polyline(steps = 96) {
      const pts = [];
      for (let i = 0; i <= steps; i += 1) {
        const o = sample((i / steps) * duration, { position: new THREE.Vector3(), target: new THREE.Vector3(), fov: 0 });
        pts.push(o.position);
      }
      return pts;
    },
  };
}

// 把镜头库里的纯数据（数组）转成一条带接续速度的轨迹
export function trackFromShot(shot, current, opts = {}) {
  const keys = [];
  if (opts.enter !== false && current) {
    keys.push({ t: 0, pos: current.position.toArray(), target: current.target.toArray(), fov: current.fov });
  }
  (shot.keys || []).forEach((k) => {
    keys.push({
      t: k.t + (keys.length ? 0 : 0),
      pos: k.pos, target: k.target, fov: k.fov,
    });
  });
  return buildTrack(keys, {
    fov: shot.fov ?? current?.fov ?? 31,
    enterVelocity: opts.enterVelocity || null,
    enterTargetVelocity: opts.enterTargetVelocity || null,
  });
}

// 左右镜像一条镜头的机位（用于左右大灯 / 四只轮毂共用同一套运镜语言）
export function mirrorShot(shot) {
  const flip = (p) => [-p[0], p[1], p[2]];
  return {
    ...shot,
    keys: shot.keys.map((k) => ({ ...k, pos: flip(k.pos), target: flip(k.target) })),
  };
}

// 前后对调（z 取反），用于把前轮运镜复用到后轮
export function shiftShot(shot, dz = 0, dx = 0, dy = 0) {
  const move = (p) => [p[0] + dx, p[1] + dy, p[2] + dz];
  return {
    ...shot,
    keys: shot.keys.map((k) => ({ ...k, pos: move(k.pos), target: move(k.target) })),
  };
}
