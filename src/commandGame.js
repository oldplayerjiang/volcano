/**
 * 火脉急报（ERUPTION COMMAND）—— 制图级 canvas 渲染与交互控制器
 * 静态等高线地形底图缓存，动态熔岩/火山灰/测震遥测实时合成。
 */
import { SIM, createSimState, stepSim, applyAction, siteAt, alertLevel } from './commandSim.js';

const CW = 960, CH = 600, CELL = 10;
const BEST_KEY = 'volcano-command-best-v1';
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;

function loadBest(storage) {
  try {
    const s = storage || (typeof localStorage !== 'undefined' ? localStorage : null);
    const v = Number(s?.getItem(BEST_KEY));
    return Number.isFinite(v) && v > 0 ? Math.floor(v) : 0;
  } catch { return 0; }
}
function saveBest(v, storage) {
  try { (storage || (typeof localStorage !== 'undefined' ? localStorage : null))?.setItem(BEST_KEY, String(Math.floor(v))); }
  catch { /* 隐私模式忽略 */ }
}

const ALERT = [
  { name: '绿色 · 正常', color: '#5fe0a8' },
  { name: '黄色 · 注意', color: '#ffd166' },
  { name: '橙色 · 警戒', color: '#ff9b4a' },
  { name: '红色 · 危险', color: '#ff5a4a' }
];

export class CommandGame {
  constructor({ canvas, hud = {}, overlay = {}, onEvent = () => {}, getAudio = () => null, storage = null } = {}) {
    this.canvas = canvas;
    this.ctx = canvas?.getContext('2d') || null;
    this.hud = hud;
    this.overlay = overlay;
    this.onEvent = onEvent;
    this.getAudio = getAudio;
    this.storage = storage;
    this.state = createSimState();
    this.tool = 'evacuate';
    this.hover = null;
    this.active = false;
    this.raf = 0;
    this.last = 0;
    this.animTime = 0;
    this.best = loadBest(storage);
    this.toasts = [];
    this.tremorHistory = new Float32Array(160);
    this.tremorCursor = 0;
    this.tremorTick = 0;
    this._hudCache = {};
    this.dpr = Math.min(typeof devicePixelRatio !== 'undefined' ? devicePixelRatio : 1, 2);
    if (canvas) { canvas.width = CW * this.dpr; canvas.height = CH * this.dpr; }
    this.baseLayer = this._buildBaseLayer();
    this.lavaLayer = document.createElement('canvas');
    this.lavaLayer.width = SIM.w; this.lavaLayer.height = SIM.h;
    this.lavaCtx = this.lavaLayer.getContext('2d');
    this.lavaImage = this.lavaCtx.createImageData(SIM.w, SIM.h);
    this._loop = this._loop.bind(this);
    this._onKeyDown = this._onKeyDown.bind(this);
    this._onPointerMove = this._onPointerMove.bind(this);
    this._onPointerDown = this._onPointerDown.bind(this);
  }

  /** 离线生成带山体阴影与等高线的地形底图 */
  _buildBaseLayer() {
    const c = document.createElement('canvas');
    c.width = CW; c.height = CH;
    const g = c.getContext('2d');
    const e = this.state.elevation;
    const img = g.createImageData(CW, CH);
    const at = (fx, fy) => {
      const x = clamp(fx, 0, SIM.w - 1), y = clamp(fy, 0, SIM.h - 1);
      const x0 = Math.floor(x), y0 = Math.floor(y);
      const x1 = Math.min(SIM.w - 1, x0 + 1), y1 = Math.min(SIM.h - 1, y0 + 1);
      const tx = x - x0, ty = y - y0;
      return lerp(lerp(e[y0 * SIM.w + x0], e[y0 * SIM.w + x1], tx), lerp(e[y1 * SIM.w + x0], e[y1 * SIM.w + x1], tx), ty);
    };

    for (let py = 0; py < CH; py += 1) {
      for (let px = 0; px < CW; px += 1) {
        const fx = px / CELL, fy = py / CELL;
        const h = at(fx, fy);
        const dx = at(fx + 0.6, fy) - at(fx - 0.6, fy);
        const dy = at(fx, fy + 0.6) - at(fx, fy - 0.6);
        const shade = clamp(0.80 + (-dx * 3.2 - dy * 3.2), 0.48, 1.32);
        let r, gr, b;
        if (h < 0.035) {
          const t = h / 0.035;
          r = lerp(8, 18, t); gr = lerp(20, 44, t); b = lerp(36, 62, t);
        } else {
          const t = clamp((h - 0.035) / 0.9, 0, 1);
          r = lerp(42, 132, t); gr = lerp(48, 116, t); b = lerp(48, 104, t);
          if (t > 0.72) { const k = (t - 0.72) / 0.28; r = lerp(r, 168, k); gr = lerp(gr, 148, k); b = lerp(b, 132, k); }
        }
        const i = (py * CW + px) * 4;
        img.data[i] = clamp(r * shade, 0, 255);
        img.data[i + 1] = clamp(gr * shade, 0, 255);
        img.data[i + 2] = clamp(b * shade, 0, 255);
        img.data[i + 3] = 255;
      }
    }
    g.putImageData(img, 0, 0);

    // 等高线（每 0.075 高程一级）
    g.lineWidth = 1;
    for (let y = 0; y < SIM.h - 1; y += 1) {
      for (let x = 0; x < SIM.w - 1; x += 1) {
        const h = e[y * SIM.w + x];
        if (h <= 0.035) continue;
        if (Math.floor(h / 0.075) !== Math.floor(e[y * SIM.w + x + 1] / 0.075)) {
          g.strokeStyle = 'rgba(255,226,186,0.17)';
          g.beginPath(); g.moveTo((x + 1) * CELL, y * CELL); g.lineTo((x + 1) * CELL, (y + 1) * CELL); g.stroke();
        }
        if (Math.floor(h / 0.075) !== Math.floor(e[(y + 1) * SIM.w + x] / 0.075)) {
          g.strokeStyle = 'rgba(255,226,186,0.17)';
          g.beginPath(); g.moveTo(x * CELL, (y + 1) * CELL); g.lineTo((x + 1) * CELL, (y + 1) * CELL); g.stroke();
        }
      }
    }
    g.strokeStyle = 'rgba(140,180,210,0.08)';
    for (let x = 0; x <= CW; x += 96) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, CH); g.stroke(); }
    for (let y = 0; y <= CH; y += 100) { g.beginPath(); g.moveTo(0, y); g.lineTo(CW, y); g.stroke(); }
    g.fillStyle = 'rgba(190,215,235,0.28)';
    g.font = '10px monospace';
    for (let x = 96; x < CW; x += 192) g.fillText('E' + String(x / 10).padStart(2, '0'), x + 4, 14);
    for (let y = 100; y < CH - 100; y += 200) g.fillText('N' + String(60 - y / 10).padStart(2, '0'), 6, y - 4);
    const v = g.createRadialGradient(CW / 2, CH / 2, 180, CW / 2, CH / 2, 620);
    v.addColorStop(0, 'rgba(0,0,0,0)'); v.addColorStop(1, 'rgba(3,7,14,0.55)');
    g.fillStyle = v; g.fillRect(0, 0, CW, CH);
    return c;
  }

  activate() {
    if (this.active) return;
    this.active = true;
    this.last = 0;
    window.addEventListener('keydown', this._onKeyDown);
    this.canvas?.addEventListener('pointermove', this._onPointerMove);
    this.canvas?.addEventListener('pointerdown', this._onPointerDown);
    this.raf = requestAnimationFrame(this._loop);
  }

  deactivate() {
    this.active = false;
    if (this.raf) cancelAnimationFrame(this.raf);
    this.raf = 0;
    window.removeEventListener('keydown', this._onKeyDown);
    this.canvas?.removeEventListener('pointermove', this._onPointerMove);
    this.canvas?.removeEventListener('pointerdown', this._onPointerDown);
    this.hover = null;
    if (this.state.status === 'playing') this._commitBest();
  }

  start() {
    this.state = createSimState();
    this.state.status = 'playing';
    this.toasts.length = 0;
    this.tremorHistory.fill(0);
    this.tremorCursor = 0;
    this.last = 0;
    this._updateHud(true);
    this.onEvent({ type: 'playing' });
    if (!this.active) this.activate();
  }

  setTool(tool) { if (['evacuate', 'barrier', 'sensor'].includes(tool)) this.tool = tool; }
  togglePause() {
    if (this.state.status !== 'playing') return;
    this.state.paused = !this.state.paused;
    this._toast(this.state.paused ? '推演已暂停' : '推演继续', '#ffd3a0');
  }
  toggleSpeed() {
    this.state.speed = this.state.speed === 1 ? 2 : 1;
    this._toast('推演速度 ' + this.state.speed + '×', '#7fe6ff');
  }

  _toast(text, color = '#ffd3a0') {
    this.toasts.push({ text, color, life: 3.4, max: 3.4 });
    if (this.toasts.length > 5) this.toasts.shift();
  }

  _sfx(kind) {
    const a = this.getAudio?.();
    if (!a) return;
    try {
      if (kind === 'warn') a.playEruption?.(2);
      else if (kind === 'ok') a.playSelect?.(false);
      else if (kind === 'bad') a.playEruption?.(4);
      else if (kind === 'start') a.playFly?.();
    } catch { /* 静默 */ }
  }

  _onKeyDown(e) {
    if (!this.active) return;
    const k = e.key.toLowerCase();
    if (k === '1') this.setTool('evacuate');
    else if (k === '2') this.setTool('barrier');
    else if (k === '3') this.setTool('sensor');
    else if (k === ' ') { e.preventDefault(); if (this.state.status !== 'playing') this.start(); else this.togglePause(); }
    else if (k === 'f') this.toggleSpeed();
    else if (k === 'r') this.start();
    else return;
    this.onEvent({ type: 'tool', tool: this.tool });
  }

  _cellFromEvent(e) {
    const rect = this.canvas.getBoundingClientRect();
    if (!rect.width) return null;
    return {
      x: clamp(Math.floor((e.clientX - rect.left) / rect.width * SIM.w), 0, SIM.w - 1),
      y: clamp(Math.floor((e.clientY - rect.top) / rect.height * SIM.h), 0, SIM.h - 1)
    };
  }
  _onPointerMove(e) { this.hover = this._cellFromEvent(e); }
  _onPointerDown(e) {
    if (!this.active) return;
    const cell = this._cellFromEvent(e);
    if (!cell) return;
    if (this.state.status !== 'playing') { this.start(); return; }
    const res = applyAction(this.state, { type: this.tool, ...cell });
    if (res.ok) {
      this._sfx('ok');
      for (const ev of res.events) {
        this._toast(ev.type === 'evac-order' ? '已下达疏散令：' + ev.name : ev.type === 'barrier' ? '熔岩导流屏障已建成' : '测震监测站已部署', '#7fe6ff');
      }
    } else {
      const msg = { budget: '应急经费不足', site: '该处无可疏散聚落', sea: '不能在水域施工', occupied: '此处已有屏障', limit: '已达部署上限', near: '监测站间距过近' }[res.reason];
      if (msg) this._toast(msg, '#ff9b6a');
    }
  }

  _commitBest() {
    if (this.state.score > this.best) { this.best = Math.floor(this.state.score); saveBest(this.best, this.storage); }
  }

  _handleEvents(events) {
    for (const ev of events) {
      if (ev.type === 'phase') { this._toast('喷发阶段：' + ev.name, '#ffd3a0'); this._sfx('warn'); }
      else if (ev.type === 'warning') { this._toast('⚠ ' + ev.text, ev.level === 'red' ? '#ff6a4a' : '#ffb454'); this._sfx('warn'); }
      else if (ev.type === 'evacuated') { this._toast('✓ ' + ev.name + ' 已完成疏散（' + ev.population + ' 人）', '#8ef0c0'); this._sfx('ok'); }
      else if (ev.type === 'site-hit') { this._toast('✕ 熔岩抵达 ' + ev.name + '，损失 ' + ev.lost + ' 人', '#ff5a4a'); this._sfx('bad'); }
      else if (ev.type === 'over') {
        this._commitBest();
        this._showOverlay('over', { ...ev, best: this.best });
        this.onEvent({ ...ev, best: this.best });
      }
    }
  }

  _loop(ts) {
    if (!this.active) return;
    this.raf = requestAnimationFrame(this._loop);
    const dt = this.last ? Math.min((ts - this.last) / 1000, 0.05) : 0;
    this.last = ts;
    this.animTime += dt;
    if (this.state.status === 'playing') {
      const events = stepSim(this.state, dt);
      if (events.length) this._handleEvents(events);
    }
    this.tremorTick += dt;
    if (this.tremorTick >= 0.06) {
      this.tremorTick = 0;
      this.tremorHistory[this.tremorCursor] = this.state.tremor * (0.7 + Math.random() * 0.3);
      this.tremorCursor = (this.tremorCursor + 1) % this.tremorHistory.length;
    }
    for (let i = this.toasts.length - 1; i >= 0; i -= 1) {
      this.toasts[i].life -= dt;
      if (this.toasts[i].life <= 0) this.toasts.splice(i, 1);
    }
    this._render();
    this._updateHud();
  }

  _renderLava() {
    const { lava, heat, crust, barriers } = this.state;
    const d = this.lavaImage.data;
    for (let i = 0; i < lava.length; i += 1) {
      const m = lava[i], h = heat[i], o = i * 4;
      if (m > 0.012) {
        const hot = clamp(m * (0.45 + h * 0.9), 0, 1);
        const edge = clamp(hot * 1.6, 0, 1);
        d[o] = clamp(120 + 135 * edge, 0, 255);
        d[o + 1] = clamp(24 + 180 * hot * hot, 0, 255);
        d[o + 2] = clamp(8 + 90 * Math.pow(hot, 4), 0, 255);
        d[o + 3] = clamp(90 + 165 * clamp(m * 2.2, 0, 1), 0, 255);
      } else if (crust[i] > 0.05) {
        d[o] = 46; d[o + 1] = 38; d[o + 2] = 36; d[o + 3] = clamp(crust[i] * 150, 0, 160);
      } else if (barriers[i]) {
        d[o] = 96; d[o + 1] = 122; d[o + 2] = 140; d[o + 3] = 230;
      } else {
        d[o + 3] = 0;
      }
    }
    this.lavaCtx.putImageData(this.lavaImage, 0, 0);
  }

  _render() {
    const ctx = this.ctx;
    if (!ctx) return;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.drawImage(this.baseLayer, 0, 0);
    this._renderLava();
    ctx.save();
    ctx.imageSmoothingEnabled = true;
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = 0.42 + 0.08 * Math.sin(this.animTime * 2.1);
    ctx.drawImage(this.lavaLayer, -6, -6, CW + 12, CH + 12);
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
    ctx.drawImage(this.lavaLayer, 0, 0, CW, CH);
    ctx.restore();
    this._drawAsh(ctx);
    this._drawSites(ctx);
    this._drawSensors(ctx);
    this._drawVents(ctx);
    this._drawHover(ctx);
    this._drawTelemetry(ctx);
    this._drawToasts(ctx);
  }

  _drawAsh(ctx) {
    const s = this.state;
    if (s.ash < 0.02) return;
    ctx.save();
    ctx.globalCompositeOperation = 'multiply';
    for (let i = 0; i < 16; i += 1) {
      const life = ((this.animTime * 0.08 + i / 16) % 1);
      const dist = 20 + life * 420;
      const x = SIM.cx * CELL + Math.cos(s.windAngle) * dist + Math.sin(i * 3.1) * 26 * life;
      const y = SIM.cy * CELL + Math.sin(s.windAngle) * dist + Math.cos(i * 2.3) * 22 * life;
      const r = (24 + life * 110) * (0.6 + s.ash * 0.7);
      const g = ctx.createRadialGradient(x, y, 2, x, y, r);
      g.addColorStop(0, 'rgba(18,14,20,' + (0.34 * s.ash * (1 - life)) + ')');
      g.addColorStop(1, 'rgba(18,14,20,0)');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();
    const wx = 890, wy = 44;
    ctx.save();
    ctx.translate(wx, wy); ctx.rotate(s.windAngle);
    ctx.strokeStyle = 'rgba(190,220,240,0.65)'; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.moveTo(-18, 0); ctx.lineTo(18, 0); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(18, 0); ctx.lineTo(11, -5); ctx.lineTo(11, 5); ctx.closePath();
    ctx.fillStyle = 'rgba(190,220,240,0.75)'; ctx.fill();
    ctx.restore();
    ctx.fillStyle = 'rgba(190,220,240,0.6)'; ctx.font = '10px monospace'; ctx.textAlign = 'center';
    ctx.fillText('WIND', wx, wy + 22);
  }

  _drawSites(ctx) {
    for (const s of this.state.sites) {
      const x = s.x * CELL + CELL / 2, y = s.y * CELL + CELL / 2;
      const color = s.damaged ? '#ff5a4a' : s.evacuated ? '#8ef0c0' : s.evacuating ? '#ffd166' : '#7fe6ff';
      const pulse = s.heat > 0.05 ? 0.5 + 0.5 * Math.sin(this.animTime * 6) : 0;
      if (s.heat > 0.05 || s.evacuating) {
        ctx.beginPath();
        ctx.arc(x, y, 20 + pulse * 10, 0, Math.PI * 2);
        ctx.strokeStyle = s.heat > 0.05 ? 'rgba(255,90,60,' + (0.25 + 0.45 * pulse) + ')' : 'rgba(255,209,102,0.45)';
        ctx.lineWidth = 2; ctx.stroke();
      }
      ctx.save();
      ctx.translate(x, y);
      ctx.beginPath();
      for (let k = 0; k < 6; k += 1) {
        const a = k * Math.PI / 3 - Math.PI / 6;
        const px = Math.cos(a) * 10, py = Math.sin(a) * 10;
        k ? ctx.lineTo(px, py) : ctx.moveTo(px, py);
      }
      ctx.closePath();
      ctx.fillStyle = 'rgba(8,15,26,0.9)'; ctx.fill();
      ctx.strokeStyle = color; ctx.lineWidth = 2; ctx.stroke();
      ctx.beginPath(); ctx.arc(0, 0, 3, 0, Math.PI * 2); ctx.fillStyle = color; ctx.fill();
      if (s.evacuating && !s.evacuated && !s.damaged) {
        ctx.beginPath(); ctx.arc(0, 0, 15, -Math.PI / 2, -Math.PI / 2 + s.evacProgress * Math.PI * 2);
        ctx.strokeStyle = '#8ef0c0'; ctx.lineWidth = 2.5; ctx.stroke();
      }
      ctx.restore();
      ctx.font = '600 11px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = 'rgba(6,10,18,0.75)';
      ctx.fillRect(x - 58, y + 14, 116, 17);
      ctx.fillStyle = color;
      const tag = s.damaged ? '受灾' : s.evacuated ? '已疏散' : s.evacuating ? '疏散中' : s.population + ' 人';
      ctx.fillText(s.name + ' · ' + tag, x, y + 26);
    }
  }

  _drawSensors(ctx) {
    for (const sn of this.state.sensors) {
      const x = sn.x * CELL + 5, y = sn.y * CELL + 5;
      const r = 8 + (this.animTime * 18 % 26);
      ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(127,230,255,' + (0.45 * (1 - r / 34)) + ')'; ctx.lineWidth = 1.2; ctx.stroke();
      ctx.beginPath(); ctx.arc(x, y, 4, 0, Math.PI * 2);
      ctx.fillStyle = '#7fe6ff'; ctx.fill();
    }
  }

  _drawVents(ctx) {
    if (this.state.phase.vent <= 0) return;
    const vents = [SIM.vent];
    if (this.state.phase.id === 'paroxysm' || this.state.phase.id === 'lava') vents.push([66, 34], [52, 41], [42, 18]);
    for (const [vx, vy] of vents) {
      const x = vx * CELL + 5, y = vy * CELL + 5;
      const r = 10 + 6 * Math.sin(this.animTime * 4);
      ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(255,120,60,0.7)'; ctx.lineWidth = 1.5; ctx.stroke();
    }
  }

  _drawHover(ctx) {
    if (!this.hover || this.state.status !== 'playing') return;
    const { x, y } = this.hover;
    const color = this.tool === 'evacuate' ? '#ffd166' : this.tool === 'barrier' ? '#8eb8d8' : '#7fe6ff';
    ctx.save();
    ctx.strokeStyle = color; ctx.lineWidth = 1.5;
    ctx.setLineDash([4, 3]);
    ctx.strokeRect(x * CELL + 1, y * CELL + 1, CELL - 2, CELL - 2);
    ctx.setLineDash([]);
    if (this.tool === 'evacuate') {
      const s = siteAt(this.state, x, y);
      if (s) {
        ctx.beginPath(); ctx.arc(s.x * CELL + 5, s.y * CELL + 5, 22, 0, Math.PI * 2);
        ctx.strokeStyle = 'rgba(255,209,102,0.75)'; ctx.stroke();
      }
    }
    ctx.restore();
  }

  _drawTelemetry(ctx) {
    const y = CH - 74;
    ctx.save();
    ctx.fillStyle = 'rgba(5,10,19,0.88)';
    ctx.fillRect(0, y, CW, 74);
    ctx.strokeStyle = 'rgba(255,180,110,0.28)'; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(CW, y); ctx.stroke();
    ctx.fillStyle = 'rgba(127,230,255,0.72)'; ctx.font = '10px monospace'; ctx.textAlign = 'left';
    ctx.fillText('SEISMIC / 地震波形', 16, y + 16);
    ctx.beginPath();
    const N = this.tremorHistory.length, base = y + 40;
    for (let i = 0; i < N; i += 1) {
      const v = this.tremorHistory[(this.tremorCursor + i) % N];
      const px = 16 + i * 2.35;
      const py = base + Math.sin(i * 1.7 + this.animTime * 18) * v * 19 + (Math.random() - 0.5) * v * 4;
      i ? ctx.lineTo(px, py) : ctx.moveTo(px, py);
    }
    ctx.strokeStyle = this.state.tremor > 0.6 ? '#ff9b6a' : '#7fe6ff'; ctx.lineWidth = 1.4; ctx.stroke();
    const bars = [['SO₂ 通量', this.state.so2, '#ffd166'], ['地表形变', this.state.deform, '#a6b7ff']];
    bars.forEach(([label, val, col], k) => {
      const bx = 420 + k * 130, by = y + 22;
      ctx.fillStyle = 'rgba(190,210,230,0.75)'; ctx.font = '10px monospace'; ctx.fillText(label, bx, by);
      ctx.fillStyle = 'rgba(255,255,255,0.08)'; ctx.fillRect(bx, by + 8, 106, 7);
      ctx.fillStyle = col; ctx.fillRect(bx, by + 8, 106 * clamp(val, 0, 1), 7);
    });
    const al = ALERT[alertLevel(this.state) - 1] || ALERT[0];
    ctx.fillStyle = al.color; ctx.font = '600 12px system-ui, sans-serif';
    ctx.fillText('● ' + al.name, 700, y + 30);
    const px = 16, py = y + 62, pw = CW - 32;
    const total = SIM.phases.reduce((a, p) => a + p.duration, 0);
    let done = 0;
    SIM.phases.forEach((p, i) => {
      const seg = p.duration / total * pw;
      ctx.fillStyle = i <= this.state.phaseIndex ? 'rgba(255,130,70,0.72)' : 'rgba(255,255,255,0.10)';
      ctx.fillRect(px + done, py, seg - 3, 5);
      if (i === this.state.phaseIndex) {
        ctx.fillStyle = '#ffd3a0';
        ctx.fillRect(px + done, py, seg * clamp(this.state.phaseTime / p.duration, 0, 1) - 3, 5);
      }
      done += seg;
    });
    ctx.restore();
  }

  _drawToasts(ctx) {
    ctx.save();
    ctx.textAlign = 'center';
    ctx.font = '600 12px system-ui, sans-serif';
    this.toasts.forEach((t, i) => {
      const a = clamp(t.life / 0.6, 0, 1);
      const y = 44 + i * 26;
      ctx.globalAlpha = a;
      const w = ctx.measureText(t.text).width + 28;
      ctx.fillStyle = 'rgba(6,11,20,0.82)';
      ctx.fillRect(CW / 2 - w / 2, y - 16, w, 22);
      ctx.strokeStyle = t.color; ctx.lineWidth = 1;
      ctx.strokeRect(CW / 2 - w / 2, y - 16, w, 22);
      ctx.fillStyle = t.color;
      ctx.fillText(t.text, CW / 2, y - 1);
    });
    ctx.restore();
  }

  _updateHud(force = false) {
    const s = this.state;
    const totalPop = s.sites.reduce((a, x) => a + x.population, 0);
    const savedPop = s.sites.reduce((a, x) => a + (x.evacuated ? x.population : 0), 0);
    const values = {
      score: String(Math.floor(s.score)),
      saved: savedPop + ' / ' + totalPop,
      alert: ALERT[alertLevel(s) - 1]?.name || '绿色 · 正常',
      phase: s.phase.name + (s.paused ? ' · 暂停' : ''),
      budget: String(Math.floor(s.budget)),
      science: String(Math.floor(s.science)),
      best: String(Math.floor(Math.max(this.best, s.score)))
    };
    for (const [key, el] of Object.entries(this.hud)) {
      if (!el) continue;
      if (force || this._hudCache[key] !== values[key]) {
        el.textContent = values[key];
        this._hudCache[key] = values[key];
      }
    }
  }

  _hideOverlay() { if (this.overlay?.root) this.overlay.root.hidden = true; }
  _showOverlay(mode, ev = {}) {
    const o = this.overlay;
    if (!o?.root) return;
    o.root.hidden = false;
    if (mode === 'ready') {
      if (o.kicker) o.kicker.textContent = 'ERUPTION COMMAND · 火山应急指挥推演';
      if (o.title) o.title.textContent = '火脉急报';
      if (o.desc) o.desc.textContent = '从微震预警到熔岩漫流，在等高线地形图上调度疏散、导流屏障与测震网。抢在熔岩抵达前撤出全部聚落，保住观测站。';
      if (o.start) o.start.textContent = '开始推演';
    } else if (mode === 'over') {
      const score = Math.floor(ev.score ?? this.state.score);
      const best = Math.floor(ev.best ?? this.best);
      if (o.kicker) o.kicker.textContent = '推演评级 ' + (ev.grade || this.state.grade) + (score >= best && score > 0 ? ' · ★ 新纪录' : '');
      if (o.title) o.title.textContent = '安全撤离 ' + (ev.saved ?? this.state.saved) + ' 人';
      if (o.desc) o.desc.textContent = '本次得分 ' + score + ' · 遇难 ' + (ev.casualties ?? this.state.casualties) + ' 人 · 科研数据 ' + Math.floor(this.state.science) + ' · 历史最高 ' + best + '。';
      if (o.start) o.start.textContent = '再来一次';
    }
  }
}
