// 电影相机 V2.0 · CinematicDirector
//
// 只管「什么时候放哪条镜头、什么时候做什么动作、HUD 什么时候进」。
// 相机怎么走由 rig 负责，机位长什么样由镜头库负责 —— 三层各管一件事，
// 所以任意一层都可以单独替换（也是能导出 JSON 的前提）。
//
// 动作提示（cues）按 rig 的真实播放时间触发，不另起一套计时器：
// 掉帧时动作会和画面一起变慢，不会出现"车已经点火、镜头还在半路"。

import { SHOT_LIBRARY, SHOT_ORDER, partShotId } from './shots.js';

const pad = (n) => String(n).padStart(2, '0');

export function createCinematicDirector({ rig, boxFor, runCue, onFinish, onSkip }) {
  const root = document.getElementById('cine');
  const elLabel = document.getElementById('cine-label');
  const elMeta = document.getElementById('cine-meta');
  const elFill = document.getElementById('cine-fill');
  const elTitle = document.getElementById('cine-title');
  const elSkip = document.getElementById('cine-skip');

  let current = null;      // { shot, cues:[{at, do, args, fired}], lead }
  let queue = [];
  let active = false;
  let opening = false;
  let cueIndex = 0;
  let lastId = null;

  function setHudVisible(on) {
    document.documentElement.classList.toggle('cine-ui', !!on);
  }
  function setChrome(on) {
    document.documentElement.classList.toggle('cine-chrome', !!on);
  }
  function setPanelVisible(on) {
    document.documentElement.classList.toggle('cine-hud', !!on);
  }

  function paint(shot, extra = '') {
    if (elLabel) elLabel.textContent = shot?.cn || '';
    if (elMeta) elMeta.textContent = `${shot?.en || ''}${extra ? ` · ${extra}` : ''}`;
  }

  function begin(shotId, opts = {}) {
    const shot = SHOT_LIBRARY[shotId];
    if (!shot) return null;
    const lead = opts.lead ?? null;
    const box = boxFor ? boxFor(shot.subject) : null;
    const track = rig.play(shot, {
      box,
      framing: opts.framing ?? shot.framing ?? 0,
      fromCurrent: opts.fromCurrent !== false,
      // 不做自动推拉：机位距离是逐帧标定的，覆盖率在"接近段"必然超标，
      // 自动后撤会和运镜叠加成 11 m/s 的冲刺（实测）。只保留平移做 HUD 居中。
      dolly: false,
      // 注视点与机位同步（1.0）：试过 1.9 的"先看再走"，
      // 反而把起步段的转角压缩了 1.9 倍，座舱带入镜时甩到 560°/s。
      targetEase: 1,
      onDone: () => { /* 由 update 统一收尾 */ },
    });
    if (!track) return null;
    current = {
      shot,
      lead: rig.lead ? rig.lead() : 0,
      cues: (shot.cues || []).map((c) => ({ ...c, fired: false })),
      total: track.duration,
    };
    active = true;
    cueIndex = 0;
    lastId = shotId;
    if (opts.hud !== false) setHudVisible(true);
    setChrome(Boolean(opts.title));
    setPanelVisible(Boolean(opts.panelsHidden));
    paint(shot);
    if (elFill) elFill.style.width = '0%';
    if (root) root.hidden = false;
    if (elTitle) elTitle.classList.toggle('is-on', Boolean(opts.title));
    if (elSkip) elSkip.classList.toggle('is-on', Boolean(opts.skippable));
    return current;
  }

  /** 播放单条镜头（目录点击、调试台、自动化都走这里） */
  function playShot(shotId, opts = {}) {
    opening = Boolean(opts.opening);
    queue = [];
    const shot = SHOT_LIBRARY[shotId];
    if (!shot) return false;
    if (opening) {
      // 开场从镜头库的第一帧起步：先落到起点，再开始播，避免 loader 一消失就先飞一段
      const first = shot.keys[0];
      rig.jump({ position: vec(first.pos), target: vec(first.target), fov: first.fov }, { keepMin: true });
    }
    return Boolean(begin(shotId, {
      title: opening,
      skippable: opening,
      panelsHidden: opening,
      hud: true,
      framing: shot.framing,
    }));
  }

  /** 连续播放（导演序列 / 自动化）。后一条从当前位置接，不需要黑场过渡。 */
  function playSequence(ids, opts = {}) {
    opening = Boolean(opts.opening);
    queue = ids.slice(1);
    const first = ids[0];
    if (opening) {
      const shot = SHOT_LIBRARY[first];
      const f = shot?.keys[0];
      if (f) rig.jump({ position: vec(f.pos), target: vec(f.target), fov: f.fov }, { keepMin: true });
    }
    return Boolean(begin(first, {
      title: opening, skippable: opening, panelsHidden: opening, hud: true,
    }));
  }

  function next() {
    if (!queue.length) { finish(); return; }
    const id = queue.shift();
    begin(id, { hud: true });
  }

  function finish() {
    active = false;
    current = null;
    queue = [];
    setHudVisible(false);
    setChrome(false);
    setPanelVisible(false);
    if (root) root.hidden = true;
    if (elTitle) elTitle.classList.remove('is-on');
    if (elSkip) elSkip.classList.remove('is-on');
    const wasOpening = opening;
    opening = false;
    onFinish?.(wasOpening);
  }

  function abort() {
    if (!active) return false;
    active = false;
    current = null;
    queue = [];
    rig.stop({ handoff: true });
    setHudVisible(false);
    setChrome(false);
    setPanelVisible(false);
    if (root) root.hidden = true;
    if (elTitle) elTitle.classList.remove('is-on');
    if (elSkip) elSkip.classList.remove('is-on');
    opening = false;
    return true;
  }

  function skip() {
    if (!active || !opening) return false;
    abort();
    onSkip?.();
    return true;
  }

  function update() {
    if (!active) return;
    if (!rig.isActive()) { next(); return; }
    const t = rig.time();
    if (current) {
      const cues = current.cues;
      // cue 的时间是"镜头内时间"，接入段（lead/escape）之后才真正开始，
      // 所以统一加 cueShift，动作和画面才不会错开。
      const shift = rig.cueShift ? rig.cueShift() : current.lead;
      while (cueIndex < cues.length && t >= cues[cueIndex].at + shift) {
        const cue = cues[cueIndex];
        if (!cue.fired) {
          cue.fired = true;
          // hud / title 属于导演自己的场记板，不发给场景
          if (cue.do === 'title') {
            elTitle?.classList.toggle('is-on', Boolean(cue.args?.on));
          } else if (cue.do === 'hud') {
            // on=true：进开场（遮幅 + 片名，常驻面板退场）；on=false：HUD 淡入
            const on = Boolean(cue.args?.on);
            if (on) {
              // 开场已经由 begin() 铺好遮幅与面板显隐，这里只负责片名淡入
              elTitle?.classList.add('is-on');
            } else {
              // HUD 淡入：遮幅收起、常驻面板回来、片名退场
              setChrome(false);
              setPanelVisible(false);
              elTitle?.classList.remove('is-on');
            }
          } else {
            runCue?.(cue.do, cue.args || {});
          }
        }
        cueIndex += 1;
      }
      if (elFill) elFill.style.width = `${Math.min(100, (t / current.total) * 100).toFixed(1)}%`;
      const rem = Math.max(0, current.total - t);
      if (elMeta && current.shot) {
        elMeta.textContent = `${current.shot.en} · T${rem.toFixed(1)}s`;
      }
    }
  }

  return {
    playShot,
    playSequence,
    update,
    abort,
    skip,
    isActive: () => active,
    isOpening: () => active && opening,
    shotId: () => lastId,
    state: () => ({
      active, opening, shot: current?.shot?.id || null, subject: current?.shot?.subject || null,
      time: +rig.time().toFixed(3),
      total: +(current?.total || 0).toFixed(3),
      progress: current ? +(rig.time() / current.total).toFixed(4) : 0,
      speed: +rig.speed().toFixed(3),
      cues: current ? current.cues.map((c) => ({ at: c.at, do: c.do, fired: c.fired })) : [],
      cueShift: rig.cueShift ? +rig.cueShift().toFixed(2) : 0,
      queue: queue.slice(),
    }),
    shots: () => SHOT_ORDER.map((id) => ({ id, cn: SHOT_LIBRARY[id]?.cn, en: SHOT_LIBRARY[id]?.en })),
    playPart(partId, opts = {}) {
      return playShot(partShotId(partId), opts);
    },
  };
}

function vec(a) { return { x: a[0], y: a[1], z: a[2] }; }
