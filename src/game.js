/**
 * 熔岩逃生（LAVA RUN）—— 火山观测站街机小游戏
 * 核心状态机为纯函数，便于单元测试；LavaRunGame 负责 canvas 渲染与输入。
 */

export const GAME_CONFIG = Object.freeze({
  width: 760,
  height: 460,
  player: { w: 54, h: 30, y: 412, speed: 460 },
  maxLives: 3,
  hazard: { rMin: 11, rMax: 20, speedMin: 150, speedMax: 300, spawnStart: 0.9, spawnMin: 0.32 },
  sample: { r: 12, speed: 165, spawnStart: 2.2, spawnMin: 1.3 },
  rampSeconds: 45,        // 难度随时间线性上升的参考时长
  comboWindow: 2.8,       // 连击有效窗口（秒）
  invulnSeconds: 1.2,     // 受击后无敌时间
  startLives: 3
});

const clamp = (v, min, max) => Math.max(min, Math.min(max, v));

/** 创建初始游戏状态；random 可注入以便复现与测试 */
export function createGameState(random = Math.random) {
  return {
    status: 'ready',       // ready | playing | over
    random,
    playerX: GAME_CONFIG.width / 2,
    lives: GAME_CONFIG.startLives,
    score: 0,
    combo: 0,
    comboTimer: 0,
    elapsed: 0,
    difficulty: 1,
    hazards: [],
    samples: [],
    spawnTimer: GAME_CONFIG.hazard.spawnStart,
    sampleTimer: GAME_CONFIG.sample.spawnStart,
    invulnTimer: 0,
    collected: 0,
    hits: 0
  };
}

/** 圆与矩形是否相交（玩家为矩形，火山弹/样本为圆） */
export function circleRectHit(cx, cy, r, rx, ry, rw, rh) {
  const nx = clamp(cx, rx, rx + rw);
  const ny = clamp(cy, ry, ry + rh);
  const dx = cx - nx;
  const dy = cy - ny;
  return dx * dx + dy * dy <= r * r;
}

/** 难度系数：1 起，随时间上升，封顶 3.2 */
export function difficultyAt(elapsed) {
  return Math.min(3.2, 1 + elapsed / GAME_CONFIG.rampSeconds);
}

/**
 * 推进一帧，返回本帧事件数组。
 * input: { left, right, targetX }  targetX 为指针/触摸目标，优先于按键。
 * 纯操作 state，不触碰 DOM，便于测试。
 */
export function stepGame(state, dt, input = {}, config = GAME_CONFIG) {
  const events = [];
  if (state.status !== 'playing') return events;
  dt = clamp(Number(dt) || 0, 0, 0.05);

  state.elapsed += dt;
  state.difficulty = difficultyAt(state.elapsed);

  // 玩家水平移动
  const halfW = config.player.w / 2;
  const minX = halfW;
  const maxX = config.width - halfW;
  if (Number.isFinite(input.targetX)) {
    const delta = clamp(input.targetX - state.playerX, -config.player.speed * dt, config.player.speed * dt);
    state.playerX = clamp(state.playerX + delta, minX, maxX);
  } else {
    const dir = (input.right ? 1 : 0) - (input.left ? 1 : 0);
    state.playerX = clamp(state.playerX + dir * config.player.speed * dt, minX, maxX);
  }

  // 连击窗口与无敌时间
  if (state.comboTimer > 0) {
    state.comboTimer -= dt;
    if (state.comboTimer <= 0) state.combo = 0;
  }
  if (state.invulnTimer > 0) state.invulnTimer = Math.max(0, state.invulnTimer - dt);

  const d = state.difficulty;
  const rnd = state.random;

  // 生成火山弹
  state.spawnTimer -= dt;
  if (state.spawnTimer <= 0) {
    const h = config.hazard;
    const interval = Math.max(h.spawnMin, h.spawnStart / d);
    state.spawnTimer = interval * (0.75 + rnd() * 0.5);
    state.hazards.push({
      x: 24 + rnd() * (config.width - 48),
      y: -24,
      r: h.rMin + rnd() * (h.rMax - h.rMin),
      vy: h.speedMin + rnd() * (h.speedMax - h.speedMin) * (0.6 + d * 0.4),
      drift: (rnd() - 0.5) * 26,
      rot: rnd() * Math.PI * 2
    });
  }

  // 生成科考样本
  state.sampleTimer -= dt;
  if (state.sampleTimer <= 0) {
    const s = config.sample;
    state.sampleTimer = Math.max(s.spawnMin, s.spawnStart / Math.sqrt(d)) * (0.8 + rnd() * 0.4);
    state.samples.push({
      x: 30 + rnd() * (config.width - 60),
      y: -18,
      r: s.r,
      vy: s.speed * (0.85 + rnd() * 0.3),
      rot: rnd() * Math.PI * 2
    });
  }

  const px = state.playerX - halfW;
  const py = config.player.y;

  // 更新火山弹
  for (let i = state.hazards.length - 1; i >= 0; i -= 1) {
    const hz = state.hazards[i];
    hz.y += hz.vy * dt;
    hz.x += hz.drift * dt;
    hz.rot += dt * 2.2;
    if (hz.y - hz.r > config.height) { state.hazards.splice(i, 1); continue; }
    if (circleRectHit(hz.x, hz.y, hz.r, px, py, config.player.w, config.player.h)) {
      state.hazards.splice(i, 1);
      if (state.invulnTimer > 0) continue;
      state.lives -= 1;
      state.hits += 1;
      state.combo = 0;
      state.comboTimer = 0;
      state.invulnTimer = config.invulnSeconds;
      events.push({ type: 'hit', lives: state.lives, x: hz.x, y: hz.y });
      if (state.lives <= 0) {
        state.status = 'over';
        events.push({ type: 'over', score: state.score, collected: state.collected });
      }
    }
  }

  // 更新样本
  for (let i = state.samples.length - 1; i >= 0; i -= 1) {
    const sp = state.samples[i];
    sp.y += sp.vy * dt;
    sp.rot += dt * 3;
    if (sp.y - sp.r > config.height) { state.samples.splice(i, 1); continue; }
    if (circleRectHit(sp.x, sp.y, sp.r, px, py, config.player.w, config.player.h)) {
      state.samples.splice(i, 1);
      state.combo += 1;
      state.comboTimer = config.comboWindow;
      const gain = 100 * Math.min(state.combo, 8);
      state.score += gain;
      state.collected += 1;
      events.push({ type: 'collect', gain, combo: state.combo, x: sp.x, y: sp.y });
    }
  }

  // 存活分（浮点累积，显示时取整，避免小 dt 下 round 恒为 0）
  state.score += dt * 8 * d;
  return events;
}

/** 最高分存储键 */
export const BEST_KEY = 'volcano-lavarun-best-v1';

export function loadBest(storage) {
  try {
    const s = storage || (typeof localStorage !== 'undefined' ? localStorage : null);
    if (!s) return 0;
    const v = Number(s.getItem(BEST_KEY));
    return Number.isFinite(v) && v > 0 ? Math.floor(v) : 0;
  } catch { return 0; }
}

export function saveBest(score, storage) {
  try {
    const s = storage || (typeof localStorage !== 'undefined' ? localStorage : null);
    if (!s) return;
    s.setItem(BEST_KEY, String(Math.max(0, Math.floor(score))));
  } catch { /* 隐私模式下忽略 */ }
}
/* ============================================================
 * 渲染控制器：canvas 绘制 / 输入 / 粒子 / 生命周期
 * ============================================================ */

export class LavaRunGame {
  constructor({ canvas, hud = {}, overlay = {}, onEvent = () => {}, getAudio = () => null, reducedMotion = false, storage = null } = {}) {
    this.canvas = canvas;
    this.ctx = canvas?.getContext("2d") || null;
    this.hud = hud;
    this.overlay = overlay;
    this.onEvent = onEvent;
    this.getAudio = getAudio;
    this.reducedMotion = Boolean(reducedMotion);
    this.storage = storage;
    this.state = createGameState();
    this.input = { left: false, right: false, targetX: null };
    this.raf = 0;
    this.last = 0;
    this.animTime = 0;
    this.active = false;
    this.particles = [];
    this.embers = [];
    this.best = loadBest(storage);
    this._hudCache = {};
    this._loop = this._loop.bind(this);
    this._onKeyDown = this._onKeyDown.bind(this);
    this._onKeyUp = this._onKeyUp.bind(this);
    this._onPointer = this._onPointer.bind(this);
    this._initCanvas();
    this._initEmbers();
  }

  _initCanvas() {
    if (!this.canvas) return;
    const dpr = Math.min(typeof devicePixelRatio !== "undefined" ? devicePixelRatio : 1, 2);
    this.canvas.width = Math.round(GAME_CONFIG.width * dpr);
    this.canvas.height = Math.round(GAME_CONFIG.height * dpr);
    this.dpr = dpr;
  }

  _initEmbers() {
    const count = this.reducedMotion ? 14 : 34;
    this.embers = Array.from({ length: count }, () => ({
      x: Math.random() * GAME_CONFIG.width,
      y: Math.random() * GAME_CONFIG.height,
      r: 0.8 + Math.random() * 1.8,
      vy: 8 + Math.random() * 24,
      drift: (Math.random() - 0.5) * 10,
      a: 0.25 + Math.random() * 0.5
    }));
  }

  activate() {
    if (this.active) return;
    this.active = true;
    this.last = 0;
    window.addEventListener("keydown", this._onKeyDown);
    window.addEventListener("keyup", this._onKeyUp);
    this.canvas?.addEventListener("pointermove", this._onPointer);
    this.canvas?.addEventListener("pointerdown", this._onPointer);
    this.raf = requestAnimationFrame(this._loop);
  }

  deactivate() {
    this.active = false;
    if (this.raf) cancelAnimationFrame(this.raf);
    this.raf = 0;
    window.removeEventListener("keydown", this._onKeyDown);
    window.removeEventListener("keyup", this._onKeyUp);
    this.canvas?.removeEventListener("pointermove", this._onPointer);
    this.canvas?.removeEventListener("pointerdown", this._onPointer);
    this.input.left = false;
    this.input.right = false;
    this.input.targetX = null;
    this.particles.length = 0;
    if (this.state.status === "playing") {
      this.state.status = "over";
      this._commitBest();
    }
  }

  destroy() {
    this.deactivate();
    this.state = createGameState();
  }

  start() {
    this.state = createGameState();
    this.state.status = "playing";
    this.particles.length = 0;
    this.last = 0;
    this.input.left = false;
    this.input.right = false;
    this.input.targetX = null;
    this._updateHud(true);
    this.onEvent({ type: "playing" });
    this._sfx("start");
    if (!this.active) this.activate();
  }

  _sfx(kind) {
    const audio = this.getAudio?.();
    if (!audio) return;
    try {
      if (kind === "collect") audio.playSelect?.(false);
      else if (kind === "hit") audio.playEruption?.(3);
      else if (kind === "start") audio.playFly?.();
      else if (kind === "over") audio.playSelect?.(true);
    } catch { /* 音频不可用时静默 */ }
  }

  _onKeyDown(e) {
    if (!this.active) return;
    const k = e.key.toLowerCase();
    if (k === "arrowleft" || k === "a") { this.input.left = true; this.input.targetX = null; e.preventDefault(); }
    else if (k === "arrowright" || k === "d") { this.input.right = true; this.input.targetX = null; e.preventDefault(); }
    else if ((k === " " || k === "enter") && this.state.status !== "playing") {
      e.preventDefault();
      this.start();
    }
  }

  _onKeyUp(e) {
    const k = e.key.toLowerCase();
    if (k === "arrowleft" || k === "a") this.input.left = false;
    else if (k === "arrowright" || k === "d") this.input.right = false;
  }

  _onPointer(e) {
    if (!this.active || !this.canvas) return;
    const rect = this.canvas.getBoundingClientRect();
    if (!rect.width) return;
    const x = (e.clientX - rect.left) / rect.width * GAME_CONFIG.width;
    this.input.targetX = clamp(x, 0, GAME_CONFIG.width);
    if (this.state.status !== "playing") this.start();
  }

  _commitBest() {
    if (this.state.score > this.best) {
      this.best = Math.floor(this.state.score);
      saveBest(this.best, this.storage);
    }
  }

  _burst(x, y, color, count) {
    const n = this.reducedMotion ? Math.ceil(count / 2) : count;
    for (let i = 0; i < n; i += 1) {
      const a = Math.random() * Math.PI * 2;
      const sp = 40 + Math.random() * 160;
      this.particles.push({ x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, life: 0.5 + Math.random() * 0.5, maxLife: 1, r: 1.5 + Math.random() * 3, color });
    }
    if (this.particles.length > 320) this.particles.splice(0, this.particles.length - 320);
  }

  _handleEvents(events) {
    for (const ev of events) {
      if (ev.type === "collect") {
        this._burst(ev.x, ev.y, "#7fe6ff", this.reducedMotion ? 8 : 16);
        this._sfx("collect");
        this.onEvent(ev);
      } else if (ev.type === "hit") {
        this._burst(ev.x, ev.y, "#ff6a3d", this.reducedMotion ? 12 : 24);
        this._sfx("hit");
        this.onEvent(ev);
      } else if (ev.type === "over") {
        this._commitBest();
        this._sfx("over");
        this.onEvent({ ...ev, type: "over", best: this.best });
      }
    }
  }

  _loop(ts) {
    if (!this.active) return;
    this.raf = requestAnimationFrame(this._loop);
    const dt = this.last ? Math.min((ts - this.last) / 1000, 0.05) : 0;
    this.last = ts;
    this.animTime += dt;
    if (this.state.status === "playing") {
      const events = stepGame(this.state, dt, this.input);
      if (events.length) this._handleEvents(events);
    }
    this._updateParticles(dt);
    this._updateEmbers(dt);
    this._render();
    this._updateHud();
  }

  _updateParticles(dt) {
    for (let i = this.particles.length - 1; i >= 0; i -= 1) {
      const p = this.particles[i];
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vy += 120 * dt;
      p.life -= dt;
      if (p.life <= 0) this.particles.splice(i, 1);
    }
  }

  _updateEmbers(dt) {
    for (const em of this.embers) {
      em.y -= em.vy * dt;
      em.x += em.drift * dt;
      if (em.y < -4) { em.y = GAME_CONFIG.height + 4; em.x = Math.random() * GAME_CONFIG.width; }
    }
  }

  _render() {
    const ctx = this.ctx;
    if (!ctx) return;
    const { width: W, height: H } = GAME_CONFIG;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    const bg = ctx.createLinearGradient(0, 0, 0, H);
    bg.addColorStop(0, "#1a0d12");
    bg.addColorStop(0.35, "#0d0b16");
    bg.addColorStop(1, "#050912");
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, W, H);
    this._drawVolcano(ctx, W);
    this._drawEmbers(ctx);
    this._drawGround(ctx, W, H);
    this._drawSamples(ctx);
    this._drawHazards(ctx);
    this._drawPlayer(ctx);
    this._drawParticles(ctx);
    this._drawCombo(ctx, W);
  }

  _drawVolcano(ctx, W) {
    const cx = W / 2;
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(cx - 250, 0);
    ctx.lineTo(cx - 46, 74);
    ctx.lineTo(cx - 22, 118);
    ctx.lineTo(cx + 22, 118);
    ctx.lineTo(cx + 46, 74);
    ctx.lineTo(cx + 250, 0);
    ctx.closePath();
    const rock = ctx.createLinearGradient(0, 0, 0, 130);
    rock.addColorStop(0, "#24161b");
    rock.addColorStop(1, "#0e0c14");
    ctx.fillStyle = rock;
    ctx.fill();
    const glow = ctx.createRadialGradient(cx, 116, 2, cx, 116, 60);
    glow.addColorStop(0, "rgba(255,120,50,0.9)");
    glow.addColorStop(0.4, "rgba(255,70,30,0.35)");
    glow.addColorStop(1, "rgba(255,60,20,0)");
    ctx.fillStyle = glow;
    ctx.fillRect(cx - 70, 60, 140, 110);
    ctx.beginPath();
    ctx.ellipse(cx, 116, 24, 7, 0, 0, Math.PI * 2);
    ctx.fillStyle = "#ff8a3d";
    ctx.fill();
    ctx.restore();
  }

  _drawEmbers(ctx) {
    for (const em of this.embers) {
      ctx.beginPath();
      ctx.arc(em.x, em.y, em.r, 0, Math.PI * 2);
      ctx.fillStyle = "rgba(255,140,70," + em.a + ")";
      ctx.fill();
    }
  }

  _drawGround(ctx, W, H) {
    const y = H - 12;
    const g = ctx.createLinearGradient(0, y - 8, 0, H);
    g.addColorStop(0, "rgba(255,90,40,0)");
    g.addColorStop(0.6, "rgba(255,90,40,0.22)");
    g.addColorStop(1, "rgba(255,140,60,0.05)");
    ctx.fillStyle = g;
    ctx.fillRect(0, y - 8, W, 20);
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(W, y);
    ctx.strokeStyle = "rgba(255,120,60,0.35)";
    ctx.lineWidth = 1;
    ctx.stroke();
  }

  _drawSamples(ctx) {
    for (const sp of this.state.samples) {
      ctx.save();
      ctx.translate(sp.x, sp.y);
      ctx.rotate(sp.rot);
      const glow = ctx.createRadialGradient(0, 0, 1, 0, 0, sp.r * 2.6);
      glow.addColorStop(0, "rgba(127,230,255,0.55)");
      glow.addColorStop(1, "rgba(127,230,255,0)");
      ctx.fillStyle = glow;
      ctx.fillRect(-sp.r * 2.6, -sp.r * 2.6, sp.r * 5.2, sp.r * 5.2);
      ctx.beginPath();
      ctx.moveTo(0, -sp.r);
      ctx.lineTo(sp.r, 0);
      ctx.lineTo(0, sp.r);
      ctx.lineTo(-sp.r, 0);
      ctx.closePath();
      ctx.fillStyle = "#bff4ff";
      ctx.fill();
      ctx.strokeStyle = "#3fbfe8";
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.restore();
    }
  }

  _drawHazards(ctx) {
    for (const hz of this.state.hazards) {
      const tail = ctx.createLinearGradient(hz.x, hz.y - hz.r * 3, hz.x, hz.y);
      tail.addColorStop(0, "rgba(255,90,40,0)");
      tail.addColorStop(1, "rgba(255,120,50,0.5)");
      ctx.fillStyle = tail;
      ctx.beginPath();
      ctx.moveTo(hz.x - hz.r * 0.5, hz.y - hz.r * 3);
      ctx.lineTo(hz.x + hz.r * 0.5, hz.y - hz.r * 3);
      ctx.lineTo(hz.x + hz.r * 0.8, hz.y);
      ctx.lineTo(hz.x - hz.r * 0.8, hz.y);
      ctx.closePath();
      ctx.fill();
      const g = ctx.createRadialGradient(hz.x - hz.r * 0.3, hz.y - hz.r * 0.3, 1, hz.x, hz.y, hz.r);
      g.addColorStop(0, "#ffe6a0");
      g.addColorStop(0.45, "#ff8a3d");
      g.addColorStop(1, "#c8321a");
      ctx.beginPath();
      ctx.arc(hz.x, hz.y, hz.r, 0, Math.PI * 2);
      ctx.fillStyle = g;
      ctx.fill();
      ctx.strokeStyle = "rgba(255,180,90,0.7)";
      ctx.lineWidth = 1;
      ctx.stroke();
    }
  }

  _drawPlayer(ctx) {
    const { player } = GAME_CONFIG;
    const x = this.state.playerX - player.w / 2;
    const y = player.y;
    const blink = this.state.invulnTimer > 0 && Math.floor(this.animTime * 12) % 2 === 0;
    ctx.save();
    if (blink) ctx.globalAlpha = 0.4;
    const glow = ctx.createRadialGradient(this.state.playerX, y + 12, 2, this.state.playerX, y + 12, 46);
    glow.addColorStop(0, "rgba(120,200,255,0.18)");
    glow.addColorStop(1, "rgba(120,200,255,0)");
    ctx.fillStyle = glow;
    ctx.fillRect(this.state.playerX - 46, y - 34, 92, 92);
    ctx.beginPath();
    ctx.roundRect(x, y, player.w, player.h, 6);
    ctx.fillStyle = "#13324a";
    ctx.fill();
    ctx.strokeStyle = "#7fd4ff";
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.beginPath();
    ctx.roundRect(x + player.w * 0.28, y + 5, player.w * 0.44, player.h * 0.45, 3);
    ctx.fillStyle = "rgba(160,230,255,0.85)";
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(this.state.playerX, y);
    ctx.lineTo(this.state.playerX, y - 12);
    ctx.strokeStyle = "#7fd4ff";
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(this.state.playerX, y - 13, 2.5, 0, Math.PI * 2);
    ctx.fillStyle = "#ff8a3d";
    ctx.fill();
    ctx.fillStyle = "#0a1c2b";
    ctx.fillRect(x + 3, y + player.h - 3, player.w - 6, 5);
    ctx.restore();
  }

  _drawParticles(ctx) {
    for (const p of this.particles) {
      const a = Math.max(0, p.life / p.maxLife);
      ctx.globalAlpha = a;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
      ctx.fillStyle = p.color;
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  _drawCombo(ctx, W) {
    if (this.state.combo < 3) return;
    ctx.save();
    ctx.textAlign = "center";
    ctx.font = "600 20px sans-serif";
    ctx.fillStyle = "rgba(255,200,120," + Math.min(1, this.state.comboTimer / 0.6) + ")";
    ctx.fillText("连击 ×" + this.state.combo, W / 2, 150);
    ctx.restore();
  }

  _updateHud(force = false) {
    const s = this.state;
    const values = {
      lives: "♥".repeat(Math.max(0, s.lives)) + "·".repeat(Math.max(0, GAME_CONFIG.maxLives - s.lives)),
      score: String(Math.floor(s.score)),
      combo: s.combo > 0 ? "×" + s.combo : "—",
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

  _hideOverlay() {
    if (this.overlay?.root) this.overlay.root.hidden = true;
  }

  _showOverlay(mode, ev = {}) {
    const o = this.overlay;
    if (!o?.root) return;
    o.root.hidden = false;
    if (mode === 'ready') {
      if (o.kicker) o.kicker.textContent = "观测任务 01";
      if (o.title) o.title.textContent = "熔岩逃生";
      if (o.desc) o.desc.textContent = "在火山喷发区驾驶观测车，接住科考样本、避开坠落的火山弹。坚持越久，威胁等级越高。";
      if (o.start) o.start.textContent = "开始逃生";
    } else if (mode === 'over') {
      const score = Math.floor(ev.score ?? this.state.score);
      const best = Math.floor(ev.best ?? this.best);
      const isRecord = score > 0 && score >= best;
      if (o.kicker) o.kicker.textContent = isRecord ? "★ 新纪录 · 观测任务完成" : "观测任务完成";
      if (o.title) o.title.textContent = "本次得分 " + score;
      if (o.desc) o.desc.textContent = "收集样本 " + (ev.collected ?? this.state.collected) + " 份 · 历史最高 " + best + "。威胁等级越高，样本连击得分越高。";
      if (o.start) o.start.textContent = "再来一局";
    }
  }
}

