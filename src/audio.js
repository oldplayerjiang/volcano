/**
 * 纯 Web Audio API 合成的环境音：低频火山轰鸣 + 风噪 + 偶发轻微震颤。
 * 不依赖任何音频素材；stop() 会断开全部节点、清除定时器并关闭 AudioContext。
 *
 * @typedef {object} AmbientAudio
 * @property {() => boolean} toggle 切换开关，返回切换后的启用状态
 * @property {() => boolean} start 启动；首次调用须在用户手势中，返回是否真正启动
 * @property {() => void} stop 停止并释放资源，可重复调用
 * @property {(level: number) => void} setIntensity 设置强度 0..1，映射到 0..0.12 总增益
 * @property {boolean} enabled 当前是否正在播放
 */

const MAX_GAIN = 0.12;
const DEFAULT_INTENSITY = 0.6;
const FADE_IN = 1.2;

/**
 * 创建可开关的沉浸式环境音控制器。
 * 浏览器不支持 Web Audio 或处于非浏览器环境时，所有方法安全降级为空操作。
 *
 * @returns {AmbientAudio} 环境音控制器
 */
export function createAmbientAudio() {
  const hasWindow = typeof window !== 'undefined';
  const AudioContextCtor = hasWindow
    ? (window.AudioContext || window.webkitAudioContext)
    : null;
  const motionQuery = hasWindow && typeof window.matchMedia === 'function'
    ? window.matchMedia('(prefers-reduced-motion: reduce)')
    : null;

  let ctx = null;
  let master = null;
  let nodes = [];
  let tremorTimer = null;
  let motionAttached = false;
  let started = false;
  let intensity = DEFAULT_INTENSITY;
  let reduced = Boolean(motionQuery && motionQuery.matches);
  let mod = null;
  const tremors = new Set();

  /** 已停止的节点再次 stop 会抛错，统一吞掉。 */
  function safeStop(node) {
    try {
      if (node && typeof node.stop === 'function') node.stop();
    } catch { /* 已停止 */ }
  }

  function safeDisconnect(node) {
    try {
      if (node && typeof node.disconnect === 'function') node.disconnect();
    } catch { /* 已断开 */ }
  }

  function track(node) {
    nodes.push(node);
    return node;
  }

  /** 生成 4 秒可循环的白噪声缓冲，供轰鸣与风噪共用。 */
  function makeNoiseBuffer(context) {
    const length = Math.floor(context.sampleRate * 4);
    const buffer = context.createBuffer(1, length, context.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i += 1) data[i] = Math.random() * 2 - 1;
    return buffer;
  }

  /** 构建全部振荡器、滤波器与增益节点，并启动常驻声源。 */
  function buildGraph() {
    const noise = makeNoiseBuffer(ctx);
    const now = ctx.currentTime;

    master = track(ctx.createGain());
    master.gain.setValueAtTime(0, now);
    master.gain.linearRampToValueAtTime(intensity * MAX_GAIN, now + FADE_IN);
    master.connect(ctx.destination);

    // 低频火山轰鸣：两个低频振荡器叠加低通噪声，由慢速 LFO 推动起伏
    const rumble = track(ctx.createGain());
    rumble.gain.value = 0.85;
    rumble.connect(master);

    const sub = track(ctx.createOscillator());
    sub.type = 'sine';
    sub.frequency.value = 38;
    const subGain = track(ctx.createGain());
    subGain.gain.value = 0.7;
    sub.connect(subGain).connect(rumble);

    const body = track(ctx.createOscillator());
    body.type = 'triangle';
    body.frequency.value = 57;
    const bodyGain = track(ctx.createGain());
    bodyGain.gain.value = 0.16;
    body.connect(bodyGain).connect(rumble);

    const rumbleNoise = track(ctx.createBufferSource());
    rumbleNoise.buffer = noise;
    rumbleNoise.loop = true;
    const rumbleFilter = track(ctx.createBiquadFilter());
    rumbleFilter.type = 'lowpass';
    rumbleFilter.frequency.value = 140;
    const rumbleNoiseGain = track(ctx.createGain());
    rumbleNoiseGain.gain.value = 0.55;
    rumbleNoise.connect(rumbleFilter).connect(rumbleNoiseGain).connect(rumble);

    const rumbleLfo = track(ctx.createOscillator());
    rumbleLfo.frequency.value = 0.09;
    const rumbleDepth = track(ctx.createGain());
    rumbleDepth.gain.value = reduced ? 0.08 : 0.28;
    rumbleLfo.connect(rumbleDepth).connect(rumble.gain);

    // 风噪：带通白噪声，中心频率与音量由另一个慢速 LFO 调制
    const wind = track(ctx.createGain());
    wind.gain.value = 0.42;
    wind.connect(master);

    const windNoise = track(ctx.createBufferSource());
    windNoise.buffer = noise;
    windNoise.loop = true;
    const windFilter = track(ctx.createBiquadFilter());
    windFilter.type = 'bandpass';
    windFilter.frequency.value = 520;
    windFilter.Q.value = 0.6;
    windNoise.connect(windFilter).connect(wind);

    const windLfo = track(ctx.createOscillator());
    windLfo.frequency.value = 0.07;
    const windFreqDepth = track(ctx.createGain());
    windFreqDepth.gain.value = reduced ? 60 : 260;
    windLfo.connect(windFreqDepth).connect(windFilter.frequency);
    const windAmpDepth = track(ctx.createGain());
    windAmpDepth.gain.value = reduced ? 0.03 : 0.12;
    windLfo.connect(windAmpDepth).connect(wind.gain);

    mod = { rumbleDepth, windFreqDepth, windAmpDepth };

    sub.start(now);
    body.start(now);
    rumbleNoise.start(now);
    rumbleLfo.start(now);
    windNoise.start(now, 1.7); // 错开采样位置，避免与轰鸣噪声同相
    windLfo.start(now);
  }

  /** 一次轻微震颤：短促低频脉冲，结束后自动断开自身节点。 */
  function playTremor() {
    if (!ctx || !master) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.value = 26 + Math.random() * 14;
    gain.gain.setValueAtTime(0, now);
    gain.gain.linearRampToValueAtTime(0.18, now + 0.08);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.75);
    osc.connect(gain).connect(master);

    const entry = { osc, gain };
    tremors.add(entry);
    osc.onended = () => {
      tremors.delete(entry);
      safeDisconnect(osc);
      safeDisconnect(gain);
    };
    osc.start(now);
    osc.stop(now + 0.8);
  }

  /** 随机间隔（6~14 秒）递归调度震颤，仅保留一个定时器句柄。 */
  function scheduleTremor() {
    clearTimeout(tremorTimer);
    if (!ctx || reduced) return;
    tremorTimer = setTimeout(() => {
      tremorTimer = null;
      if (!ctx || reduced) return;
      playTremor();
      scheduleTremor();
    }, 6000 + Math.random() * 8000);
  }

  function onMotionChange(event) {
    const value = event && typeof event.matches === 'boolean'
      ? event.matches
      : (motionQuery && motionQuery.matches);
    reduced = Boolean(value);
    if (!ctx) return;
    const now = ctx.currentTime;
    if (mod) {
      mod.rumbleDepth.gain.setTargetAtTime(reduced ? 0.08 : 0.28, now, 0.4);
      mod.windFreqDepth.gain.setTargetAtTime(reduced ? 60 : 260, now, 0.4);
      mod.windAmpDepth.gain.setTargetAtTime(reduced ? 0.03 : 0.12, now, 0.4);
    }
    if (reduced) {
      clearTimeout(tremorTimer);
      tremorTimer = null;
    } else {
      scheduleTremor();
    }
  }

  function attachMotion() {
    if (!motionQuery || motionAttached) return;
    if (typeof motionQuery.addEventListener === 'function') {
      motionQuery.addEventListener('change', onMotionChange);
    } else if (typeof motionQuery.addListener === 'function') {
      motionQuery.addListener(onMotionChange);
    }
    motionAttached = true;
  }

  function detachMotion() {
    if (!motionQuery || !motionAttached) return;
    if (typeof motionQuery.removeEventListener === 'function') {
      motionQuery.removeEventListener('change', onMotionChange);
    } else if (typeof motionQuery.removeListener === 'function') {
      motionQuery.removeListener(onMotionChange);
    }
    motionAttached = false;
  }

  /** 仅当用户手势正在处理时允许首次发声；无 userActivation API 时交由浏览器自动播放策略兜底。 */
  function hasUserGesture() {
    if (!hasWindow) return false;
    const activation = typeof navigator !== 'undefined' ? navigator.userActivation : null;
    if (activation && typeof activation.isActive === 'boolean') return activation.isActive;
    return true;
  }

  /**
   * 启动环境音。首次调用必须同步发生在用户手势（如 click）回调中；
   * 非手势调用返回 false 且不创建任何音频资源。
   *
   * @returns {boolean} 是否启动成功
   */
  function start() {
    if (started) return true;
    if (!AudioContextCtor || !hasUserGesture()) return false;
    try {
      ctx = new AudioContextCtor();
      buildGraph();
      started = true;
      attachMotion();
      if (!reduced) scheduleTremor();
      const session = ctx;
      if (session.state === 'suspended' && typeof session.resume === 'function') {
        const pending = session.resume();
        if (pending && typeof pending.catch === 'function') {
          pending.catch(() => { if (ctx === session) stop(); });
        }
      }
      return true;
    } catch {
      stop();
      return false;
    }
  }

  /** 停止播放并释放 AudioContext、全部节点与定时器。 */
  function stop() {
    clearTimeout(tremorTimer);
    tremorTimer = null;
    detachMotion();

    const oldCtx = ctx;
    const oldMaster = master;
    const oldNodes = nodes;
    const oldTremors = Array.from(tremors);

    ctx = null;
    master = null;
    nodes = [];
    mod = null;
    tremors.clear();
    started = false;

    oldTremors.forEach(({ osc, gain }) => {
      osc.onended = null;
      safeStop(osc);
      safeDisconnect(osc);
      safeDisconnect(gain);
    });
    oldNodes.forEach((node) => {
      safeStop(node);
      safeDisconnect(node);
    });

    if (oldCtx) {
      try {
        if (oldMaster) oldMaster.gain.setTargetAtTime(0, oldCtx.currentTime, 0.03);
      } catch { /* 忽略 */ }
      // 极短淡出后关闭上下文，彻底释放音频线程；句柄仅被此一次性定时器持有
      setTimeout(() => {
        try {
          const closing = oldCtx.close();
          if (closing && typeof closing.catch === 'function') closing.catch(() => {});
        } catch { /* 已关闭 */ }
      }, 150);
    }
  }

  /** 切换播放状态。 */
  function toggle() {
    if (started) {
      stop();
      return false;
    }
    return start();
  }

  /**
   * 设置强度；0..1 之外的值会被裁剪，无效值忽略。总增益上限始终为 0.12。
   *
   * @param {number} level 0..1 的强度
   * @returns {void}
   */
  function setIntensity(level) {
    const value = Number(level);
    if (!Number.isFinite(value)) return;
    intensity = Math.min(1, Math.max(0, value));
    if (ctx && master) {
      master.gain.setTargetAtTime(intensity * MAX_GAIN, ctx.currentTime, 0.12);
    }
  }

  /** 火山选中声纳泛音脉冲（仅在环境音已开启时触发） */
  function playSelect(isRecent = false) {
    if (!started || !ctx || !master) return;
    try {
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      const base = isRecent ? 587.33 : 493.88;
      osc.frequency.setValueAtTime(base, now);
      osc.frequency.exponentialRampToValueAtTime(base * 1.498, now + 0.11);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.001, now);
      g.gain.linearRampToValueAtTime(0.32, now + 0.015);
      g.gain.exponentialRampToValueAtTime(0.0008, now + 0.36);
      osc.connect(g).connect(master);
      osc.start(now);
      osc.stop(now + 0.38);
    } catch { /* 忽略 */ }
  }

  /** 镜头跨洲飞行气流声（仅在环境音已开启时触发） */
  function playFly(angleRad = 1) {
    if (!started || !ctx || !master) return;
    try {
      const now = ctx.currentTime;
      const dur = Math.min(1.5, Math.max(0.45, 0.4 + angleRad * 0.34));
      const noise = makeNoiseBuffer(ctx);
      const src = ctx.createBufferSource();
      src.buffer = noise;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.Q.value = 1.8;
      bp.frequency.setValueAtTime(150, now);
      bp.frequency.exponentialRampToValueAtTime(440, now + dur * 0.45);
      bp.frequency.exponentialRampToValueAtTime(130, now + dur);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.001, now);
      g.gain.linearRampToValueAtTime(0.38, now + dur * 0.35);
      g.gain.exponentialRampToValueAtTime(0.0008, now + dur);
      src.connect(bp).connect(g).connect(master);
      src.start(now);
      src.stop(now + dur + 0.05);
    } catch { /* 忽略 */ }
  }

  /** VEI 喷发推演低频冲击波声（仅在环境音已开启时触发） */
  function playEruption(vei = 6) {
    if (!started || !ctx || !master) return;
    try {
      const now = ctx.currentTime;
      const scale = Math.min(1.4, 0.65 + (vei - 4) * 0.18);
      const sub = ctx.createOscillator();
      sub.type = 'sine';
      sub.frequency.setValueAtTime(102, now);
      sub.frequency.exponentialRampToValueAtTime(30, now + 0.9);
      const subGain = ctx.createGain();
      subGain.gain.setValueAtTime(0.001, now);
      subGain.gain.linearRampToValueAtTime(0.85 * scale, now + 0.03);
      subGain.gain.exponentialRampToValueAtTime(0.001, now + 1.2);
      sub.connect(subGain).connect(master);
      sub.start(now);
      sub.stop(now + 1.25);
    } catch { /* 忽略 */ }
  }

  /**
   * 火脉地震声纳脉冲：按火山岩浆黏度体制实时声化（用户开启地震声纳或点击人工激发时发声）
   * @param {'tremor' | 'strombolian' | 'vt-swarm'} regime
   * @param {number} [strength=1]
   */
  function playSeismicPulse(regime = 'strombolian', strength = 1) {
    if (!started) {
      if (!start()) return;
    }
    if (!ctx || !master) return;
    try {
      const now = ctx.currentTime;
      const amp = Math.min(1.5, Math.max(0.25, Number(strength) || 1));
      if (regime === 'tremor') {
        // 连续谐波岩浆湖共振：温暖双谐波低频脉动 (48Hz + 96Hz)
        const f1 = ctx.createOscillator();
        const f2 = ctx.createOscillator();
        f1.type = 'sine';
        f2.type = 'triangle';
        f1.frequency.setValueAtTime(48, now);
        f1.frequency.linearRampToValueAtTime(53, now + 0.45);
        f2.frequency.setValueAtTime(96, now);
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.001, now);
        g.gain.linearRampToValueAtTime(0.46 * amp, now + 0.14);
        g.gain.exponentialRampToValueAtTime(0.001, now + 0.95);
        f1.connect(g);
        f2.connect(g);
        g.connect(master);
        f1.start(now);
        f2.start(now);
        f1.stop(now + 1.0);
        f2.stop(now + 1.0);
      } else if (regime === 'vt-swarm') {
        // 高硅围岩脆性微破裂 P 波初至 + 热液裂隙 LP 谐振尾波
        const pOsc = ctx.createOscillator();
        pOsc.type = 'triangle';
        pOsc.frequency.setValueAtTime(250, now);
        pOsc.frequency.exponentialRampToValueAtTime(76, now + 0.14);
        const pg = ctx.createGain();
        pg.gain.setValueAtTime(0.001, now);
        pg.gain.linearRampToValueAtTime(0.42 * amp, now + 0.012);
        pg.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
        pOsc.connect(pg).connect(master);
        pOsc.start(now);
        pOsc.stop(now + 0.24);

        const lp = ctx.createOscillator();
        lp.type = 'sine';
        lp.frequency.setValueAtTime(116, now + 0.06);
        lp.frequency.exponentialRampToValueAtTime(64, now + 0.68);
        const lg = ctx.createGain();
        lg.gain.setValueAtTime(0.001, now + 0.06);
        lg.gain.linearRampToValueAtTime(0.34 * amp, now + 0.15);
        lg.gain.exponentialRampToValueAtTime(0.001, now + 0.72);
        lp.connect(lg).connect(master);
        lp.start(now + 0.06);
        lp.stop(now + 0.75);
      } else {
        // 斯特龙博利气泡团爆破闷响
        const slug = ctx.createOscillator();
        slug.type = 'sine';
        slug.frequency.setValueAtTime(88, now);
        slug.frequency.exponentialRampToValueAtTime(32, now + 0.52);
        const sg = ctx.createGain();
        sg.gain.setValueAtTime(0.001, now);
        sg.gain.linearRampToValueAtTime(0.62 * amp, now + 0.025);
        sg.gain.exponentialRampToValueAtTime(0.001, now + 0.65);
        slug.connect(sg).connect(master);
        slug.start(now);
        slug.stop(now + 0.68);
      }
    } catch { /* 忽略 */ }
  }

  return {
    toggle,
    start,
    stop,
    setIntensity,
    playSelect,
    playFly,
    playEruption,
    playSeismicPulse,
    get enabled() { return started; }
  };
}
