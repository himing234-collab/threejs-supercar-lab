// V8 声浪：全部由 WebAudio 实时合成，不加载任何录音文件。
//
// 声学模型（V8 四冲程）：
//   点火频率 f0 = rpm / 60 × 4        —— 每转曲轴点火 4 次
//   音色 = f0 的谐波堆叠（1/2/3/4/6/8 次）+ 波形失真 + 排气噪声带通调制
//   低 rpm 时低频占主导（闷），高 rpm 时谐波与噪声顶上来（炸）
//
// 一条链路说明清楚：
//   各振荡器 → bus → 限速门 → 驱动 → 波形整形(失真) → 低通 → 音量包络 → 主输出
//                                            ↘ 送混响(程序生成的 IR)
//   限速门是一个 17Hz 方波在音频速率上调制增益，模拟断油时的"嗒嗒嗒"截断，
//   不是每帧在 JS 里算的 —— 那样在 60fps 下会严重走样。

const LIMITER_HZ = 17;   // 断油截断频率，听感接近真实的点火切断

export class EngineAudio {
  constructor() {
    this.context = null;
    this.master = null;
    this.ready = false;
    this.muted = false;
    this.running = false;
    this.limiting = false;
    this.nodes = null;
  }

  // ————————————————————————————— 音频图 —————————————————————————————

  initialize() {
    if (this.context) return;
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;
    const ctx = new Ctx();
    this.context = ctx;

    // 总输出：压缩器兜住峰值，master 负责整体开关与静音
    const master = ctx.createGain();
    master.gain.value = 0;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -16;
    comp.knee.value = 14;
    comp.ratio.value = 4;
    comp.attack.value = 0.004;
    comp.release.value = 0.2;
    master.connect(comp).connect(ctx.destination);
    this.master = master;

    // 混响：程序生成脉冲响应（噪声 × 指数衰减），模拟封闭车库的硬墙反射
    const convolver = ctx.createConvolver();
    convolver.buffer = this.makeImpulse(1.9, 2.6);
    const wet = ctx.createGain();
    wet.gain.value = 0.24;
    convolver.connect(wet).connect(master);

    // —— 主链路 ——
    const bus = ctx.createGain();
    bus.gain.value = 1;

    const limiter = ctx.createGain();          // 断油门，被下方 LFO 调制
    limiter.gain.value = 1;

    const drive = ctx.createGain();            // 进入失真前的预增益
    drive.gain.value = 0.5;

    const shaper = ctx.createWaveShaper();     // 非对称软削波 → 奇次 + 偶次谐波
    shaper.curve = this.makeCurve(7.5);
    shaper.oversample = '2x';

    const tone = ctx.createBiquadFilter();     // 低通：把削波后的毛刺磨掉
    tone.type = 'lowpass';
    tone.frequency.value = 700;
    tone.Q.value = 0.9;

    const env = ctx.createGain();              // 着车 / 熄火包络
    env.gain.value = 0;

    bus.connect(limiter).connect(drive).connect(shaper).connect(tone).connect(env).connect(master);
    env.connect(convolver);

    // 限速门的调制源：方波 ±1 × depth，叠加在 limiter.gain 上
    const limitLfo = ctx.createOscillator();
    limitLfo.type = 'square';
    limitLfo.frequency.value = LIMITER_HZ;
    const limitDepth = ctx.createGain();
    limitDepth.gain.value = 0;
    limitLfo.connect(limitDepth).connect(limiter.gain);
    limitLfo.start();

    // —— 谐波堆：一根锯齿占主导，其余按阶数递减 ——
    // mul 是相对 f0 的倍数，0.5 是次低频轰鸣（听不见但能感觉到）
    const stack = [
      { type: 'sawtooth', mul: 1, gain: 0.30, detune: 0 },
      { type: 'sawtooth', mul: 1.006, gain: 0.15, detune: 0 },   // 轻微失谐 → 拍频，声音更厚
      { type: 'square', mul: 2, gain: 0.080 },
      { type: 'sawtooth', mul: 3, gain: 0.055 },
      { type: 'triangle', mul: 4, gain: 0.040 },
      { type: 'square', mul: 6, gain: 0.024 },
      { type: 'sine', mul: 0.5, gain: 0.26 },
      { type: 'sine', mul: 8, gain: 0.015 },
    ];
    const oscs = stack.map((spec) => {
      const osc = ctx.createOscillator();
      osc.type = spec.type;
      osc.frequency.value = 60 * spec.mul;
      if (spec.detune) osc.detune.value = spec.detune;
      const gain = ctx.createGain();
      gain.gain.value = spec.gain;
      osc.connect(gain).connect(bus);
      osc.start();
      return { osc, mul: spec.mul };
    });

    // —— 排气噪声：带通中心跟随 f0，负责"气流感"和粗糙度 ——
    const noiseLoop = this.makeNoise(2.4, 'pink');
    const exhaust = ctx.createBufferSource();
    exhaust.buffer = noiseLoop;
    exhaust.loop = true;
    const exhaustBand = ctx.createBiquadFilter();
    exhaustBand.type = 'bandpass';
    exhaustBand.frequency.value = 220;
    exhaustBand.Q.value = 1.05;
    const exhaustGain = ctx.createGain();
    exhaustGain.gain.value = 0;
    exhaust.connect(exhaustBand).connect(exhaustGain).connect(bus);
    exhaust.start();

    // 进气/机械噪声：高一点的宽带层，高转速才明显
    const intake = ctx.createBufferSource();
    intake.buffer = noiseLoop;
    intake.loop = true;
    const intakeHp = ctx.createBiquadFilter();
    intakeHp.type = 'highpass';
    intakeHp.frequency.value = 900;
    const intakeGain = ctx.createGain();
    intakeGain.gain.value = 0;
    intake.connect(intakeHp).connect(intakeGain).connect(bus);
    intake.start(0, 1.1);

    // —— 涡轮哨声：窄带正弦，只在 3000rpm 以上浮出 ——
    const whistle = ctx.createOscillator();
    whistle.type = 'sine';
    whistle.frequency.value = 1400;
    const whistleGain = ctx.createGain();
    whistleGain.gain.value = 0;
    whistle.connect(whistleGain).connect(master);   // 不过失真：哨声要干净
    whistle.start();

    this.nodes = {
      bus, limiter, limitDepth, drive, shaper, tone, env,
      oscs, exhaustBand, exhaustGain, intakeHp, intakeGain,
      whistle, whistleGain, convolver, noiseLoop,
    };
    this.ready = true;
  }

  // 2 秒粉噪：做循环底噪。白噪太"嘶"，粉噪更接近气流
  makeNoise(seconds, kind) {
    const ctx = this.context;
    const len = Math.floor(ctx.sampleRate * seconds);
    const buffer = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const data = buffer.getChannelData(ch);
      let b0 = 0;
      let b1 = 0;
      let b2 = 0;
      for (let i = 0; i < len; i++) {
        const white = Math.random() * 2 - 1;
        if (kind === 'pink') {
          // Paul Kellet 的简化粉噪滤波器
          b0 = b0 * 0.997 + white * 0.03;
          b1 = b1 * 0.985 + white * 0.02;
          b2 = b2 * 0.95 + white * 0.015;
          data[i] = (b0 + b1 + b2 + white * 0.05) * 1.6;
        } else {
          data[i] = white * 0.6;
        }
      }
      // 首尾交叉淡化，避免循环接缝出现"咔"声
      const fade = Math.floor(ctx.sampleRate * 0.02);
      for (let i = 0; i < fade; i++) {
        const k = i / fade;
        data[i] *= k;
        data[len - 1 - i] *= k;
      }
    }
    return buffer;
  }

  // 脉冲响应：短促直达声 + 指数衰减尾巴，尾巴被一阶低通压暗，像水泥墙面
  makeImpulse(seconds, decay) {
    const ctx = this.context;
    const rate = ctx.sampleRate;
    const len = Math.floor(rate * seconds);
    const buffer = ctx.createBuffer(2, len, rate);
    for (let ch = 0; ch < 2; ch++) {
      const data = buffer.getChannelData(ch);
      let lp = 0;
      for (let i = 0; i < len; i++) {
        const t = i / len;
        lp = lp * 0.62 + (Math.random() * 2 - 1) * 0.38;
        // 前 12ms 淡入，避免 IR 开头出现一个硬脉冲
        data[i] = lp * Math.pow(1 - t, decay) * (1 - Math.exp(-i / (rate * 0.012)));
      }
    }
    return buffer;
  }

  // 非对称软削波：加一个二次项进来，削出来的不只是奇次谐波，
  // 还有偶次的"隆隆"感 —— 纯对称 tanh 会显得过于合成器味
  makeCurve(k) {
    const n = 2048;
    const curve = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const x = (i * 2) / n - 1;
      curve[i] = Math.tanh((x + 0.16 * x * x) * k) / Math.tanh(k);
    }
    return curve;
  }

  // ————————————————————————————— 生命周期 —————————————————————————————

  // 加载期提前建图：此时 master 增益为 0，不会出声。
  // 留到首次交互再建，new AudioContext() 的硬件初始化会卡住那一帧上百毫秒。
  prime() {
    this.initialize();
    return this.context?.state || 'none';
  }

  // 起动机 → 点火。返回的 Promise 在"着车"那一刻兑现，调用方据此切状态、放冲击波。
  async start(crankSeconds = 0.95) {
    this.initialize();
    if (!this.context) return;
    await this.context.resume();
    this.running = true;
    if (!this.muted) this.setMaster(0.55, 0.2);
    this.crank(crankSeconds);
    await new Promise((resolve) => {
      setTimeout(() => {
        if (!this.running) return resolve();
        this.catchFire();
        resolve();
      }, crankSeconds * 1000);
    });
  }

  stop() {
    if (!this.context) return;
    this.running = false;
    this.limiting = false;
    const now = this.context.currentTime;
    const n = this.nodes;
    n.env.gain.cancelScheduledValues(now);
    n.env.gain.setValueAtTime(n.env.gain.value, now);
    n.env.gain.linearRampToValueAtTime(0, now + 0.55);
    n.limitDepth.gain.setTargetAtTime(0, now, 0.05);
    n.whistleGain.gain.setTargetAtTime(0, now, 0.1);
    n.exhaustGain.gain.setTargetAtTime(0, now, 0.1);
    n.intakeGain.gain.setTargetAtTime(0, now, 0.1);
    this.setMaster(0, 0.6);
    // 熄火回火：松油后排气里残余的混气噗两下
    this.popAt(0.08, 0.5);
    this.popAt(0.3, 0.32);
  }

  // 兼容旧接口：reset 时静默关闭
  async setRunning(running) {
    if (running) await this.start();
    else this.stop();
    return this.running;
  }

  setMaster(value, seconds) {
    if (!this.context) return;
    const now = this.context.currentTime;
    const target = this.muted ? 0 : value;
    this.master.gain.cancelScheduledValues(now);
    this.master.gain.setValueAtTime(this.master.gain.value, now);
    this.master.gain.linearRampToValueAtTime(target, now + seconds);
  }

  toggleMute() {
    this.muted = !this.muted;
    this.setMaster(this.running ? 0.55 : 0, 0.25);
    return this.muted;
  }

  // ————————————————————————————— 实时驱动 —————————————————————————————

  /**
   * 每帧调用。rpm 决定音高，throttle 决定负载与音色亮度。
   * @param {number} rpm 当前转速
   * @param {number} throttle 0..1 油门开度
   * @param {string} phase 'off' | 'cranking' | 'running'
   */
  update(rpm, throttle, phase) {
    if (!this.ready || this.muted) return;
    const ctx = this.context;
    const now = ctx.currentTime;
    const t = Math.min(1, Math.max(0, throttle));
    const n = this.nodes;

    if (phase !== 'running') {
      // 起动机阶段：谐波堆压到很低，让位给起动机的机械声
      const k = phase === 'cranking' ? 0.06 : 0;
      n.env.gain.setTargetAtTime(k, now, 0.08);
      n.exhaustGain.gain.setTargetAtTime(0, now, 0.1);
      n.intakeGain.gain.setTargetAtTime(0, now, 0.1);
      n.whistleGain.gain.setTargetAtTime(0, now, 0.1);
      return;
    }

    // 点火频率：V8 每转 4 次点火
    const f0 = Math.max(16, (rpm / 60) * 4);
    const load = (rpm - 800) / 7800;

    n.oscs.forEach(({ osc, mul }) => {
      osc.frequency.setTargetAtTime(f0 * mul, now, 0.028);
    });

    // 音色：低通随负载打开，声音由"闷"到"炸"
    n.tone.frequency.setTargetAtTime(420 + load * 3600 + t * 1100, now, 0.055);
    n.drive.gain.setTargetAtTime(0.42 + load * 0.55 + t * 0.5, now, 0.05);

    // 排气噪声中心频率跟随点火频率的 4~6 次谐波附近
    n.exhaustBand.frequency.setTargetAtTime(
      Math.min(3600, f0 * 5.2 + 140), now, 0.05,
    );
    n.exhaustGain.gain.setTargetAtTime(0.045 + load * 0.10 + t * 0.13, now, 0.06);
    n.intakeGain.gain.setTargetAtTime(load * load * 0.05 + t * 0.02, now, 0.08);

    // 涡轮：3000rpm 以上线性介入，二次方让它"突然出现"
    const spool = Math.max(0, (rpm - 3000) / 5400);
    n.whistle.frequency.setTargetAtTime(1500 + spool * 3300, now, 0.09);
    n.whistleGain.gain.setTargetAtTime(spool * spool * 0.03, now, 0.1);

    // 断油门限：17Hz 方波把增益在 0.12 与 1.0 之间切
    n.limitDepth.gain.setTargetAtTime(this.limiting ? 0.44 : 0, now, 0.02);
    n.limiter.gain.setTargetAtTime(this.limiting ? 0.56 : 1, now, 0.02);

    // 响度必须随负载走：只改音色不改音量的话，怠速和红线听起来一样响，
    // "轰油门"就没有冲击力。怠速压到三成，红线接近满。
    n.env.gain.setTargetAtTime(0.30 + 0.62 * Math.min(1, load * 1.1), now, 0.06);
  }

  setLimiter(on) {
    if (!this.ready) return;
    this.limiting = Boolean(on);
  }

  // ————————————————————————————— 事件音效 —————————————————————————————

  // 起动机：锯齿嗡鸣 + 齿轮啮合的带通噪声，8.5Hz 的压缩脉冲，音高缓慢爬升
  crank(seconds = 0.95) {
    if (!this.context) return;
    const ctx = this.context;
    const now = ctx.currentTime;
    const n = this.nodes;

    const motor = ctx.createOscillator();
    motor.type = 'sawtooth';
    motor.frequency.setValueAtTime(52, now);
    motor.frequency.linearRampToValueAtTime(68, now + seconds);
    const motorLp = ctx.createBiquadFilter();
    motorLp.type = 'lowpass';
    motorLp.frequency.value = 780;
    const motorGain = ctx.createGain();
    motorGain.gain.setValueAtTime(0.0001, now);
    motorGain.gain.linearRampToValueAtTime(0.13, now + 0.05);

    // 8.5Hz 的节奏脉冲：起动机带着曲轴一格一格转
    const pulse = ctx.createOscillator();
    pulse.type = 'square';
    pulse.frequency.value = 8.5;
    const pulseDepth = ctx.createGain();
    pulseDepth.gain.value = 0.07;
    pulse.connect(pulseDepth).connect(motorGain.gain);
    pulse.start(now);
    pulse.stop(now + seconds);

    // 齿轮啮合的高频颤音
    const whine = ctx.createOscillator();
    whine.type = 'triangle';
    whine.frequency.setValueAtTime(880, now);
    whine.frequency.linearRampToValueAtTime(1240, now + seconds);
    const whineGain = ctx.createGain();
    whineGain.gain.setValueAtTime(0.0001, now);
    whineGain.gain.linearRampToValueAtTime(0.022, now + 0.08);

    motor.connect(motorLp).connect(motorGain).connect(this.master);
    whine.connect(whineGain).connect(this.master);
    motor.start(now);
    whine.start(now);
    motor.stop(now + seconds);
    whine.stop(now + seconds);

    // 起动机拖转时排出的气流
    const air = ctx.createBufferSource();
    air.buffer = n.noiseLoop;
    air.loop = true;
    const airBp = ctx.createBiquadFilter();
    airBp.type = 'bandpass';
    airBp.frequency.value = 1150;
    airBp.Q.value = 0.9;
    const airGain = ctx.createGain();
    airGain.gain.setValueAtTime(0.0001, now);
    airGain.gain.linearRampToValueAtTime(0.05, now + 0.12);
    airGain.gain.setTargetAtTime(0.0001, now + seconds - 0.05, 0.06);
    air.connect(airBp).connect(airGain).connect(this.master);
    air.start(now);
    air.stop(now + seconds + 0.25);
  }

  // 着车瞬间：低频冲击 + 一次爆发噪声，然后转速冲高（由调用方的 rpm 模型表现）
  catchFire() {
    if (!this.context) return;
    const ctx = this.context;
    const now = ctx.currentTime;
    const n = this.nodes;

    const sub = ctx.createOscillator();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(96, now);
    sub.frequency.exponentialRampToValueAtTime(38, now + 0.5);
    const subGain = ctx.createGain();
    subGain.gain.setValueAtTime(0.0001, now);
    subGain.gain.exponentialRampToValueAtTime(0.62, now + 0.02);
    subGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.72);
    sub.connect(subGain).connect(this.master);
    sub.start(now);
    sub.stop(now + 0.78);

    // 点火爆：短促宽带噪声，模拟第一次燃烧冲出的废气
    const burst = ctx.createBufferSource();
    burst.buffer = n.noiseLoop;
    burst.loop = true;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(2600, now);
    bp.frequency.exponentialRampToValueAtTime(420, now + 0.34);
    bp.Q.value = 1.1;
    const bg = ctx.createGain();
    bg.gain.setValueAtTime(0.0001, now);
    bg.gain.exponentialRampToValueAtTime(0.30, now + 0.012);
    bg.gain.exponentialRampToValueAtTime(0.0001, now + 0.42);
    burst.connect(bp).connect(bg).connect(this.master);
    burst.start(now);
    burst.stop(now + 0.45);

    n.env.gain.cancelScheduledValues(now);
    n.env.gain.setValueAtTime(0.0001, now);
    n.env.gain.linearRampToValueAtTime(0.95, now + 0.06);
    this.popAt(0.16, 0.5);
  }

  // 单次回火：低频冲击 + 带通噪声爆。可指定延迟，用于编排连发
  popAt(delay = 0, strength = 1) {
    if (!this.context || this.muted) return;
    const ctx = this.context;
    const n = this.nodes;
    const t = ctx.currentTime + delay;

    const sub = ctx.createOscillator();
    sub.type = 'sine';
    const f = 140 + Math.random() * 90;
    sub.frequency.setValueAtTime(f, t);
    sub.frequency.exponentialRampToValueAtTime(40, t + 0.16);
    const sg = ctx.createGain();
    sg.gain.setValueAtTime(0.0001, t);
    sg.gain.exponentialRampToValueAtTime(0.5 * strength, t + 0.007);
    sg.gain.exponentialRampToValueAtTime(0.0001, t + 0.24);
    sub.connect(sg).connect(this.master);
    sub.start(t);
    sub.stop(t + 0.26);

    const burst = ctx.createBufferSource();
    burst.buffer = n.noiseLoop;
    burst.loop = true;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 620 + Math.random() * 1500;
    bp.Q.value = 1.15;
    const bg = ctx.createGain();
    bg.gain.setValueAtTime(0.0001, t);
    bg.gain.exponentialRampToValueAtTime(0.5 * strength, t + 0.005);
    bg.gain.exponentialRampToValueAtTime(0.0001, t + 0.17);
    burst.connect(bp).connect(bg).connect(this.master);
    burst.start(t, Math.random() * 1.8);
    burst.stop(t + 0.2);
  }

  // 松油回火：高转速收油时，未燃混气在排气歧管里炸开，2~5 声不等
  overrun(rpm = 5000) {
    if (!this.context) return;
    const count = rpm > 6500 ? 5 : rpm > 4500 ? 3 : 2;
    let at = 0.02;
    for (let i = 0; i < count; i++) {
      at += 0.05 + Math.random() * 0.22;
      this.popAt(at, 0.62 + Math.random() * 0.45);
    }
  }

  // 泄压阀：涡轮前建立的压差被释放，高频气流快速下沉
  blowOff() {
    if (!this.context || this.muted) return;
    const ctx = this.context;
    const n = this.nodes;
    const now = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = n.noiseLoop;
    src.loop = true;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.Q.value = 2.2;
    bp.frequency.setValueAtTime(4200, now);
    bp.frequency.exponentialRampToValueAtTime(1100, now + 0.36);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, now);
    g.gain.exponentialRampToValueAtTime(0.15, now + 0.014);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.4);
    src.connect(bp).connect(g).connect(this.master);
    src.start(now, Math.random() * 1.5);
    src.stop(now + 0.44);
  }

  // 模式切换：伺服扫描声 + 落定轻响。音量刻意压低，只是给视觉一个触感
  modeSwitch(mode) {
    if (this.muted) return;
    // 音效只是锦上添花，任何一步失败都不能影响模式切换本身
    try {
      this.initialize();
      const ctx = this.context;
      if (!ctx) return;
      if (ctx.state === 'suspended') ctx.resume().catch(() => {});
      const now = ctx.currentTime;

      const sweep = ctx.createBufferSource();
      sweep.buffer = this.nodes.noiseLoop;
      sweep.loop = true;
      const band = ctx.createBiquadFilter();
      band.type = 'bandpass';
      band.Q.value = 1.15;
      band.frequency.setValueAtTime(4600, now);
      band.frequency.exponentialRampToValueAtTime(560, now + 0.5);
      const sweepGain = ctx.createGain();
      sweepGain.gain.setValueAtTime(0, now);
      sweepGain.gain.linearRampToValueAtTime(0.05, now + 0.05);
      sweepGain.gain.exponentialRampToValueAtTime(0.0006, now + 0.55);
      sweep.connect(band).connect(sweepGain).connect(this.master);
      sweep.start(now, Math.random() * 1.2);
      sweep.stop(now + 0.6);

      // 落定音：与扫描线穿过车身、材质替换的瞬间对齐
      const lock = ctx.createOscillator();
      lock.type = 'sine';
      const frequency = mode === 'blueprint' ? 1180 : mode === 'xray' ? 860 : mode === 'holo' ? 1320 : 480;
      lock.frequency.setValueAtTime(frequency * 1.6, now + 0.3);
      lock.frequency.exponentialRampToValueAtTime(frequency, now + 0.44);
      const lockGain = ctx.createGain();
      lockGain.gain.setValueAtTime(0, now + 0.3);
      lockGain.gain.linearRampToValueAtTime(0.028, now + 0.35);
      lockGain.gain.exponentialRampToValueAtTime(0.0004, now + 0.78);
      lock.connect(lockGain).connect(this.master);
      lock.start(now + 0.3);
      lock.stop(now + 0.8);
    } catch { /* 忽略音频异常 */ }
  }

  // LAUNCH：次低频冲击 + 音爆，并把转速拉到限速器（rpm 由调用方驱动）
  async boost() {
    if (this.muted) return;
    this.initialize();
    if (!this.context) return;
    await this.context.resume();
    const ctx = this.context;
    const now = ctx.currentTime;
    const n = this.nodes;

    if (this.running) {
      n.tone.frequency.cancelScheduledValues(now);
      n.tone.frequency.setValueAtTime(n.tone.frequency.value, now);
      n.tone.frequency.exponentialRampToValueAtTime(3200, now + 0.12);
      n.tone.frequency.exponentialRampToValueAtTime(900, now + 1.15);
      n.env.gain.cancelScheduledValues(now);
      n.env.gain.setValueAtTime(n.env.gain.value, now);
      n.env.gain.linearRampToValueAtTime(1, now + 0.06);
    }

    // 次低频冲击：58Hz 迅速下潜
    const sub = ctx.createOscillator();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(58, now);
    sub.frequency.exponentialRampToValueAtTime(24, now + 0.6);
    const subGain = ctx.createGain();
    subGain.gain.setValueAtTime(0, now);
    subGain.gain.linearRampToValueAtTime(0.5, now + 0.035);
    subGain.gain.exponentialRampToValueAtTime(0.001, now + 0.85);
    sub.connect(subGain).connect(this.master);
    sub.start(now);
    sub.stop(now + 0.9);

    // 音爆：高通白噪声短促爆破
    const burst = ctx.createBufferSource();
    burst.buffer = n.noiseLoop;
    burst.loop = true;
    const highpass = ctx.createBiquadFilter();
    highpass.type = 'highpass';
    highpass.frequency.value = 850;
    const burstGain = ctx.createGain();
    burstGain.gain.setValueAtTime(0.0001, now);
    burstGain.gain.linearRampToValueAtTime(0.4, now + 0.01);
    burstGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.5);
    burst.connect(highpass).connect(burstGain).connect(this.master);
    burst.start(now);
    burst.stop(now + 0.55);

    if (this.running) this.overrun(8600);
  }
}
