// 自动演示 · 导演序列 v3（13 镜 / 6 章 / 52.93s）
//
// 结构与 v2 的差别：这里采用摄影侧锁定的 13 镜总表 —— 长镜带接入段（开场→尾部→车头→轮→门），
// 需要硬切的只有门、方向盘、换房间/回英雄。导演只做「绝对时钟 + 章节 + cue」，
// 相机只由 ctx.playShot() 写入（内部 rig.play），不在导演里插值。
//
// 关键纪律：
//  · 所有 cue 用绝对秒；shot.light 是死数据，布光必须发 cue。
//  · 连续接（cut:false）由 rig 按当前速度接上；硬切（cut:true）先 rig.snap 再播。
//  · 换房间在章节/镜头槽位执行，不在 cue 里调 enterSpace（它会 stopTour）。
//  · 章节跳过用 prepareChapter 重建目标章状态，再播该章第一镜。

const k = (t, pos, target, fov) => ({ t, pos, target, fov });
const DURATION = 52.93;

const SHOTS = {
  reelOpen: {
    id: 'reelOpen', duration: 5.2, framing: 0,
    keys: [
      k(0.00, [-4.55, 0.52, -5.35], [-0.30, 0.60, -1.55], 33),
      k(1.55, [-4.95, 0.72, -4.95], [-0.22, 0.62, -1.35], 32),
      k(2.85, [-5.05, 0.98, -4.15], [-0.12, 0.62, -1.15], 31),
      k(4.00, [-2.40, 0.86, -3.85], [0.05, 0.64, -2.00], 30),
      k(5.00, [1.55, 0.80, -3.85], [0.34, 0.66, -2.02], 29),
      k(5.20, [1.55, 0.80, -3.85], [0.34, 0.66, -2.02], 29),
    ],
  },
  reelTail: {
    id: 'reelTail', duration: 4.4, framing: 0,
    escape: [2.62, 1.22, 0.85],
    keys: [
      k(0.00, [3.35, 1.05, 4.95], [0.03, 0.55, 1.95], 30),
      k(1.20, [3.20, 1.08, 5.20], [0.03, 0.55, 1.95], 31),
      k(2.40, [3.05, 1.10, 5.35], [0.03, 0.50, 1.95], 31),
      k(3.60, [3.05, 1.10, 5.35], [0.03, 0.50, 1.95], 31),
      k(4.40, [3.05, 1.10, 5.35], [0.03, 0.50, 1.95], 31),
    ],
  },
  reelBeam: {
    id: 'reelBeam', duration: 3.0, framing: 0,
    keys: [
      k(0.00, [4.20, 1.50, -5.80], [0.05, 0.70, -2.00], 30),
      k(1.50, [3.30, 1.30, -5.00], [0.05, 0.68, -2.00], 29.5),
      k(2.30, [2.70, 1.18, -4.20], [0.10, 0.68, -2.00], 29),
      k(3.00, [2.55, 1.16, -3.60], [0.10, 0.70, -2.00], 28),
    ],
  },
  wheelFR: {
    id: 'wheelFR', duration: 2.6, framing: 0,
    keys: [
      k(0.00, [3.85, 0.96, -2.85], [0.92, 0.52, -1.38], 30),
      k(0.95, [3.08, 0.64, -2.16], [0.88, 0.42, -1.23], 26),
      k(1.85, [2.98, 0.62, -2.06], [0.878, 0.415, -1.225], 25.6),
      k(2.20, [2.98, 0.62, -2.06], [0.878, 0.415, -1.225], 25.6),
      k(2.60, [2.98, 0.62, -2.06], [0.878, 0.415, -1.225], 25.6),
    ],
  },
  doorL: {
    id: 'doorL', duration: 3.0, framing: 0,
    keys: [
      k(0.00, [-4.05, 1.30, -2.95], [-0.72, 0.86, -0.45], 33),
      k(1.05, [-3.20, 1.17, -2.10], [-0.80, 0.84, -0.10], 29),
      k(2.05, [-3.08, 1.14, -2.00], [-0.80, 0.84, -0.08], 28.5),
      k(3.00, [-3.08, 1.14, -2.00], [-0.80, 0.84, -0.08], 28.5),
    ],
  },
  cockpit: {
    id: 'cockpit', duration: 3.75, framing: 0,
    keys: [
      k(0.00, [-3.40, 1.35, -2.40], [-0.80, 0.86, -0.20], 33),
      k(0.85, [-1.82, 1.20, -1.10], [-0.50, 0.84, -0.85], 38),
      k(1.78, [-0.90, 1.10, -0.36], [-0.34, 0.855, -1.30], 43),
      k(2.82, [-0.42, 1.05, 0.18], [-0.28, 0.85, -1.62], 47),
      k(3.75, [-0.395, 1.045, 0.22], [-0.28, 0.85, -1.62], 47),
    ],
  },
  steering: {
    id: 'steering', duration: 2.4, framing: 0,
    keys: [
      k(0.00, [-1.55, 1.30, -0.72], [-0.42, 0.90, -0.46], 36),
      k(0.95, [-1.02, 1.21, 0.42], [-0.36, 0.875, -0.44], 34),
      k(1.70, [-0.96, 1.195, 0.50], [-0.355, 0.875, -0.44], 33.5),
      k(2.40, [-0.96, 1.195, 0.50], [-0.355, 0.875, -0.44], 33.5),
    ],
  },
  reelExit: {
    id: 'reelExit', duration: 1.8, framing: 0,
    escape: [-2.32, 1.24, 0.05],
    keys: [
      k(0.00, [-2.60, 1.45, 0.86], [-0.15, 0.92, -0.70], 40),
      k(0.45, [-2.78, 1.55, 1.28], [0.00, 1.00, 0.55], 36),
      k(1.00, [-2.76, 1.61, 1.60], [0.00, 1.06, 1.42], 34),
      k(1.60, [-2.76, 1.62, 1.62], [0.00, 1.08, 1.50], 34),
      k(1.80, [-2.76, 1.62, 1.62], [0.00, 1.08, 1.50], 34),
    ],
  },
  engine: {
    id: 'engine', duration: 3.1, framing: 0,
    keys: [
      k(0.00, [3.15, 3.15, 4.30], [0.12, 1.05, 1.58], 33),
      k(1.15, [1.72, 2.88, 2.96], [0.02, 1.02, 1.46], 30),
      k(2.15, [1.42, 2.74, 2.72], [0.02, 1.02, 1.44], 29.5),
      k(3.10, [1.42, 2.74, 2.72], [0.02, 1.02, 1.44], 29.5),
    ],
  },
  reelExplode: {
    id: 'reelExplode', duration: 3.6, framing: 0,
    keys: [
      k(0.00, [4.60, 1.62, -5.60], [0, 0.55, -0.10], 31),
      k(1.10, [4.72, 1.56, -5.72], [0, 0.55, -0.08], 30.5),
      k(2.90, [4.80, 1.52, -5.85], [0, 0.55, -0.05], 30),
      k(3.60, [4.80, 1.52, -5.85], [0, 0.55, -0.05], 30),
    ],
  },
  xrayPush: {
    id: 'xrayPush', duration: 3.8, framing: 0,
    keys: [
      k(0.00, [7.35, 4.35, -7.55], [0, 0.55, 0], 33),
      k(0.90, [6.80, 4.05, -6.95], [0, 0.55, 0], 32.5),
      k(1.00, [6.78, 4.02, -6.92], [0, 0.55, 0], 32.5),
      k(2.60, [6.78, 4.02, -6.92], [0, 0.55, 0], 32.5),
      k(3.40, [5.95, 3.35, -5.95], [0, 0.58, 0], 32),
      k(3.80, [5.40, 2.95, -5.35], [0, 0.58, 0], 31.5),
    ],
  },
  aero: {
    id: 'aero', duration: 3.6, framing: 0,
    keys: [
      k(0.00, [5.55, 0.74, -7.25], [0, 0.58, -0.60], 29),
      k(1.65, [4.75, 0.66, -6.35], [0, 0.58, -0.50], 28),
      k(3.00, [4.56, 0.645, -6.12], [0, 0.58, -0.50], 28),
      k(3.60, [4.56, 0.645, -6.12], [0, 0.58, -0.50], 28),
    ],
  },
  reelHero: {
    id: 'reelHero', duration: 3.9, framing: 0,
    keys: [
      k(0.00, [-6.30, 1.45, -7.55], [0, 0.52, -0.02], 32),
      k(1.15, [-5.55, 1.24, -6.65], [0, 0.52, -0.05], 31),
      k(2.15, [-5.40, 1.21, -6.48], [0, 0.52, -0.02], 31),
      k(3.00, [-5.40, 1.21, -6.48], [0, 0.52, -0.02], 31),
      k(3.90, [-5.40, 1.21, -6.48], [0, 0.52, -0.02], 31),
    ],
  },
};

const CHAPTERS = [
  { start: 0.00, cn: '初光', en: 'FIRST LIGHT', copy: '光先到，车才存在。', shot: 0 },
  { start: 5.20, cn: '点火', en: 'IGNITION', copy: '十二缸之前，先有一声心跳。', shot: 1 },
  { start: 10.80, cn: '光·轮·门', en: 'LIGHT · WHEEL · DOOR', copy: '门开的那一刻，它从展品变成驾驶座。', shot: 2 },
  { start: 21.94, cn: '座舱', en: 'COCKPIT', copy: '坐进去，才听见它真正的呼吸。', shot: 5 },
  { start: 28.43, cn: '心脏', en: 'HEART', copy: '热不是特效，是这台机器正在工作。', shot: 7 },
  { start: 41.63, cn: '解剖', en: 'DISSECTION', copy: '先看见它怎么站在一起，再看见它为什么能跑。', shot: 10 },
  { start: 45.43, cn: '风洞', en: 'AERO', copy: '空气也有形状。', shot: 11 },
  { start: 49.03, cn: '归位', en: 'RETURN', copy: '它还是那辆车，只是你已经靠近过它。', shot: 12 },
];

// cut:false = 由 rig 从当前机位接上（长镜/侧移/跨车顶）
// cut:true  = 先 rig.snap 到首帧，再播（门、方向盘、换房间、回英雄）
const SLOTS = [
  { at: 0.00, id: 'reelOpen', cut: true, space: 'showroom', mood: 'gallery' },
  { at: 5.20, id: 'reelTail', cut: false, space: 'showroom', mood: 'gallery' },
  { at: 10.80, id: 'reelBeam', cut: false, space: 'showroom', mood: 'gallery' },
  { at: 16.00, id: 'wheelFR', cut: false, space: 'showroom', mood: 'studio' },
  { at: 18.94, id: 'doorL', cut: true, space: 'showroom', mood: 'studio' },
  { at: 21.94, id: 'cockpit', cut: false, space: null, mood: 'gallery' },
  { at: 26.03, id: 'steering', cut: true, space: null, mood: 'gallery' },
  { at: 28.43, id: 'reelExit', cut: false, space: null, mood: 'gallery' },
  { at: 31.01, id: 'engine', cut: false, space: 'showroom', mood: 'gallery' },
  { at: 35.83, id: 'reelExplode', cut: false, space: 'showroom', mood: 'gallery' },
  { at: 41.63, id: 'xrayPush', cut: true, space: 'engineering', mood: 'gallery' },
  { at: 45.43, id: 'aero', cut: true, space: 'aero', mood: 'gallery' },
  { at: 49.03, id: 'reelHero', cut: true, space: 'showroom', mood: 'gallery' },
];

const CUES = [
  { at: 0.05, do: 'light', args: { preset: 'silhouette' } },
  { at: 1.40, do: 'light', args: { preset: 'stage' } },
  { at: 5.30, do: 'light', args: { preset: 'exhaust' } },
  { at: 6.40, do: 'light', args: { preset: 'exhaust' } },
  { at: 6.55, do: 'engine', args: { on: true } },
  { at: 8.95, do: 'throttle', args: { held: true } },
  { at: 9.60, do: 'throttle', args: { held: false } },
  { at: 10.00, do: 'light', args: { preset: 'headlight' } },
  { at: 13.45, do: 'headlight', args: { side: null, mode: 1 } },
  { at: 16.69, do: 'spin', args: { part: 'wheel.FR' } },
  { at: 17.79, do: 'spin', args: { part: null } },
  { at: 18.99, do: 'door', args: { side: 'left', open: true } },
  { at: 19.24, do: 'light', args: { preset: 'door' } },
  { at: 23.40, do: 'space', args: { id: 'cockpit' } },
  { at: 22.90, do: 'light', args: { preset: 'cockpit' } },
  { at: 27.03, do: 'throttle', args: { held: true } },
  { at: 27.73, do: 'throttle', args: { held: false } },
  { at: 29.36, do: 'light', args: { preset: 'engine' } },
  { at: 30.51, do: 'door', args: { side: 'left', open: false } },
  { at: 33.58, do: 'engineFocus', args: { on: true } },
  { at: 38.03, do: 'engineFocus', args: { on: false } },
  { at: 38.08, do: 'light', args: { preset: 'hero' } },
  { at: 37.50, do: 'headlight', args: { side: null, mode: 0 } },
  { at: 38.23, do: 'explode', args: { on: true } },
  { at: 41.73, do: 'light', args: { preset: 'stage' } },
  { at: 43.13, do: 'mode', args: { mode: 'blueprint' } },
  { at: 44.00, do: 'explode', args: { on: false } },
  { at: 45.43, do: 'headlight', args: { side: null, mode: 0 } },
  { at: 45.63, do: 'light', args: { preset: 'stage' } },
  { at: 46.30, do: 'engine', args: { on: false } },
  { at: 46.80, do: 'headlight', args: { side: null, mode: 0 } },
  { at: 47.93, do: 'light', args: { preset: 'silhouette' } },
  { at: 49.48, do: 'light', args: { preset: 'stage' } },
];

const pad = (n) => String(n).padStart(2, '0');

export function createDirector(ctx) {
  const root = document.getElementById('director');
  const elIndex = document.getElementById('dc-index');
  const elTitle = document.getElementById('dc-title');
  const elSub = document.getElementById('dc-sub');
  const elFill = document.getElementById('dc-fill');
  const elChapters = document.getElementById('dc-chapters');
  const elEnd = document.getElementById('dc-end');
  const elSkip = document.getElementById('dc-skip');
  const elFade = document.getElementById('dc-fade');
  const elCaption = root?.querySelector('.dc-caption');

  let active = false;
  let totalTime = 0;
  let shotIndex = -1;
  let cueIndex = 0;
  let chapterIndex = -1;
  let swapTimer = 0;

  function paintCaption(chapter) {
    if (elIndex) elIndex.textContent = `${pad(chapterIndex + 1)} / ${pad(CHAPTERS.length)}`;
    if (elTitle) elTitle.textContent = chapter?.cn || '';
    if (elSub) elSub.textContent = `${chapter?.en || ''} · ${chapter?.copy || ''}`;
    if (elChapters) [...elChapters.children].forEach((dot, i) => dot.classList.toggle('active', i === chapterIndex));
  }

  function showCaption(chapter, instant = false) {
    if (!elCaption) return;
    if (instant) { paintCaption(chapter); elCaption.classList.remove('is-out'); return; }
    elCaption.classList.add('is-out');
    clearTimeout(swapTimer);
    swapTimer = setTimeout(() => { paintCaption(chapter); elCaption.classList.remove('is-out'); }, 220);
  }

  function buildChapters() {
    if (!elChapters) return;
    elChapters.replaceChildren();
    CHAPTERS.forEach((chapter, i) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'dc-chapter';
      b.title = `${chapter.cn} · ${chapter.en}`;
      b.innerHTML = `<i></i><span>${pad(i + 1)}</span>`;
      b.addEventListener('click', () => gotoChapter(i));
      elChapters.append(b);
    });
  }

  function startShot(index) {
    const slot = SLOTS[index];
    if (!slot) return;
    shotIndex = index;
    const shot = SHOTS[slot.id];
    if (!shot) return;
    if (slot.space) ctx.space?.(slot.space);
    if (slot.mood) ctx.mood?.(slot.mood);
    ctx.playShot?.(shot, { cut: Boolean(slot.cut) });
  }

  function fire(cue) {
    const args = cue.args || {};
    switch (cue.do) {
      case 'light': ctx.light?.(args.preset, args.weight); break;
      case 'engine': ctx.engine?.(Boolean(args.on)); break;
      case 'throttle': ctx.throttle?.(Boolean(args.held)); break;
      case 'door': ctx.door?.(args.side, Boolean(args.open)); break;
      case 'headlight': ctx.headlight?.(args.side ?? null, args.mode ?? 0); break;
      case 'engineFocus': ctx.engineFocus?.(Boolean(args.on)); break;
      case 'explode': ctx.explode?.(Boolean(args.on)); break;
      case 'mode': ctx.mode?.(args.mode, { quick: Boolean(args.quick) }); break;
      case 'space': ctx.space?.(args.id); break;
      case 'mood': ctx.mood?.(args.id); break;
      case 'spin': ctx.spin?.(args.part || null); break;
      default: break;
    }
  }

  function updateChapter() {
    let next = -1;
    for (let i = 0; i < CHAPTERS.length; i++) {
      if (totalTime + 1e-4 >= CHAPTERS[i].start) next = i; else break;
    }
    if (next !== chapterIndex) {
      chapterIndex = next;
      if (next >= 0) showCaption(CHAPTERS[next]);
    }
  }

  function frame(dt) {
    if (!active) return;
    totalTime += dt;
    if (totalTime >= DURATION) { finish(); return; }
    updateChapter();
    while (shotIndex + 1 < SLOTS.length && totalTime + 1e-4 >= SLOTS[shotIndex + 1].at) startShot(shotIndex + 1);
    while (cueIndex < CUES.length && totalTime + 1e-4 >= CUES[cueIndex].at) { fire(CUES[cueIndex]); cueIndex += 1; }
    if (elFill) elFill.style.width = `${Math.min(100, (totalTime / DURATION) * 100).toFixed(2)}%`;
    if (elEnd) elEnd.classList.toggle('is-on', totalTime >= 50.0);
    if (elCaption) elCaption.classList.toggle('is-out', totalTime >= 49.55);
    if (elChapters) elChapters.style.opacity = totalTime >= 49.55 ? '0' : '1';
    if (elIndex) elIndex.style.opacity = totalTime >= 49.55 ? '0' : '1';
    if (elSkip) elSkip.style.display = totalTime >= 49.55 ? 'none' : '';
    if (elIndex) elIndex.style.opacity = totalTime >= 49.55 ? '0' : '1';
    if (elSkip) elSkip.style.display = totalTime >= 49.55 ? 'none' : '';
    if (elFade) elFade.style.opacity = String(Math.max(0, Math.min(1, (totalTime - 51.4) / 1.5)));
  }

  function start(chapter = 0) {
    if (active) return true;
    active = true;
    totalTime = Math.max(0, CHAPTERS[chapter]?.start || 0);
    chapterIndex = -1;
    shotIndex = -1;
    cueIndex = CUES.findIndex((c) => c.at >= totalTime);
    if (cueIndex < 0) cueIndex = CUES.length;
    buildChapters();
    if (root) root.hidden = false;
    document.documentElement.classList.add('director-on');
    if (elEnd) elEnd.classList.remove('is-on');
    if (elFade) elFade.style.opacity = '0';
    if (elFill) elFill.style.width = '0%';
    if (elIndex) elIndex.style.opacity = '1';
    if (elChapters) elChapters.style.opacity = '1';
    if (elSkip) elSkip.style.display = '';
    if (elCaption) elCaption.classList.remove('is-out');
    if (elIndex) elIndex.style.opacity = '1';
    if (elChapters) elChapters.style.opacity = '1';
    if (elSkip) elSkip.style.display = '';
    if (elCaption) elCaption.classList.remove('is-out');
    startShot(CHAPTERS[chapter]?.shot ?? 0);
    showCaption(CHAPTERS[chapter] || CHAPTERS[0], true);
    return true;
  }

  function stop({ restore = true } = {}) {
    if (!active) return false;
    active = false;
    clearTimeout(swapTimer);
    if (root) root.hidden = true;
    document.documentElement.classList.remove('director-on');
    if (restore) ctx.restore?.();
    return false;
  }

  function finish() { stop({ restore: false }); ctx.onEnd?.(); }

  function handoff() {
    if (!active) return false;
    active = false;
    clearTimeout(swapTimer);
    if (root) root.hidden = true;
    document.documentElement.classList.remove('director-on');
    ctx.handoff?.();
    return true;
  }

  function gotoChapter(index) {
    if (index < 0 || index >= CHAPTERS.length) return false;
    if (!active) return start(index);
    ctx.prepareChapter?.(index);
    totalTime = CHAPTERS[index].start;
    chapterIndex = -1;
    cueIndex = CUES.findIndex((c) => c.at >= totalTime);
    if (cueIndex < 0) cueIndex = CUES.length;
    shotIndex = CHAPTERS[index].shot - 1;
    startShot(CHAPTERS[index].shot);
    updateChapter();
    if (elEnd) elEnd.classList.remove('is-on');
    if (elFade) elFade.style.opacity = '0';
    return true;
  }

  function skipChapter() {
    const next = Math.min(CHAPTERS.length - 1, (chapterIndex < 0 ? 0 : chapterIndex) + 1);
    return gotoChapter(next);
  }

  function toggle() {
    if (!active) { start(0); return true; }
    stop();
    return false;
  }

  return {
    start, stop, toggle, skipChapter, gotoChapter,
    update: frame,
    handoff,
    isActive: () => active,
    current: () => (active ? { chapter: chapterIndex, shot: shotIndex, time: totalTime, duration: DURATION } : null),
    chapters: CHAPTERS.map((c) => ({ cn: c.cn, en: c.en, start: c.start })),
    shots: SLOTS.map((s) => ({ id: s.id, at: s.at })),
    total: DURATION,
  };
}
