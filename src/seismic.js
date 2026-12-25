import { magmaFingerprint } from './petrology.js';

/**
 * 火脉地震声纳台 (Volcanic Tremor & Seismic Heliocorder Synthesizer)
 *
 * 依据 GVP 岩石地球化学（推定 SiO₂ 黏度）、构造背景与地貌类型，
 * 为全部 1209 座火山推演典型教学地震波形体制（连续谐波颤动 / 斯特龙博利气泡脉冲 / 构造破裂群震）。
 * 注：波形为基于火山物理体制的实时合成教学信号，非台网实时测震流。
 */

function makeStationCode(v) {
  const raw = String(v?.n || v?.id || 'VOLC').replace(/[^A-Za-z]/g, '').toUpperCase();
  const code = (raw.slice(0, 4) || 'IGNX').padEnd(4, 'X');
  return `TI.${code}.BHZ`;
}

/** 依据火山岩性与构造推导地震波形体制参数 */
export function deriveSeismicProfile(volcano) {
  const fp = magmaFingerprint(volcano) || { inferredSio2: 56, setting: 'unknown' };
  const sio2 = fp.inferredSio2 || 56;
  const typeStr = String(volcano?.t || '');
  const isCalderaOrDome = /Caldera|dome/i.test(typeStr);
  const isRecent = typeof volcano?.y === 'number' && volcano.y >= 2000;
  const activityBoost = isRecent ? 1.28 : typeof volcano?.y === 'number' && volcano.y >= 1900 ? 1.0 : 0.76;

  let regime = 'strombolian';
  let regimeZh = '斯特龙博利气泡脉冲 (Gas-Slug Burst)';
  let dominantHz = 2.7;
  let eventTag = 'SLUG';
  let color = '#ff9a4a';
  let desc = '中等黏度岩浆管道内大体积气体团周期性上升破裂，激发脉冲式爆发震相与指数衰减尾波。';

  if (sio2 <= 52 && !isCalderaOrDome) {
    regime = 'tremor';
    regimeZh = '连续谐波岩浆颤动 (Harmonic Tremor)';
    dominantHz = 1.45;
    eventTag = 'HARM';
    color = '#f5b971';
    desc = '低黏度玄武质熔岩在开放通道或熔岩湖内高速对流共振，产生准周期窄带低频连续谐波颤动。';
  } else if (sio2 >= 61 || isCalderaOrDome) {
    regime = 'vt-swarm';
    regimeZh = '构造破裂与长周期群震 (VT / LP Swarm)';
    dominantHz = 6.2;
    eventTag = 'VT/LP';
    color = '#4de1ff';
    desc = '高硅高黏度岩浆与高压热液顶托围岩产生脆性微破裂（高频 VT 初至）及裂隙流体共振（LP 尾波）。';
  }

  const baseAmplitudeUm = Number((14 * activityBoost * (regime === 'tremor' ? 1.15 : 1.0)).toFixed(1));
  const reducedDispCm2 = Number((baseAmplitudeUm * (regime === 'tremor' ? 0.85 : 0.62)).toFixed(1));

  return {
    volcanoId: volcano?.id || '',
    stationCode: makeStationCode(volcano),
    regime,
    regimeZh,
    dominantHz,
    baseAmplitudeUm,
    reducedDispCm2,
    inferredSio2: sio2,
    eventTag,
    color,
    desc,
    disclaimer: '基于岩浆黏度体制的教学合成波形 · 非实时地震台网数据'
  };
}

/** 采样 tSec 时刻的合成地震速度值 (μm/s)、事件触发标志与 16 频段能量谱 */
export function sampleSeismicWave(profile, tSec, manualPulseAge = -1) {
  const regime = profile?.regime || 'strombolian';
  const baseAmp = profile?.baseAmplitudeUm || 15;
  let val = 0;
  let env = 0.2;
  let onset = false;

  // 微弱背景地脉动噪声
  const microseism =
    Math.sin(tSec * 5.3) * 0.08 +
    Math.sin(tSec * 13.7 + 1.1) * 0.05 +
    Math.sin(tSec * 29.1 + 2.4) * 0.03;

  if (regime === 'tremor') {
    // 连续基频 + 二次/三次谐波 + 慢包络调制
    const beat = 0.62 + 0.38 * Math.sin(tSec * 0.85) * Math.cos(tSec * 0.37);
    const f0 = Math.PI * 2 * 1.45;
    val =
      (Math.sin(tSec * f0) * 0.66 +
        Math.sin(tSec * f0 * 2.0 + 0.5) * 0.28 +
        Math.sin(tSec * f0 * 3.0 + 1.2) * 0.12) *
      beat;
    env = 0.45 + 0.45 * Math.abs(beat);
    const cycle = tSec % 3.6;
    onset = cycle < 0.035;
  } else if (regime === 'strombolian') {
    // 每 3.1 秒一次气泡团爆破包络
    const period = 3.1;
    const local = tSec % period;
    const slugEnv = local < 0.12 ? local / 0.12 : Math.exp(-(local - 0.12) * 2.15);
    val =
      slugEnv *
      (Math.sin(tSec * 17.5) * 0.65 +
        Math.sin(tSec * 26.2 + 0.8) * 0.35);
    env = slugEnv;
    onset = local < 0.035;
  } else {
    // VT 高频脆性初至 + LP 谐振尾波（双脉冲序列）
    const period = 2.75;
    const local = tSec % period;
    const pWave = local < 0.06 ? local / 0.06 : Math.exp(-(local - 0.06) * 6.5);
    const lpCoda = local > 0.18 ? Math.exp(-(local - 0.18) * 1.85) * Math.min(1, (local - 0.18) * 8) : 0;
    val =
      pWave * Math.sin(tSec * 46.0) * 0.82 +
      lpCoda * Math.sin(tSec * 14.2) * 0.55;
    env = Math.max(pWave, lpCoda * 0.8);
    onset = local < 0.035;
  }

  // 叠加用户手动点击「激发岩浆脉动」的人工高压震源波包
  if (manualPulseAge >= 0 && manualPulseAge < 2.6) {
    const pEnv = manualPulseAge < 0.08
      ? manualPulseAge / 0.08
      : Math.exp(-(manualPulseAge - 0.08) * 1.75);
    const manualWave =
      pEnv *
      1.65 *
      (Math.sin(manualPulseAge * 34.0) * 0.65 + Math.sin(manualPulseAge * 15.0) * 0.45);
    val += manualWave;
    env = Math.min(1.6, env + pEnv);
  }

  const velocityUmS = Number(((val + microseism) * baseAmp).toFixed(2));

  // 生成 16 频段 (0.5 ~ 15 Hz) 归一化频谱柱高度
  const centerIdx = regime === 'tremor' ? 2.2 : regime === 'strombolian' ? 5.2 : 10.5;
  const width = regime === 'tremor' ? 2.1 : regime === 'strombolian' ? 3.4 : 4.2;
  const spectrum16 = new Array(16);
  for (let i = 0; i < 16; i++) {
    const dist = (i - centerIdx) / width;
    const bell = Math.exp(-dist * dist);
    const harmonic2 = regime === 'tremor' ? Math.exp(-Math.pow((i - 5.0) / 1.4, 2)) * 0.55 : 0;
    const jitter = 0.82 + 0.18 * Math.sin(tSec * (4 + i * 0.7) + i);
    spectrum16[i] = Math.max(0.06, Math.min(1, (bell + harmonic2) * (0.32 + env * 0.68) * jitter));
  }

  return { velocityUmS, envelope: env, isEventOnset: onset, spectrum16 };
}

/**
 * 实时 60fps Canvas 火山地震记录鼓与频谱渲染器
 */
export class SeismicMonitor {
  constructor({ onAcousticPulse = null } = {}) {
    this.onAcousticPulse = onAcousticPulse;
    this.canvas = null;
    this.ctx = null;
    this.profile = null;
    this.sonarEnabled = false;
    this.rafId = 0;
    this.t = 0;
    this.lastTs = 0;
    this.manualPulseStart = -99;
    this.lastOnsetSoundT = -99;
    this.samples = [];
    this.maxSamples = 220;
  }

  attach(canvas, volcano, { preserveSonar = true } = {}) {
    this.stopLoop();
    if (!preserveSonar) this.sonarEnabled = false;
    this.canvas = canvas;
    this.ctx = canvas ? canvas.getContext('2d') : null;
    this.profile = volcano ? deriveSeismicProfile(volcano) : null;
    this.samples = [];
    this.t = Math.random() * 10;
    this.manualPulseStart = -99;
    if (!this.canvas || !this.ctx || !this.profile) return;

    // 预填充初始历史波形，打开面板即刻呈现饱满示波轨迹
    for (let i = 0; i < this.maxSamples; i++) {
      this.t += 0.025;
      const s = sampleSeismicWave(this.profile, this.t, -1);
      this.samples.push({ v: s.velocityUmS, onset: s.isEventOnset });
    }
    this.lastTs = performance.now();
    this._loop(this.lastTs);
  }

  setSonar(enabled) {
    this.sonarEnabled = Boolean(enabled);
    if (this.sonarEnabled && this.profile) {
      this.onAcousticPulse?.(this.profile.regime, 0.85);
      this.lastOnsetSoundT = this.t;
    }
    return this.sonarEnabled;
  }

  injectPulse() {
    if (!this.profile) return;
    this.manualPulseStart = this.t;
    this.onAcousticPulse?.(this.profile.regime, 1.25);
  }

  stopLoop() {
    if (this.rafId) {
      cancelAnimationFrame(this.rafId);
      this.rafId = 0;
    }
  }

  _loop(now) {
    if (!this.canvas || !this.canvas.isConnected || !this.ctx || !this.profile) {
      this.rafId = 0;
      return;
    }
    this.rafId = requestAnimationFrame((ts) => this._loop(ts));
    const dt = Math.min(0.06, Math.max(0.008, (now - this.lastTs) / 1000));
    this.lastTs = now;
    this.t += dt;

    const pulseAge = this.manualPulseStart >= 0 ? this.t - this.manualPulseStart : -1;
    const frame = sampleSeismicWave(this.profile, this.t, pulseAge);
    const isManualOnset = pulseAge >= 0 && pulseAge < 0.04;
    this.samples.push({
      v: frame.velocityUmS,
      onset: frame.isEventOnset || isManualOnset,
      manual: isManualOnset
    });
    if (this.samples.length > this.maxSamples) this.samples.shift();

    if (this.sonarEnabled && frame.isEventOnset && this.t - this.lastOnsetSoundT > 1.35) {
      this.lastOnsetSoundT = this.t;
      this.onAcousticPulse?.(this.profile.regime, 0.72);
    }

    this._draw(frame);
  }

  _draw(frame) {
    const canvas = this.canvas;
    const ctx = this.ctx;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = canvas.clientWidth || 340;
    const h = canvas.clientHeight || 118;
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
    }
    ctx.save();
    ctx.scale(dpr, dpr);

    // 背景与示波网格
    ctx.fillStyle = '#050811';
    ctx.fillRect(0, 0, w, h);

    const waveH = h - 28;
    const midY = waveH * 0.52;

    ctx.strokeStyle = 'rgba(130, 175, 230, 0.08)';
    ctx.lineWidth = 1;
    for (let x = 28; x < w; x += 36) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, waveH);
      ctx.stroke();
    }
    for (const y of [midY - waveH * 0.3, midY, midY + waveH * 0.3]) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
      ctx.stroke();
    }

    // 震相拾取竖线标签 (P / SLUG / HARM)
    const n = this.samples.length;
    const scaleY = (waveH * 0.38) / Math.max(10, this.profile.baseAmplitudeUm * 1.45);
    ctx.font = '9px ui-monospace, SFMono-Regular, Menlo, monospace';
    for (let i = 4; i < n; i++) {
      if (!this.samples[i].onset) continue;
      const x = (i / (this.maxSamples - 1)) * w;
      ctx.strokeStyle = this.samples[i].manual ? 'rgba(255, 110, 56, 0.65)' : 'rgba(245, 185, 113, 0.28)';
      ctx.beginPath();
      ctx.moveTo(x, 6);
      ctx.lineTo(x, waveH - 4);
      ctx.stroke();
      ctx.fillStyle = this.samples[i].manual ? '#ff7e47' : 'rgba(245, 185, 113, 0.78)';
      ctx.fillText(this.samples[i].manual ? 'P-SHOT' : this.profile.eventTag, x + 3, 13);
    }

    // 主速度波形绘制
    ctx.strokeStyle = this.profile.color;
    ctx.lineWidth = 1.65;
    ctx.shadowColor = this.profile.color;
    ctx.shadowBlur = 7;
    ctx.beginPath();
    for (let i = 0; i < n; i++) {
      const x = (i / (this.maxSamples - 1)) * w;
      const y = Math.max(4, Math.min(waveH - 4, midY - this.samples[i].v * scaleY));
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
    ctx.shadowBlur = 0;

    // 右端实时扫描光点
    if (n > 0) {
      const lastY = Math.max(4, Math.min(waveH - 4, midY - this.samples[n - 1].v * scaleY));
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(w - 2, lastY, 2.6, 0, Math.PI * 2);
      ctx.fill();
    }

    // 台站水印（左下）与实时速度读数（右下），避免与顶部震相拾取标签重叠
    ctx.fillStyle = 'rgba(205, 220, 240, 0.72)';
    ctx.fillText(`${this.profile.stationCode} · f₀=${this.profile.dominantHz}Hz`, 8, waveH - 6);
    const vTxt = `${frame.velocityUmS >= 0 ? '+' : ''}${frame.velocityUmS.toFixed(1)} μm/s`;
    ctx.fillStyle = this.profile.color;
    ctx.textAlign = 'right';
    ctx.fillText(vTxt, w - 8, waveH - 6);
    ctx.textAlign = 'left';

    // 底部 16 频段实时能量谱 (0.5 – 15 Hz)
    const specTop = waveH + 4;
    const specH = h - specTop - 4;
    const barGap = 3;
    const barW = (w - 16 - barGap * 15) / 16;
    for (let i = 0; i < 16; i++) {
      const amp = frame.spectrum16[i];
      const bh = Math.max(2, amp * specH);
      const bx = 8 + i * (barW + barGap);
      const by = specTop + (specH - bh);
      ctx.fillStyle = amp > 0.65 ? this.profile.color : 'rgba(110, 210, 255, 0.36)';
      ctx.fillRect(bx, by, barW, bh);
    }

    ctx.restore();
  }
}

