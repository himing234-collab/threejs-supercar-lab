import { PARTS } from './car.js';

const $ = (selector) => document.querySelector(selector);
const $$ = (selector) => [...document.querySelectorAll(selector)];

export function createUI(actions) {
  let toastTimer;
  let highQuality = true;
  const paintNames = { '#b50916': 'ROSSO CORSA', '#d7d9d7': 'BIANCO AVUS', '#171c24': 'NERO DAYTONA', '#d39a18': 'GIALLO MODENA' };
  // 控制台罗盘中心的读数：[中文视角名, 英文代号, 方位角]
  const VIEW_META = {
    front: ['前侧 3/4', 'FRONT / 3⁄4', '0°'],
    side: ['正侧面', 'SIDE', '90°'],
    rear: ['正尾部', 'REAR', '180°'],
    top: ['车顶俯视', 'TOP', '—'],
    interior: ['座舱', 'COCKPIT', '—'],
    engine: ['发动机舱', 'ENGINE BAY', '—'],
  };
  const MODE_LABEL = { solid: '真实材质', blueprint: '工程线框', xray: '系统透视', holo: '全息扫描' };

  function toast(message) {
    const element = $('#toast');
    element.querySelector('span').textContent = message;
    element.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => element.classList.remove('show'), 2200);
  }

  function setPressed(selector, value) {
    const button = $(selector);
    if (button) button.setAttribute('aria-pressed', String(Boolean(value)));
  }

  // 大灯三档：按钮上的文字直接显示档位，data-beam 供 CSS 换配色
  function setLights(state) {
    const button = $('#lights-button');
    if (!button) return;
    const mode = state?.mode ?? state?.headlightMode ?? 0;
    button.dataset.beam = mode === 2 ? 'high' : mode === 1 ? 'low' : 'off';
    button.setAttribute('aria-pressed', String(mode > 0));
    const label = $('#lights-label');
    if (label) label.textContent = mode ? (state.label || state.headlightLabel || '车灯') : '车灯';
    const dockState = $('#dock-action-state');
    if (dockState) dockState.textContent = mode === 2 ? '远光 / HIGH' : mode === 1 ? '近光 / LOW' : 'READY';
  }

  // 四空间：只有一个 active 状态 + 一个 data-space 钩子（CSS 用它做换装）
  function setSpace(id) {
    $$('[data-space]').forEach((button) => {
      const on = button.dataset.space === id;
      button.classList.toggle('active', on);
      button.setAttribute('aria-pressed', String(on));
    });
    document.documentElement.dataset.space = id;
  }

  // 光照氛围：四个档位共享一个 active 状态；根节点 data-mood 供 CSS 做细节联动
  function setLightMood(id) {
    $$('[data-mood]').forEach((button) => {
      const on = button.dataset.mood === id;
      button.classList.toggle('active', on);
      button.setAttribute('aria-pressed', String(on));
    });
    document.documentElement.dataset.mood = id;
  }

  function setView(name, label) {
    $$('[data-view]').forEach((button) => button.classList.toggle('active', button.dataset.view === name));
    if (label) $('#view-caption').textContent = label;
    const meta = VIEW_META[name];
    if (meta) {
      const cn = $('.dock-view-name'), en = $('.dock-view-en'), angle = $('#view-angle');
      if (cn) cn.textContent = meta[0];
      if (en) en.textContent = label || meta[1];
      if (angle) angle.textContent = meta[2];
    }
  }

  // 引擎按钮的三态：off / cranking / running。
  // 按钮在运行时变成转速表：大字是转速数字，小字提示点击可停机，外圈环随转速填充。
  let lastTach = '';
  function setEngineState(phase) {
    const button = $('#start-button');
    if (!button) return;
    button.classList.toggle('running', phase === 'running');
    button.classList.toggle('cranking', phase === 'cranking');
    button.setAttribute('aria-pressed', String(phase !== 'off'));
    const big = button.querySelector('b');
    const small = button.querySelector('span');
    if (phase === 'running') {
      if (small) small.textContent = 'RPM · STOP';
      lastTach = '';
    } else if (phase === 'cranking') {
      if (big) big.textContent = '···';
      if (small) small.textContent = 'CRANK';
      button.style.setProperty('--rpm', '0');
      button.classList.remove('redline');
    } else {
      if (big) big.textContent = 'START';
      if (small) small.textContent = 'ENGINE';
      button.style.setProperty('--rpm', '0');
      button.classList.remove('redline');
    }
  }

  // 每帧调用：只写自定义属性；数字变化时才碰 DOM，避免每帧触发排版
  function setTach(rpm, phase, limiter) {
    const button = $('#start-button');
    if (!button) return;
    const norm = Math.max(0, Math.min(1, rpm / 9000));
    button.style.setProperty('--rpm', norm.toFixed(4));
    button.classList.toggle('redline', Boolean(limiter));
    if (phase !== 'running') return;
    const big = button.querySelector('b');
    const digits = String(Math.round(rpm / 10) * 10).padStart(4, '0');
    if (big && digits !== lastTach) {
      big.textContent = digits;
      lastTach = digits;
    }
  }

  function selectPart(part, override) {
    // 实例级聚焦会传入 parts.js 里的 info，覆盖「类别」的通用参数说明
    const info = override || PARTS[part];
    $$('[data-part]').forEach((button) => button.classList.toggle('active', button.dataset.part === part));
    $('#selection-status').textContent = part ? info?.name || PARTS[part]?.name || part : '未选中';
    const dockSelection = $('#dock-selection');
    if (dockSelection) dockSelection.textContent = part ? info?.name || PARTS[part]?.name || part : '未选中';
    ['#focus-button', '#focus-chip'].forEach((selector) => {
      const control = $(selector);
      if (control) control.disabled = !part;
    });
    if (!part) setFocus(false);
    const readout = $('#part-readout');
    readout.classList.toggle('active', Boolean(part));
    const specs = readout.querySelector('.readout-specs');
    if (part) {
      readout.querySelector('span').textContent = info?.en || PARTS[part]?.en || part;
      readout.querySelector('p').textContent = info?.description || PARTS[part]?.description || '';
      specs.innerHTML = (info?.specs || PARTS[part]?.specs || [])
        .map(([key, value]) => `<div><span>${key}</span><b>${value}</b></div>`).join('');
    } else {
      readout.querySelector('span').textContent = 'SELECT A COMPONENT';
      readout.querySelector('p').textContent = '点击模型或目录，探索车辆工程细节';
      specs.innerHTML = '';
    }
  }

  function setFocus(value) {
    setPressed('#focus-button', value);
    setPressed('#focus-chip', value);
    const button = $('#focus-button');
    button.querySelector('b').textContent = value ? '退出聚焦' : '聚焦观察';
    button.querySelector('small').textContent = value ? 'EXIT' : 'FOCUS';
    const chip = $('#focus-chip');
    if (chip) chip.textContent = value ? '退出' : '聚焦';
    document.documentElement.dataset.focus = value ? 'true' : 'false';
  }

  // —————— ISOLATE 单件研究台（引擎 / 轮毂，数据和面板都由构件提供） ——————
  let isoPanel = null;

  function renderIsolatePanel(panel) {
    if (!panel) return;
    isoPanel = panel;
    $('#iso-kicker').textContent = panel.kicker;
    $('#iso-title').textContent = panel.title;
    $('#iso-accent').textContent = panel.accent || '';
    $('#iso-sub').textContent = panel.sub;

    // 分层清单：按钮必须是 .iso-layers 的直接子元素，样式才吃得到
    const host = $('.iso-layers');
    const actions = $('#iso-layer-actions');
    $$('[data-iso-layer]').forEach((button) => button.remove());
    panel.layers.forEach((layer) => {
      const button = document.createElement('button');
      button.dataset.isoLayer = String(Number(layer.index));
      button.innerHTML = `<i>${layer.index}</i><span>${layer.name}<small>${layer.en}</small></span><b>›</b>`;
      button.addEventListener('click', () => actions.setStudyLayer(Number(layer.index)));
      host.insertBefore(button, actions);
    });

    $('#iso-specs-list').innerHTML = panel.specs
      .map(([dt, dd, small]) => `<div><dt>${dt}</dt><dd>${dd}${small ? `<small>${small}</small>` : ''}</dd></div>`)
      .join('');
    $('#iso-foot-label').textContent = panel.foot.label;
    $('#iso-foot-value').textContent = panel.foot.value;
    $('#iso-foot-unit').textContent = panel.foot.unit;
    $('#iso-bar').innerHTML = panel.bars
      .map((bar) => `<div><span>${bar.label}</span><b>${bar.value}<small>${bar.unit}</small></b></div>`)
      .join('');
    $('#iso-tip').textContent = panel.tip;
  }

  function setIsolate(on, panel) {
    const root = $('#isolation');
    if (!root) return;
    root.hidden = !on;
    document.documentElement.dataset.isolate = on ? 'true' : 'false';
    if (on) {
      if (panel) renderIsolatePanel(panel);
      setIsolateLayer(null);
    }
  }

  // id: layer id / 'all' / null；def 为构件层定义
  function setIsolateLayer(id, def) {
    $$('[data-iso-layer]').forEach((button) => {
      button.classList.toggle('active', Boolean(def) && Number(button.dataset.isoLayer) === Number(def.index));
    });
    const explode = $('#iso-explode');
    if (explode) explode.classList.toggle('active', id === 'all');
    const state = $('#iso-layer-state');
    const name = $('#iso-readout-name');
    const note = $('#iso-readout-note');
    if (!state || !name || !note) return;
    const closed = isoPanel?.closed || { name: '整机合拢', note: '点击左侧总成或按 1–5，逐层抽出后对照制图台刻度' };
    const all = isoPanel?.all || { name: '五层全展开', note: '各总成沿自身轴向分离，编号与台面刻度对应' };
    if (id === 'all') {
      state.textContent = '全展开';
      name.textContent = all.name;
      note.textContent = all.note;
    } else if (def) {
      state.textContent = `${def.index} ${def.name}`;
      name.textContent = def.name;
      note.textContent = def.note;
    } else {
      state.textContent = '合拢';
      name.textContent = closed.name;
      note.textContent = closed.note;
    }
  }

  // 聚焦到可剖解构件时才浮出入口：引擎 → 单件研究台，轮毂 → 轮毂研究台
  function setIsolateHint(partId) {
    const id = String(partId || '');
    const isWheel = id.startsWith('wheel.');
    const on = id.startsWith('engine.') || isWheel;
    const hint = $('#isolation-hint');
    if (hint) hint.hidden = !on;
    if (on) {
      const title = $('#isolate-hint-title');
      const sub = $('#isolate-hint-sub');
      if (title) title.textContent = isWheel ? '进入轮毂研究台' : '进入单件研究台';
      if (sub) sub.textContent = isWheel ? 'ISOLATE · 锻造轮毂剖解' : 'ISOLATE · V8 剖解';
    }
    // 目录里对应的入口同步高亮，用户能看出「现在锁的就是它」
    const entry = $(isWheel ? '[data-focus="wheel.FR"]' : '[data-focus="engine.cover"]');
    if (entry) entry.classList.toggle('active', on);
    const other = $(isWheel ? '[data-focus="engine.cover"]' : '[data-focus="wheel.FR"]');
    if (other) other.classList.remove('active');
  }

  function setMode(mode) {
    $$('.mode-chip').forEach((chip) => {
      const active = chip.dataset.mode === mode;
      chip.classList.toggle('active', active);
      chip.setAttribute('aria-pressed', String(active));
    });
    const state = $('#material-state');
    if (state) state.textContent = MODE_LABEL[mode] || MODE_LABEL.solid;
    const dockState = $('#dock-mode-name');
    if (dockState) dockState.textContent = MODE_LABEL[mode] || MODE_LABEL.solid;
  }

  // 切换中的按钮底部走一条进度线，让"已点击"和"已生效"在视觉上分开
  let switchingTimer;
  function markModeSwitching(mode) {
    $$('.mode-chip').forEach((chip) => chip.classList.remove('switching'));
    const target = $$('.mode-chip').find((chip) => chip.dataset.mode === mode);
    if (!target) return;
    void target.offsetWidth;
    target.classList.add('switching');
    clearTimeout(switchingTimer);
    switchingTimer = setTimeout(() => target.classList.remove('switching'), 1000);
  }

  function closeDrawers() {
    $$('.side-panel').forEach((panel) => panel.classList.remove('open'));
    $$('#components-toggle,#specs-toggle').forEach((button) => button.setAttribute('aria-expanded', 'false'));
  }

  function toggleDrawer(name) {
    const target = $(`#${name}-panel`);
    const opening = !target.classList.contains('open');
    closeDrawers();
    target.classList.toggle('open', opening);
    $(`#${name}-toggle`).setAttribute('aria-expanded', String(opening));
  }

  $$('[data-space]').forEach((button) => button.addEventListener('click', () => actions.enterSpace(button.dataset.space)));
  $$('[data-mood]').forEach((button) => button.addEventListener('click', () => actions.setLightMood(button.dataset.mood)));
  $$('[data-view]').forEach((button) => button.addEventListener('click', () => actions.setView(button.dataset.view)));
  $$('[data-part]').forEach((button) => button.addEventListener('click', () => {
    actions.selectPart(button.dataset.part);
    if (innerWidth <= 800) closeDrawers();
  }));
  $$('.paint').forEach((button) => button.addEventListener('click', () => {
    $$('.paint').forEach((item) => item.classList.toggle('active', item === button));
    $('#paint-name').textContent = paintNames[button.dataset.color];
    actions.setPaint(button.dataset.color);
    toast(`车漆已切换 · ${paintNames[button.dataset.color]}`);
  }));

  function handleFocus() {
    const result = actions.toggleFocus();
    if (result === 'empty') { toast('请先点击车辆部件，再进入聚焦观察'); return; }
    toast(result === false ? '已退出聚焦观察' : `聚焦观察 · ${result}`);
  }
  $('#focus-button').addEventListener('click', handleFocus);
  $('#focus-chip').addEventListener('click', handleFocus);
  const MODE_TOAST = {
    solid: '实体材质 · 清漆与金属恢复响应',
    blueprint: '工程蓝图 · 特征边与网格已接管',
    xray: '系统透视 · 四层系统线已展开',
  };
  // 模式字幕已经占住第一拍，Toast 延后到扫描收尾时再补一句确认
  let modeToastTimer;
  $$('.mode-chip').forEach((chip) => chip.addEventListener('click', () => {
    const applied = actions.setMode(chip.dataset.mode);
    setMode(applied);
    clearTimeout(modeToastTimer);
    modeToastTimer = setTimeout(() => toast(MODE_TOAST[applied] || MODE_TOAST.solid), 880);
  }));
  $('#explode-button').addEventListener('click', () => {
    const value = actions.toggleExplode();
    setPressed('#explode-button', value);
    const dial = $('.explode-dial b');
    if (dial) dial.textContent = value ? '09' : '00';
    toast(value ? '分层拆解已启动 · 再次点击可恢复' : '车辆部件正在复位');
  });
  ['left', 'right'].forEach((side) => {
    $(`#${side}-door-button`).addEventListener('click', () => {
      const value = actions.toggleDoor(side);
      if (value === null) { toast('当前模型不支持独立车门动画'); return; }
      setPressed(`#${side}-door-button`, value);
      toast(`${side === 'left' ? '左' : '右'}车门${value ? '开启' : '关闭'}`);
    });
  });
  $('#lights-button').addEventListener('click', () => {
    const state = actions.cycleHeadlights();
    setLights(state);
    toast(state.mode === 1 ? '近光 · 水平截止 + 右侧上扬' : state.mode === 2 ? '远光 · 全功率远射' : '大灯已关闭');
  });
  $('#tour-button').addEventListener('click', () => {
    const value = actions.toggleTour();
    setPressed('#tour-button', value);
    toast(value ? '自动演示开始 · 拖动画面交还控制权 · → 跳过本章' : '自动演示已结束');
  });
  $('#dc-skip')?.addEventListener('click', () => actions.skipChapter?.());
  $('#start-button').addEventListener('click', async () => {
    // 文案与按下态由 setEngineState 统一管，这里只负责触发
    await actions.toggleEngine();
  });
  $('#boost-button').addEventListener('click', async () => {
    const ok = await actions.boost();
    if (!ok) return;
    const button = $('#boost-button');
    const flash = $('#boost-flash');
    button.classList.add('firing');
    flash.classList.add('firing');
    setPressed('#boost-button', true);
    setTimeout(() => {
      button.classList.remove('firing');
      flash.classList.remove('firing');
      setPressed('#boost-button', false);
    }, 950);
    toast('LAUNCH CONTROL · 全功率爆发');
  });
  $('#reset-button').addEventListener('click', actions.reset);
  $('#home-button').addEventListener('click', (event) => { event.preventDefault(); actions.reset(); });
  // 沉浸：一次收起全部 HUD，只留画面。收起后右上角给一个「显示界面」的入口。
  function setHudHidden(hidden) {
    document.body.classList.toggle('hud-hidden', hidden);
    $('#hud-toggle')?.setAttribute('aria-pressed', String(hidden));
  }
  $('#hud-toggle')?.addEventListener('click', () => {
    setHudHidden(!document.body.classList.contains('hud-hidden'));
  });
  $('#hud-restore')?.addEventListener('click', () => setHudHidden(false));

  // 开场动画重播：错过开场的人不用刷新页面（ESC / 点击画面仍可跳过）
  $('#intro-button')?.addEventListener('click', () => {
    const started = actions.replayIntro?.();
    toast(started ? '开场动画 · 烈马重生（ESC 跳过）' : '场景尚未就绪，请稍候');
  });

  $('#quality-button').addEventListener('click', () => {
    highQuality = !highQuality;
    $('#quality-button').innerHTML = `${highQuality ? '高画质' : '性能优先'} <span>⌄</span>`;
    actions.setQuality(highQuality);
    toast(highQuality ? '高画质模式 · 阴影与辉光开启' : '性能优先模式 · 已降低渲染开销');
  });
  $('#mute-button').addEventListener('click', () => {
    const muted = actions.toggleMute();
    setPressed('#mute-button', muted);
    $('#mute-button').setAttribute('aria-label', muted ? '取消静音' : '静音');
    toast(muted ? '声音已静音' : '声音已恢复');
  });
  $('#fullscreen-button').addEventListener('click', async () => {
    try {
      if (!document.fullscreenElement) await document.documentElement.requestFullscreen();
      else await document.exitFullscreen();
    } catch { toast('当前浏览器不支持全屏模式'); }
  });
  // 构件入口：V8 总成 / 锻造轮毂聚焦，或直接进对应研究台
  $$('[data-focus]').forEach((button) => button.addEventListener('click', () => {
    actions.focusPart(button.dataset.focus);
    if (innerWidth <= 800) closeDrawers();
  }));
  $$('[data-isolate]').forEach((button) => button.addEventListener('click', () => {
    actions.openStudy(button.dataset.isolate === 'wheel' ? 'wheel' : 'engine');
    if (innerWidth <= 800) closeDrawers();
  }));

  // 研究台：分层按钮在渲染时逐个绑定（构件不同，层数/名称也不同）
  $('#iso-explode')?.addEventListener('click', () => actions.toggleStudyExplode());
  $('#iso-collapse')?.addEventListener('click', () => actions.setStudyLayer(0));
  $('#iso-exit')?.addEventListener('click', () => actions.exitIsolate());
  $('#isolate-button')?.addEventListener('click', () => actions.enterIsolate());

  $('#components-toggle').addEventListener('click', () => toggleDrawer('components'));
  $('#specs-toggle').addEventListener('click', () => toggleDrawer('specs'));
  $$('[data-close]').forEach((button) => button.addEventListener('click', closeDrawers));

  // 顶部特性开关：特效（辉光/体积光）、标签（空间标注）
  $('#fx-toggle').addEventListener('click', () => {
    const value = actions.toggleFx();
    setPressed('#fx-toggle', value);
    toast(value ? '特效已开启 · 辉光与体积光恢复' : '特效已关闭 · 保留基础辉光，体积光不受影响');
  });
  $('#labels-toggle').addEventListener('click', () => {
    const value = actions.toggleLabels();
    setPressed('#labels-toggle', value);
    toast(value ? '空间标注已开启' : '空间标注已关闭');
  });

  addEventListener('keydown', (event) => {
    if (event.target.matches('input,textarea')) return;
    // V2.0：开场期间任意键 = 跳过（吃掉这一次按键，不要顺手点火或切模式）
    if (actions.cinemaActive?.()) {
      event.preventDefault();
      actions.skipOpening?.();
      return;
    }
    // 自动演示期间吃掉全部快捷键：只留 ESC 结束 / → 跳过本章
    if (actions.tourActive?.()) {
      if (event.key === 'Escape') {
        event.preventDefault();
        actions.stopTour?.();
        toast('自动演示已结束');
      } else if (event.key === 'ArrowRight' || event.key === ']') {
        event.preventDefault();
        actions.skipChapter?.();
      } else {
        event.preventDefault();
      }
      return;
    }
    if (event.key.toLowerCase() === 'c' && !event.metaKey && !event.ctrlKey) {
      event.preventDefault();
      actions.toggleCameraStudio?.();
      return;
    }
    // 研究台态吃掉全部快捷键：这里不该点火、切视角或改四态
    if (document.documentElement.dataset.isolate === 'true') {
      if (event.key === 'Escape' || event.key.toLowerCase() === 'i') {
        event.preventDefault();
        actions.exitIsolate();
      } else {
        const layer = Number(event.key);
        if (layer >= 1 && layer <= 5) { event.preventDefault(); actions.setStudyLayer(layer); }
      }
      return;
    }
    // 数字键 1–4 切换体验空间（研究台里 1–5 是分层，上面已经 return 掉了）
    const SPACE_KEYS = { 1: 'showroom', 2: 'engineering', 3: 'cockpit', 4: 'aero' };
    if (SPACE_KEYS[event.key] && !event.metaKey && !event.ctrlKey && !event.altKey) {
      event.preventDefault();
      actions.enterSpace?.(SPACE_KEYS[event.key]);
      return;
    }
    if (event.key.toLowerCase() === 'm' && !event.metaKey && !event.ctrlKey && !event.altKey) {
      event.preventDefault();
      actions.cycleLightMood?.();
      return;
    }
    // H：收起/展开全部界面，专注看车
    if (event.key.toLowerCase() === 'h' && !event.metaKey && !event.ctrlKey && !event.altKey) {
      event.preventDefault();
      setHudHidden(!document.body.classList.contains('hud-hidden'));
      return;
    }
    if (event.key.toLowerCase() === 'r') actions.reset();
    if (event.key.toLowerCase() === 'f') $('#fullscreen-button').click();
    if (event.key === 'Escape') {
      // P0：聚焦态优先退出，ESC 是规格里的中途取消入口
      if (document.documentElement.dataset.focus === 'true') {
        actions.exitFocus?.();
        toast('已退出零件聚焦');
        return;
      }
      closeDrawers();
      // 播放中按 ESC 直接结束序列，不必再去够按钮
      if (document.getElementById('director')?.hidden === false) actions.toggleTour();
    }
    // 空格是油门，不是点火 —— 按住持续给油，松开收油（高转会回火）
    if (event.code === 'Space') {
      event.preventDefault();
      if (!event.repeat) actions.setThrottle(true);
    }
    if (event.key.toLowerCase() === 'e') $('#start-button').click();
    if (event.key === 'Shift' || event.key.toLowerCase() === 'b') { event.preventDefault(); $('#boost-button').click(); }
    if (event.key.toLowerCase() === 'o') $('#focus-button').click();
    // 已聚焦动力总成时按 I 进入单件研究台
    if (event.key.toLowerCase() === 'i' && !event.metaKey && !event.ctrlKey) actions.enterIsolate();
    if (event.key.toLowerCase() === 'd' && !event.metaKey && !event.ctrlKey) actions.toggleDebug?.();
    if (event.key.toLowerCase() === 'g') {
      const next = document.documentElement.dataset.mode === 'blueprint' ? 'solid' : 'blueprint';
      setMode(actions.setMode(next));
    }
    if (event.key.toLowerCase() === 'x') {
      const next = document.documentElement.dataset.mode === 'xray' ? 'solid' : 'xray';
      setMode(actions.setMode(next));
    }
    if (event.key.toLowerCase() === 'h') {
      const next = document.documentElement.dataset.mode === 'holo' ? 'solid' : 'holo';
      setMode(actions.setMode(next));
    }
    if (event.key.toLowerCase() === 'l' && !event.metaKey && !event.ctrlKey) {
      const state = actions.cycleHeadlights();
      setLights(state);
      toast(state.mode === 1 ? '近光' : state.mode === 2 ? '远光' : '大灯已关闭');
    }
    const viewKeys = ['front', 'side', 'rear', 'top', 'interior', 'engine'];
    if (Number(event.key) >= 1 && Number(event.key) <= 6) actions.setView(viewKeys[Number(event.key) - 1]);
  });

  // 松手收油。窗口失焦也要收 —— 否则切走标签页时油门会一直踩着
  addEventListener('keyup', (event) => {
    if (event.code === 'Space') {
      event.preventDefault();
      actions.setThrottle(false);
    }
  });
  addEventListener('blur', () => actions.setThrottle(false));

  return {
    toast, setSpace, setPressed, setView, selectPart, closeDrawers, setFocus, setMode, markModeSwitching,
    setLightMood,
    setEngineState, setTach, setLights,
    setIsolate, setIsolateLayer, setIsolateHint, renderIsolatePanel,
    updateGauges(progress) {
      $$('.gauge').forEach((gauge) => {
        const target = Number(gauge.dataset.value);
        const level = Number(gauge.dataset.level);
        gauge.querySelector('.gauge-value').style.strokeDasharray = `${75 * level * progress} 100`;
        const value = target * progress;
        gauge.querySelector('div b').textContent = target % 1 ? value.toFixed(1) : Math.round(value);
      });
    },
    reset() {
      setPressed('#explode-button', false);
      const dial = $('.explode-dial b');
      if (dial) dial.textContent = '00';
      setLights({ mode: 0 });
      setPressed('#tour-button', false);
      setPressed('#fx-toggle', true);
      setPressed('#labels-toggle', false);
      setEngineState('off');
      setPressed('#left-door-button', false);
      setPressed('#right-door-button', false);
      setFocus(false);
      setMode('solid');
      $$('.paint').forEach((button, index) => button.classList.toggle('active', index === 0));
      $('#paint-name').textContent = 'ROSSO CORSA';
      selectPart(null);
      setView('front', 'FRONT / 3⁄4');
      closeDrawers();
    },
  };
}
