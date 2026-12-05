// 电影相机 V2.0 · CameraRig
//
// 全场唯一的相机权威。以前 scene.js 里同时存在 shotState（P0 弧线镜头）、
// cameraTween（视角补间）、OrbitControls 三套写入者，谁后跑谁赢 —— 连点零件时
// 会出现「补间把镜头拽回去」的拉扯。现在统一成：
//   用户交还（controls）  ←→  rig 播放（track）
// 播放期间 controls.enabled=false 且**跳过** controls.update()，物理上不存在争抢。
//
// 三条硬约束：
//  1. 起播必须从「当前位姿」出发，并把当前速度当作切向 —— 打断再接不会顿一下。
//  2. 结束即静止：轨迹末帧速度收敛到 0，停靠后不再有任何漂移。
//  3. 交接不跳变：release / restore 都把 OrbitControls 的球坐标重建在当前位姿上。

import * as THREE from 'three';
import { buildTrack } from './spline.js';
import { solveComposition } from './framing.js';

const _v = new THREE.Vector3();
const _w = new THREE.Vector3();
const MAX_ENTER_SPEED = 5.5;

// 同时接受 Vector3 / [x,y,z] / {x,y,z}，镜头库是纯数据，不该被迫 import three
const norm = (v) => (v instanceof THREE.Vector3
  ? v.clone()
  : new THREE.Vector3(v.x ?? v[0], v.y ?? v[1], v.z ?? v[2]));

export function createCameraRig({ camera, controls, baseFov, getSafeRect }) {
  // 车身包围盒由 main 在模型加载完之后注入（scene 不持有车辆）
  let getBox = null;
  let track = null;
  let elapsed = 0;
  let active = false;
  let label = '';
  let onDone = null;
  let framingBox = null;
  let framingWeight = 0;
  let framingDolly = true;
  let framingFit = 1.25;
  let dollySmooth = 1;
  let finishedCount = 0;
  let metrics = { coverage: 0, dolly: 1, step: 0 };

  const pose = { position: new THREE.Vector3(), target: new THREE.Vector3(), fov: baseFov() };
  const velocity = new THREE.Vector3();
  const targetVelocity = new THREE.Vector3();
  const lastPosition = new THREE.Vector3();
  let defaultMin = controls.minDistance;
  let lastStep = 0;
  let lastLead = 0;
  let cueShift = 0;
  let heldFov = baseFov();

  const clampSpeed = (v) => {
    if (v.length() > MAX_ENTER_SPEED) v.setLength(MAX_ENTER_SPEED);
    return v;
  };

  function capture() {
    return {
      position: camera.position.clone(),
      target: controls.target.clone(),
      fov: camera.fov,
    };
  }

  function applyPose(p) {
    heldFov = p.fov;
    camera.position.copy(p.position);
    controls.target.copy(p.target);
    camera.up.set(0, 1, 0);
    camera.lookAt(p.target);
    if (Math.abs(camera.fov - p.fov) > 0.002) {
      camera.fov = p.fov;
      camera.updateProjectionMatrix();
    }
  }

  // 两个机位之间如果是"穿过车身"的直线，插一个绕行的中间帧
  function guardKey(from, to, t, lift = 0.55, radius = 3.1) {
    const mid = from.clone().add(to).multiplyScalar(0.5);
    const radial = new THREE.Vector3(mid.x, 0, mid.z);
    if (radial.length() < radius) {
      if (radial.lengthSq() < 1e-4) radial.set(1, 0, 1);
      mid.copy(radial.setLength(radius));
      mid.y = Math.max(from.y, to.y) * 0.5 + lift;
    }
    return { t, pos: mid.toArray(), target: to.toArray(), fov: to.fov ?? camera.fov };
  }

  /**
   * 播放一条镜头。
   * @param {Object} shot 镜头库条目（纯数据）
   * @param {Object} opts box / onDone / fromCurrent / cue handler 由 director 负责
   */
  function play(shot, opts = {}) {
    if (!shot || !Array.isArray(shot.keys) || !shot.keys.length) return null;
    const current = capture();
    const keys = [];
    let lead = 0;
    let escape = 0;

    // 每段飞行的时长按"距离 ÷ 目标速度"给，不写死：
    // 固定时长会让 5.5m 的绕行变成 13 m/s 的冲刺（实测）。
    const LEG_SPEED = 3.7;
    const legTime = (d, lo, hi) => THREE.MathUtils.clamp((d - 0.3) / LEG_SPEED, Math.max(lo, 0.34), hi);
    const dist3 = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);

    if (opts.fromCurrent !== false) {
      keys.push({ t: 0, pos: current.position.toArray(), target: current.target.toArray(), fov: current.fov });
      const first = shot.keys[0];
      const carBox = getBox ? getBox('car') : null;
      const inside = carBox ? carBox.clone().expandByScalar(0.08).containsPoint(current.position) : false;
      const a = current.position.toArray();
      // 座舱镜头收在车里。下一条镜头如果直接从车里起飞，路径必然穿过车身
      // （实测排气镜头从驾驶位到车尾，整段都贴着舱盖）。先从门洞退到车外。
      if (inside) {
        const out = shot.escape
          ? shot.escape
          : [current.position.x < 0 ? -2.45 : 2.45, 1.18, current.position.z];
        escape = legTime(dist3(a, out), 0.3, 2.4);
        keys.push({ t: escape, pos: out, target: current.target.toArray(), fov: current.fov });
      } else if (shot.escape && dist3(a, first.pos) > 2.4) {
        // 起终点分处车身两侧时直线一定穿车，用镜头自带的绕行点绕过去
        const mid = [(a[0] + first.pos[0]) / 2, (a[1] + first.pos[1]) / 2, (a[2] + first.pos[2]) / 2];
        if (Math.hypot(mid[0], mid[2]) < 2.05 && (a[0] * first.pos[0] < 0 || a[2] * first.pos[2] < 0)) {
          escape = legTime(dist3(a, shot.escape), 0.3, 2.4);
          keys.push({ t: escape, pos: shot.escape, target: current.target.toArray(), fov: current.fov });
        }
      }
      const anchor = keys[keys.length - 1].pos;
      lead = escape + legTime(dist3(anchor, first.pos), 0.16, 2.2);
    }
    shot.keys.forEach((f) => {
      keys.push({
        t: f.t + lead,
        pos: f.pos,
        target: f.target,
        fov: Number.isFinite(f.fov) ? f.fov : current.fov,
      });
    });

    const wasActive = active;
    track = buildTrack(keys, {
      fov: current.fov,
      enterVelocity: wasActive ? clampSpeed(velocity.clone()) : null,
      enterTargetVelocity: wasActive ? clampSpeed(targetVelocity.clone()) : null,
      targetEase: opts.targetEase ?? 1,
    });
    elapsed = 0;
    active = true;
    label = shot.id || '';
    lastLead = lead;
    cueShift = lead;
    onDone = opts.onDone || null;
    framingBox = opts.box || null;
    framingWeight = opts.framing ?? shot.framing ?? 0;
    framingDolly = opts.dolly !== false;
    framingFit = opts.fit ?? 1.25;
    dollySmooth = 1;
    lastPosition.copy(camera.position);
    lastStep = 0;
    defaultMin = Math.max(defaultMin, 2.15);
    // 播放期间把轨道控制彻底关掉：既不吃指针，也不在 update 里改半径
    controls.enabled = false;
    controls.autoRotate = false;
    return track;
  }

  function finish() {
    active = false;
    finishedCount += 1;
    track = null;
    velocity.set(0, 0, 0);
    targetVelocity.set(0, 0, 0);
    const cb = onDone;
    onDone = null;
    const dist = camera.position.distanceTo(controls.target);
    // 停靠距离常常小于默认 2.15m，交接时必须把下限放宽，否则下一帧
    // OrbitControls.update() 会按 minDistance 把相机硬推出去（老版本踩过）。
    controls.minDistance = Math.min(defaultMin, Math.max(0.35, dist * 0.92));
    controls.enabled = true;
    controls.update();
    label = '';
    if (cb) cb();
  }

  function update(dt) {
    if (!active || !track) return false;
    elapsed += dt;
    const t = Math.min(elapsed, track.duration);
    track.sample(t, pose);

    if (framingBox && framingWeight > 0 && getSafeRect) {
      const safe = getSafeRect();
      if (safe) {
        metrics = solveComposition(pose, framingBox, safe, {
          weight: framingWeight,
          fit: framingFit,
          dolly: framingDolly,
        });
        // 阻尼施加推拉：目标覆盖率变化再快，机位也只按 ~3/s 的速率后撤
        const want = framingDolly ? metrics.dolly : 1;
        dollySmooth += (want - dollySmooth) * (1 - Math.exp(-dt * 3.2));
        if (Math.abs(dollySmooth - 1) > 0.002 && framingDolly) {
          _v.subVectors(pose.position, pose.target).multiplyScalar(dollySmooth);
          pose.position.copy(pose.target).add(_v);
        } else {
          dollySmooth = 1;
        }
      }
    } else {
      metrics = { coverage: 0, dolly: 1 };
    }

    applyPose(pose);

    if (dt > 1e-4) {
      _v.subVectors(camera.position, lastPosition).divideScalar(dt);
      lastStep = _v.length();
      // 指数平滑：单帧抖动（掉帧、framing 修正）不该被当成"速度"传给下一镜
      velocity.lerp(_v, 1 - Math.exp(-dt * 12));
      _w.subVectors(pose.target, controls.target).divideScalar(dt);
    }
    lastPosition.copy(camera.position);

    if (elapsed >= track.duration - 1e-4) { finish(); return false; }
    return true;
  }

  function stop({ handoff = true } = {}) {
    if (!active) return false;
    active = false;
    track = null;
    onDone = null;
    velocity.set(0, 0, 0);
    if (handoff) {
      const dist = camera.position.distanceTo(controls.target);
      controls.minDistance = Math.min(defaultMin, Math.max(0.35, dist * 0.92));
      controls.enabled = true;
      controls.update();
    }
    label = '';
    return true;
  }

  // 交还控制权：保持当前机位，把 minDistance 恢复成常规值（用户可继续缩放）
  function release() {
    stop({ handoff: true });
    controls.minDistance = defaultMin;
  }

  function jump(p, { keepMin = false } = {}) {
    active = false;
    track = null;
    onDone = null;
    lastLead = 0;
    velocity.set(0, 0, 0);
    applyPose({ position: norm(p.position), target: norm(p.target), fov: p.fov ?? baseFov() });
    controls.enabled = true;
    if (!keepMin) controls.minDistance = defaultMin;
    controls.update();
  }

  // 回到某个快照：中间插一个抬起的绕行帧，避免回程从车身里穿过去
  function restore(snapshot, opts = {}) {
    if (!snapshot) return null;
    const current = capture();
    // 回程时长按距离给：从制图台回整车有 9m，固定 1.05s 会变成 9m/s 的冲刺
    // 回程时长按**绕行路径**给：从制图台回整车 9m、从特写回整车 2m，
    // 同一个 1.05s 会一边冲刺一边拖沓；只按直线算又会漏掉绕行段。
    const mid = guardKey(current.position, snapshot.position, 0.5, 0.5, 3.2);
    const span = current.position.distanceTo(snapshot.position);
    const midPoint = mid && mid.pos ? new THREE.Vector3(mid.pos[0], mid.pos[1], mid.pos[2]) : null;
    const detour = midPoint
      ? current.position.distanceTo(midPoint) + midPoint.distanceTo(snapshot.position)
      : span;
    const duration = opts.duration ?? THREE.MathUtils.clamp(Math.max(span, detour * 0.8) / 3.2, 0.95, 3.0);
    const keys = [
      { t: 0, pos: current.position.toArray(), target: current.target.toArray(), fov: current.fov },
      guardKey(current.position, snapshot.position, duration * 0.48, 0.5, 3.2),
      { t: duration, pos: snapshot.position.toArray(), target: snapshot.target.toArray(), fov: snapshot.fov },
    ];
    // guardKey 的 target 用了终点，会提前转头；回程改成也跟着插值更自然
    keys[1].target = current.target.clone().lerp(snapshot.target, 0.5).toArray();
    track = buildTrack(keys, {
      fov: current.fov,
      enterVelocity: active ? clampSpeed(velocity.clone()) : null,
    });
    elapsed = 0;
    active = true;
    label = 'restore';
    onDone = opts.onDone || null;
    framingBox = null;
    framingWeight = 0;
    lastPosition.copy(camera.position);
    controls.enabled = false;
    controls.autoRotate = false;
    return track;
  }

  // 视角预设之间的补间（方向盘罗盘、导演序列的切视角都走这里）
  function moveTo(position, target, duration = 1.2, opts = {}) {
    const current = capture();
    const dest = new THREE.Vector3(...position);
    const dstTarget = new THREE.Vector3(...target);
    const keys = [
      { t: 0, pos: current.position.toArray(), target: current.target.toArray(), fov: current.fov },
    ];
    // 远距离 + 路径贴车 → 插一个外扩的中间帧，避免直线穿过车身
    const span = current.position.distanceTo(dest);
    if (span > 2.2) {
      const mid = guardKey(current.position, dest, duration * 0.5, 0.4, opts.radius ?? 3.0);
      mid.target = current.target.clone().lerp(dstTarget, 0.5).toArray();
      mid.fov = THREE.MathUtils.lerp(current.fov, opts.fov ?? current.fov, 0.5);
      keys.push(mid);
    }
    keys.push({ t: duration, pos: dest.toArray(), target: dstTarget.toArray(), fov: opts.fov ?? current.fov });
    track = buildTrack(keys, { fov: current.fov });
    elapsed = 0;
    active = true;
    label = opts.label || 'view';
    lastLead = 0;
    onDone = opts.onDone || null;
    framingBox = opts.box || null;
    framingWeight = opts.framing ?? 0;
    lastPosition.copy(camera.position);
    controls.enabled = false;
    controls.autoRotate = false;
    return track;
  }

  // 硬切：把当前位姿直接放到目标关键帧，不建轨迹、不调 controls.update()
  // （jump 会 update 一次，特写落位可能被 minDistance 夹半径，第一帧会弹）
  function snap(key) {
    active = false;
    track = null;
    onDone = null;
    lastLead = 0;
    cueShift = 0;
    velocity.set(0, 0, 0);
    targetVelocity.set(0, 0, 0);
    lastStep = 0;
    framingBox = null;
    framingWeight = 0;
    label = '';
    applyPose({
      position: norm(key.pos),
      target: norm(key.target),
      fov: Number.isFinite(key.fov) ? key.fov : baseFov(),
    });
    controls.enabled = false;
    controls.minDistance = 0.35;
    return true;
  }

  // 交还前沿当前切线做 0.28s 指数减速：用户一拖动不会从 3.7m/s 直接冻结
  function settle(duration = 0.28) {
    if (!active || !track) return false;
    const current = capture();
    const v = velocity.clone();
    const end = current.position.clone().addScaledVector(v, duration * 0.32);
    const keys = [
      { t: 0, pos: current.position.toArray(), target: current.target.toArray(), fov: current.fov },
      { t: duration, pos: end.toArray(), target: current.target.toArray(), fov: current.fov },
    ];
    track = buildTrack(keys, { fov: current.fov, enterVelocity: v, enterTargetVelocity: targetVelocity.clone() });
    elapsed = 0;
    label = 'settle';
    lastLead = 0;
    cueShift = 0;
    onDone = () => {
      const dist = camera.position.distanceTo(controls.target);
      controls.minDistance = Math.min(defaultMin, Math.max(0.35, dist * 0.92));
      controls.enabled = true;
      controls.update();
      label = '';
    };
    framingBox = null;
    framingWeight = 0;
    lastPosition.copy(camera.position);
    controls.enabled = false;
    return true;
  }

  // 瞬时推拉（拆解、分层时用），不算镜头
  function nudge(factor) {
    if (active) return null;
    _v.subVectors(camera.position, controls.target);
    _v.setLength(THREE.MathUtils.clamp(_v.length() * factor, 0.45, 13));
    camera.position.copy(controls.target).add(_v);
    camera.lookAt(controls.target);
    controls.update();
    return _v.length();
  }

  return {
    play, stop, release, jump, restore, moveTo, nudge, update,
    snap, settle,
    capture,
    isActive: () => active,
    label: () => label,
    lead: () => lastLead,
    heldFov: () => heldFov,
    cueShift: () => cueShift,
    progress: () => (track ? Math.min(1, elapsed / track.duration) : 0),
    duration: () => track?.duration ?? 0,
    time: () => elapsed,
    speed: () => velocity.length(),
    finished: () => finishedCount,
    metrics: () => metrics,
    step: () => lastStep,
    setDefaultMin(v) { defaultMin = v; },
    setBoxProvider(fn) { getBox = fn; },
    get controls() { return controls; },
  };
}
