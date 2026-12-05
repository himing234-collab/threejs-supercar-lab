// 观察模式切换的全屏特效：一条自下而上的扫描光带扫过画面，
// 材质替换被安排在光带经过车身中段的瞬间，切换本身被完全盖住。
import { TUNING } from './tuning.js';

const COPY = {
  solid: {
    kicker: 'PROTOCOL 01 // SURFACE',
    title: '实体材质',
    meta: 'CLEARCOAT · METAL RESPONSE',
    stream: ['SURFACE REBUILD', 'CLEARCOAT 01', 'METAL FLAKE 0.72', 'ENV PROBE LOCK', 'ROUGHNESS 0.18', 'AO PASS', 'SPECULAR LOBE', 'PAINT DEPTH 2.1', 'SHADER COMPILE'],
  },
  blueprint: {
    kicker: 'PROTOCOL 02 // WIREFRAME',
    title: '工程蓝图',
    meta: 'EDGE EXTRACTION 34° · GRID LOCK',
    stream: ['EDGE EXTRACT 34°', 'WIREFRAME LOCK', 'GRID 60 × 60', 'NODE COUNT 458', 'TRIS 184 320', 'DEPTH SORT', 'LINE WEIGHT 0.6', 'ORTHO PROJECT', 'BLUEPRINT DYE'],
  },
  xray: {
    kicker: 'PROTOCOL 03 // SYSTEM',
    title: '系统透视',
    meta: '4 SYSTEM LAYERS · ALPHA COMPOSITE',
    stream: ['SYSTEM LAYER 04', 'STRUCTURE α 0.06', 'CHASSIS α 0.52', 'COCKPIT α 0.22', 'ELECTRICAL α 0.62', 'ALPHA COMPOSITE', 'DEPTH WRITE OFF', 'RENDER ORDER 3', 'X-RAY PASS'],
  },
  holo: {
    kicker: 'PROTOCOL 04 // HOLOGRAM',
    title: '全息扫描',
    meta: 'FRESNEL RIM · VOLUMETRIC SWEEP',
    stream: ['HOLO PROJECTOR ON', 'FRESNEL 2.4', 'SCANLINE 30/M', 'SWEEP 0.13 Hz', 'ALPHA 0.50', 'DEPTH WRITE OFF', 'VOLUME LOCK', 'PHASE ALIGN', 'HOLOGRAM PASS'],
  },
};

const SCAN_COLOR = { solid: 0xffd9c8, blueprint: 0x5cb2ec, xray: 0xf0a72c, holo: 0x8ef6ff };

export function createModeTransition({ studio, audio }) {
  const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
  let root = null;
  let pendingSwap = null;
  let swapTimer = 0;
  let endTimer = 0;
  let rafId = 0;
  let token = 0;
  // 当前这一次的揭示控制器：任何中断路径（连点/立即切换/复位）都必须把它收干净，
  // 否则模板掩膜会留在画面上，车永远是半截新半截旧
  let activeReveal = null;

  function mount() {
    if (root) return root;
    root = document.createElement('div');
    root.id = 'mode-fx';
    root.className = 'mode-fx';
    root.setAttribute('aria-hidden', 'true');
    root.innerHTML = `
      <div class="fx-tint"></div>
      <div class="fx-grid"></div>
      <div class="fx-scan"><i class="fx-scan-trail"></i><i class="fx-scan-line"></i></div>
      <div class="fx-frame"><i></i><i></i><i></i><i></i></div>
      <div class="fx-stream fx-stream-left"></div>
      <div class="fx-stream fx-stream-right"></div>
      <div class="fx-stamp">
        <span class="fx-kicker"></span>
        <b class="fx-title"></b>
        <div class="fx-bar"><i></i></div>
        <span class="fx-meta"><em class="fx-percent">000</em>% · <span class="fx-meta-text"></span></span>
      </div>
      <div class="fx-topline"></div>
    `;
    (document.getElementById('app') || document.body).appendChild(root);
    return root;
  }

  function paintStreams(mode) {
    const lines = COPY[mode].stream;
    ['left', 'right'].forEach((side) => {
      const host = root.querySelector(`.fx-stream-${side}`);
      host.innerHTML = lines
        .map((text, index) => `<span style="--i:${index}">${text}</span>`)
        .join('');
    });
  }

  // 上一次切换还没落定时又点了新模式：先把上一次的材质替换补上，避免状态错位
  function commitPending() {
    if (!pendingSwap) return;
    const swap = pendingSwap;
    pendingSwap = null;
    clearTimeout(swapTimer);
    swap();
    activeReveal?.end?.();
    activeReveal = null;
  }

  // 揭示时间轴：入场 22% → 车身逐行揭示 60% → 离场 18%
  // 时间轴参数取自调参表（tuning.js），面板改动在下一段切换生效

  function play(mode, swap, options = {}) {
    if (!COPY[mode]) return;
    mount();
    const app = document.getElementById('app');
    app?.classList.add('fx-open');
    const calm = reduced();
    const quick = options.quick || calm;
    const my = ++token;
    commitPending();
    clearTimeout(swapTimer);
    clearTimeout(endTimer);
    cancelAnimationFrame(rafId);

    // 逐行揭示：只有完整动画才启用，快速/降级/立即切换仍走整体替换
    let reveal = null;
    if (!quick && !options.immediate && typeof options.reveal === 'function') {
      try { reveal = options.reveal(); } catch { reveal = null; }
    }
    const scan = root.querySelector('.fx-scan');
    if (reveal) activeReveal = reveal;

    root.classList.remove('running', 'quick', 'calm');
    root.classList.toggle('driven', Boolean(reveal));
    // 曲面切线时，2D 只留一层柔光带，硬线交给材质自己的分界线
    root.classList.toggle('contour', Boolean(reveal) && TUNING.curve && window.__FX_CURVE__ !== false);
    if (!reveal) {
      scan.style.transform = '';
      scan.style.opacity = '';
    }
    root.dataset.mode = mode;
    root.querySelector('.fx-kicker').textContent = COPY[mode].kicker;
    root.querySelector('.fx-title').textContent = COPY[mode].title;
    root.querySelector('.fx-meta-text').textContent = COPY[mode].meta;
    root.querySelector('.fx-percent').textContent = '000';
    paintStreams(mode);

    // 强制重排，让同一模式连续触发时动画也能从头播放
    void root.offsetWidth;

    if (options.immediate || calm) {
      swap?.();
      pendingSwap = null;
      reveal?.end?.();
      reveal = null;
    } else {
      pendingSwap = swap || null;
    }

    root.classList.add('running');
    if (quick) root.classList.add('quick');
    if (calm) root.classList.add('calm');

    if (!calm && !reveal) studio?.modeScan?.(SCAN_COLOR[mode]);
    audio?.modeSwitch?.(mode);

    // 切换时机不写死：等光带真正扫到车身下沿再落地，任何视口高度都不会露馅
    const line = root.querySelector('.fx-scan-line');
    let swapped = false;
    const commit = () => {
      if (swapped || !pendingSwap) return;
      swapped = true;
      const swapFn = pendingSwap;
      pendingSwap = null;
      clearTimeout(swapTimer);
      const t0 = performance.now();
      if (line) window.__FX_SWAP_AT__ = Math.round(line.getBoundingClientRect().top);
      swapFn?.();
      // 材质已经换成目标态，克隆体与裁切平面此刻退场，不会闪一帧
      reveal?.end?.();
      reveal = null;
      activeReveal = null;
      window.__FX_SWAP_MS__ = Math.round(performance.now() - t0);
      if (window.__FX_TIMELINE__) window.__FX_TIMELINE__.push(['commit', Math.round(performance.now() - started)]);
    };
    // 调试用慢放：window.__FX_SLOW__ = 4 把整段拉长四倍，方便逐帧检查
    const duration = reveal ? TUNING.duration * (window.__FX_SLOW__ || 1) : 0;
    // 相位占比也在这一段开始时定死，中途改面板不会把正在播的动画带歪
    const PHASE_IN = TUNING.phaseIn;
    const PHASE_REVEAL = TUNING.phaseReveal;
    if (pendingSwap) swapTimer = setTimeout(commit, reveal ? duration : 720);

    const started = performance.now();
    let entered = false;
    // 调试：__FX_HOLD__ 冻结时间轴，方便截取某一帧
    let holdAt = 0;
    window.__FX_TIMELINE__ = [];
    const percent = root.querySelector('.fx-percent');
    window.__FX_DBG__ = { reveal: Boolean(reveal), duration, frames: 0, last: null };
    const tick = () => {
      // rAF 的时间戳与 performance.now() 在某些合成器节流场景下会差出好几秒，
      // 统一用 performance.now()，动画节奏才不会被首帧的时钟偏移带跑
      let elapsed = performance.now() - started;
      if (window.__FX_HOLD__) {
        if (!holdAt) holdAt = elapsed;
        elapsed = holdAt;
      } else holdAt = 0;
      if (reveal) {
        const t = Math.min(1, elapsed / duration);
        const { band } = reveal;
        const span = Math.max(1, band.bottom - band.top);
        let screenY;
        let weight;
        if (t < PHASE_IN) {
          // 入场：光带从画面下方升到车底，此时切线还在车体之下，材质不动
          const k = t / PHASE_IN;
          screenY = innerHeight + 40 - (innerHeight + 40 - band.bottom) * (1 - Math.pow(1 - k, 2));
          weight = 0;
        } else if (t < PHASE_IN + PHASE_REVEAL) {
          // 揭示：切线爬过整车，材质在这里逐行长出来
          const k = (t - PHASE_IN) / PHASE_REVEAL;
          const eased = k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2;
          screenY = band.bottom - span * eased;
          weight = Math.min(1, (t - PHASE_IN) / 0.03);
        } else {
          const k = (t - PHASE_IN - PHASE_REVEAL) / (1 - PHASE_IN - PHASE_REVEAL);
          screenY = band.top - 60 * k * k;
          weight = Math.max(0, 1 - k / 0.45);
        }
        const progress = Math.max(0, Math.min(1, (band.bottom - screenY) / span));
        // 环境（灯光/背景/地面）在第一帧就切过去：地面是渐变消失的，
        // 若等到进度 10% 才切，那两百多毫秒里地面还是满不透明却被新灯光照亮，
        // 会闪一下亮斑
        if (!entered) { entered = true; reveal.enter?.(); }
        reveal.frame(screenY, progress, weight);
        window.__FX_DBG__ = { reveal: true, duration, t: +t.toFixed(3), elapsed: Math.round(elapsed), screenY: Math.round(screenY), progress: +progress.toFixed(3), weight: +weight.toFixed(2), frames: window.__FX_DBG__.frames + 1, band: { bottom: Math.round(band.bottom), top: Math.round(band.top) } };
        if (window.__FX_TIMELINE__ && window.__FX_TIMELINE__.length < 160) {
          window.__FX_TIMELINE__.push([Math.round(elapsed), +progress.toFixed(2), Math.round(screenY)]);
        }
        scan.style.transform = `translate3d(0, ${screenY}px, 0)`;
        scan.style.opacity = String((root.classList.contains('contour') ? 0.42 : 1) * Math.min(1, 0.35 + t * 12));
        percent.textContent = String(Math.round(progress * 100)).padStart(3, '0');
        if (!swapped && progress >= 1) commit();
        if (t < 1) rafId = requestAnimationFrame(tick);
      } else {
        const t = Math.min(1, elapsed / 700);
        // 百分比跟着光带的真实位置走，而不是另跑一条计时器，视觉和数字才对得上
        let progress = 1 - Math.pow(1 - t, 2);
        if (line) {
          const rect = line.getBoundingClientRect();
          if (rect.height > 0) {
            progress = Math.max(0, Math.min(1, (innerHeight * 2.04 - rect.top) / (innerHeight * 2.12)));
          }
        }
        percent.textContent = String(Math.round(progress * 100)).padStart(3, '0');
        // 光带压住车体时才是安全切换点：此刻新旧材质的分界线被高亮完全盖住
        if (!calm && !swapped && line && line.getBoundingClientRect().top <= innerHeight * 0.54) commit();
        if (t < 1) rafId = requestAnimationFrame(tick);
        else if (!line) percent.textContent = '100';
      }
    };
    rafId = requestAnimationFrame(tick);

    endTimer = setTimeout(() => {
      if (token !== my) return;
      root.classList.remove('running', 'quick', 'calm', 'driven');
      scan.style.transform = '';
      scan.style.opacity = '';
      app?.classList.remove('fx-open');
      activeReveal?.end?.();
      activeReveal = null;
      reveal = null;
    }, calm ? 460 : quick ? 560 : duration + 80);
  }

  return {
    play,
    isRunning: () => Boolean(pendingSwap),
    // 预热：特效层第一次出现时，合成器要为蒙版渐变、模糊字幕、大半径辉光
    // 一次性光栅化好几张大图层，实测能吃掉 200ms 以上，正好砸在切换的第一帧。
    // 这里趁加载页还盖着屏幕，把三种配色各渲染两帧，让光栅化提前做完。
    warm() {
      const host = mount();
      host.classList.add('warm');
      const modes = ['solid', 'blueprint', 'xray'];
      let index = 0;
      const step = () => {
        if (index >= modes.length) {
          host.classList.remove('warm');
          host.removeAttribute('data-mode');
          return;
        }
        host.dataset.mode = modes[index++];
        paintStreams(host.dataset.mode);
        void host.offsetWidth;
        requestAnimationFrame(() => requestAnimationFrame(step));
      };
      step();
    },
    dispose() {
      clearTimeout(swapTimer);
      clearTimeout(endTimer);
      cancelAnimationFrame(rafId);
      root?.remove();
      root = null;
    },
  };
}
