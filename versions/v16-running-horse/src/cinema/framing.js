// 电影相机 V2.0 · HUD 安全区与构图求解
//
// 验收里「HUD 不遮挡重要零件」「目标没有尺寸突变」两条在这里落地：
//  · readSafeRect 每帧量一次面板的包围盒（不读 innerWidth 之外的东西），
//    得到画面里真正"干净"的矩形：左目录 / 右参数 / 底部控制台 / 顶栏都扣掉。
//  · solveComposition 把被摄体的投影中心推到安全区中心（平移注视点，不动相机姿态），
//    再按投影包围盒做一次"只许后退"的推拉，保证特写不会顶出安全区。
//  · 全部在临时相机上算，不改真实相机状态，出错也不会污染画面。

import * as THREE from 'three';

const tmp = new THREE.PerspectiveCamera();
const _corner = new THREE.Vector3();
const _center = new THREE.Vector3();
const _right = new THREE.Vector3();
const _up = new THREE.Vector3();
const _proj = new THREE.Vector3();

// 只把「真的会盖住画面」的结构面板算进来。
// 标题 / 页脚 / 模型署名是装饰：它们在聚焦时本来就会淡出（[data-focus] .hero-title），
// 把它们算进安全区会把可用高度砍掉 90px，特写被迫后撤，构图反而变差。
const PANELS = [
  '.components-panel',
  '.specs-panel',
  '.command-dock',
  '.topbar',
];

// 结构面板（目录/参数/控制台）即使被开场遮幅淡出，位置也要照常计入安全区：
// 否则开场时量出"整屏"，缓存下来后所有零件特写都会按整屏居中。
function visibleRect(el, structural = false) {
  if (!el) return null;
  const style = getComputedStyle(el);
  if (style.display === 'none' || style.visibility === 'hidden') return null;
  if (!structural && Number(style.opacity || 1) < 0.12) return null;
  const r = el.getBoundingClientRect();
  if (r.width < 12 || r.height < 12) return null;
  if (r.right <= 8 || r.left >= innerWidth - 8) return null;
  return r;
}

let cached = null;
let cachedKey = '';
/**
 * 安全区（CSS 像素）。insets 用于开场遮幅等临时遮挡。
 * 结果按「窗口尺寸 + 面板矩形」缓存，面板动画期间每帧重算也只是一次布局读取。
 */
export function readSafeRect(insets = null) {
  const w = innerWidth;
  const h = innerHeight;
  let left = w * 0.03;
  let right = w * 0.97;
  let top = h * 0.05;
  let bottom = h * 0.95;
  // 缓存键带上 html 的 class：进出开场遮幅会改变面板的可见性
  const key = `${w}x${h}:${document.documentElement.className}`;
  if (cached && cachedKey === key) {
    ({ left, right, top, bottom } = cached);
  } else {
    for (const sel of PANELS) {
      const r = visibleRect(document.querySelector(sel), true);
      if (!r) continue;
      // 触屏抽屉态：面板贴在边缘之外，不作为遮挡
      // 贴边判据要严格：居中的标题栏曾经因为 right < 0.62w 被当成左侧面板，
      // 把 left 推到 833，安全区宽度归零后整段退化。
      const docksLeft = r.left < w * 0.22 && r.right < w * 0.45;
      const docksRight = r.right > w * 0.78 && r.left > w * 0.55;
      const docksBottom = r.top > h * 0.5 && r.left < w * 0.45;
      const docksTop = r.bottom < h * 0.25;
      if (docksLeft && r.right > left) left = r.right;
      if (docksRight && r.left < right) right = r.left;
      if (docksTop && r.bottom > top) top = r.bottom;
      if (docksBottom && r.top < bottom) bottom = r.top;
    }
    // 保底：任何情况下都留出一块能用的中心区
    if (right - left < w * 0.3) { left = w * 0.06; right = w * 0.94; }
    if (bottom - top < h * 0.3) { top = h * 0.08; bottom = h * 0.92; }
    cached = { left, right, top, bottom };
    cachedKey = key;
  }
  const rect = { left, right, top, bottom };
  if (insets) {
    rect.left += insets.left || 0;
    rect.right -= insets.right || 0;
    rect.top += insets.top || 0;
    rect.bottom -= insets.bottom || 0;
  }
  return rect;
}

export function invalidateSafeRect() { cached = null; cachedKey = ''; }

/**
 * 按安全区修正一个机位。
 * @param {Object} pose { position, target, fov } —— 会被就地修改
 * @param {THREE.Box3|null} box 被摄体包围盒
 * @param {Object} safe readSafeRect() 的结果
 * @param {Object} opts weight 平移权重 / fit 占安全区比例 / dolly 是否允许后撤
 * @returns {Object} 度量：coverage 占比、dolly 倍率
 */
export function solveComposition(pose, box, safe, opts = {}) {
  if (!box || box.isEmpty()) return { coverage: 0, dolly: 1 };
  const weight = opts.weight ?? 0.88;
  const fit = opts.fit ?? 1.25;
  const allowDolly = opts.dolly !== false;

  tmp.fov = pose.fov;
  tmp.aspect = innerWidth / innerHeight;
  tmp.near = 0.05;
  tmp.far = 120;
  tmp.position.copy(pose.position);
  tmp.up.set(0, 1, 0);
  tmp.lookAt(pose.target);
  tmp.updateMatrixWorld(true);
  tmp.updateProjectionMatrix();

  box.getCenter(_center);
  const originTarget = pose.target.clone();
  // 安全区中心 → NDC
  const cx = (((safe.left + safe.right) * 0.5) / innerWidth) * 2 - 1;
  const cy = 1 - (((safe.top + safe.bottom) * 0.5) / innerHeight) * 2;

  // 被摄体在相机背后 / 几乎贴着相机时，投影会跑到无穷远。
  // 排气镜头的起飞段（从座舱里往车尾飞）踩过这个坑：NDC 冲到 14，
  // 平移量被当成修正量反复叠加，两帧就把机位甩到车外去。
  // 相机空间里前方是 −Z。被摄体越靠近相机（甚至转到背后），投影越不可靠：
  // 直接"一刀切"会让平移量在某一帧突然从 1m 掉到 0，画面就是一次甩头。
  // 这里按深度做 0→1 的平滑淡入，越近越不修正。
  const depth = -_center.clone().applyMatrix4(tmp.matrixWorldInverse).z;
  if (!Number.isFinite(depth) || depth < 0.42) return { coverage: 0, dolly: 1 };
  const trust = THREE.MathUtils.smoothstep(depth, 0.42, 1.8);

  for (let pass = 0; pass < 2; pass += 1) {
    _proj.copy(_center).project(tmp);
    if (!Number.isFinite(_proj.x) || !Number.isFinite(_proj.y)) break;
    const dx = THREE.MathUtils.clamp((cx - _proj.x) * weight * trust, -1.4, 1.4);
    const dy = THREE.MathUtils.clamp((cy - _proj.y) * weight * trust, -1.4, 1.4);
    if (Math.abs(dx) < 1e-4 && Math.abs(dy) < 1e-4) break;
    const dist = tmp.position.distanceTo(_center);
    const halfH = Math.tan(THREE.MathUtils.degToRad(tmp.fov * 0.5)) * dist;
    const halfW = halfH * tmp.aspect;
    _right.setFromMatrixColumn(tmp.matrixWorld, 0);
    _up.setFromMatrixColumn(tmp.matrixWorld, 1);
    // 符号：把注视点沿 +right 移动会让画面整体右转，被摄体在屏幕上的 x 反而变小。
    // 所以要把 NDC 往 +x 推，注视点必须往 −right 走 —— 第一版写反了，
    // 偏差被当成修正量累加，两帧就把机位甩到车外（实测 NDC 冲到 17）。
    pose.target.addScaledVector(_right, -dx * halfW).addScaledVector(_up, -dy * halfH);
    tmp.lookAt(pose.target);
    tmp.updateMatrixWorld(true);
  }

  // 平移总量封顶 1.0m：偏移修正一旦在边缘帧被放大，会被误当成"还差得远"，
  // 注视点就会漂到地板下面（实测到过 y=−0.25）。1m 足够把零件推到安全区中心。
  const pan = pose.target.clone().sub(originTarget);
  if (pan.length() > 1.0) pose.target.copy(originTarget).add(pan.setLength(1.0));

  // 投影包围盒 → 屏幕尺寸，超了安全区就"只许后退"
  let minX = Infinity; let maxX = -Infinity; let minY = Infinity; let maxY = -Infinity;
  for (let i = 0; i < 8; i += 1) {
    _corner.set(
      i & 1 ? box.max.x : box.min.x,
      i & 2 ? box.max.y : box.min.y,
      i & 4 ? box.max.z : box.min.z
    ).project(tmp);
    minX = Math.min(minX, _corner.x); maxX = Math.max(maxX, _corner.x);
    minY = Math.min(minY, _corner.y); maxY = Math.max(maxY, _corner.y);
  }
  const safeW = ((safe.right - safe.left) / innerWidth) * 2;
  const safeH = ((safe.bottom - safe.top) / innerHeight) * 2;
  const coverW = (maxX - minX) / safeW;
  const coverH = (maxY - minY) / safeH;
  const coverage = Math.max(coverW, coverH);

  // 需要后退多少：这里只**报告**，不直接改机位。
  // 由 rig 按帧阻尼施加 —— 覆盖率在阈值附近抖动时，直接改机位会让相机
  // 一帧内前后跳 30%，表现为明显的"抽一下"。
  const dolly = allowDolly && coverage > fit ? Math.min(1.5, coverage / fit) : 1;
  return { coverage, dolly };
}
