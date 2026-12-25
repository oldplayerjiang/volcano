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
  startLives: 3,
  dash: { speed: 880, duration: 0.22, cooldown: 2.6 },
  waveSeconds: 16,
  surveyY: 412,
  floodStart: 468,
  floodMaxRise: 44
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
    shockwaves: [],
    spawnTimer: GAME_CONFIG.hazard.spawnStart,
    sampleTimer: GAME_CONFIG.sample.spawnStart,
    invulnTimer: 0,
    dashTimer: 0,
    dashCooldown: 0,
    shield: 0,
    wave: 1,
    collected: 0,
    hits: 0,
    dodges: 0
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

  // 波次与冲刺
  const wave = 1 + Math.floor(state.elapsed / config.waveSeconds);
  if (wave > state.wave) { state.wave = wave; events.push({ type: 'wave', wave }); }
  if (state.dashCooldown > 0) state.dashCooldown = Math.max(0, state.dashCooldown - dt);
  if (state.dashTimer > 0) state.dashTimer = Math.max(0, state.dashTimer - dt);
  if (input.dash && state.dashCooldown <= 0 && state.dashTimer <= 0) {
    state.dashTimer = config.dash.duration;
    state.dashCooldown = config.dash.cooldown;
    events.push({ type: 'dash', x: state.playerX });
  }

  // 玩家水平移动
  const halfW = config.player.w / 2;
  const minX = halfW;
  const maxX = config.width - halfW;
  const speed = config.player.speed + (state.dashTimer > 0 ? config.dash.speed : 0);
  if (Number.isFinite(input.targetX)) {
    const delta = clamp(input.targetX - state.playerX, -speed * dt, speed * dt);
    state.playerX = clamp(state.playerX + delta, minX, maxX);
  } else {
    const dir = (input.right ? 1 : 0) - (input.left ? 1 : 0);
    state.playerX = clamp(state.playerX + dir * speed * dt, minX, maxX);
  }

  // 连击窗口与无敌时间
  if (state.comboTimer > 0) {
    state.comboTimer -= dt;
    if (state.comboTimer <= 0) state.combo = 0;
  }
  if (state.invulnTimer > 0) state.invulnTimer = Math.max(0, state.invulnTimer - dt);

  const d = state.difficulty;
  const rnd = state.random;

  // 生成弹道火山弹（从火口抛射，落点提前预警）
  state.spawnTimer -= dt;
  if (state.spawnTimer <= 0) {
    const h = config.hazard;
    const interval = Math.max(h.spawnMin, h.spawnStart / d);
    state.spawnTimer = interval * (0.75 + rnd() * 0.5);
    const x0 = config.width / 2, y0 = 112;
    const tx = 34 + rnd() * (config.width - 68);
    const flight = 1.15 + rnd() * 0.45;
    const gravity = 560;
    const groundY = config.surveyY - 4;
    state.hazards.push({
      x: x0, y: y0,
      r: h.rMin + rnd() * (h.rMax - h.rMin),
      vx: (tx - x0) / flight,
      vy: (groundY - y0 - 0.5 * gravity * flight * flight) / flight,
      gravity, groundY, landingX: tx, flight,
      kind: rnd() < 0.35 ? 'clast' : 'bomb',
      drift: 0, rot: rnd() * Math.PI * 2
    });
  }

  // 生成科考补给：样本 / 电池（重置冲刺）/ 热盾
  state.sampleTimer -= dt;
  if (state.sampleTimer <= 0) {
    const s = config.sample;
    state.sampleTimer = Math.max(s.spawnMin, s.spawnStart / Math.sqrt(d)) * (0.8 + rnd() * 0.4);
    const roll = rnd();
    const kind = roll < 0.68 ? 'sample' : roll < 0.84 ? 'battery' : 'shield';
    state.samples.push({
      x: 30 + rnd() * (config.width - 60),
      y: -18,
      r: s.r,
      vy: s.speed * (0.85 + rnd() * 0.3),
      rot: rnd() * Math.PI * 2,
      kind
    });
  }

  const px = state.playerX - halfW;
  const py = config.player.y;

  // 更新弹道火山弹与落点冲击波
  for (let i = state.hazards.length - 1; i >= 0; i -= 1) {
    const hz = state.hazards[i];
    if (hz.gravity) {
      hz.vy += hz.gravity * dt;
      hz.x += hz.vx * dt;
      hz.y += hz.vy * dt;
    } else {
      hz.y += hz.vy * dt;
      hz.x += hz.drift * dt;
    }
    hz.rot += dt * 2.2;
    const landed = hz.gravity && hz.y >= hz.groundY;
    if (landed) {
      state.shockwaves.push({ x: hz.x, y: hz.groundY, r: 8, maxR: 46, life: 0.42, maxLife: 0.42, hit: false });
      state.hazards.splice(i, 1);
      events.push({ type: 'impact', x: hz.x, y: hz.groundY });
      continue;
    }
    if (hz.y - hz.r > config.height) { state.hazards.splice(i, 1); continue; }
    if (circleRectHit(hz.x, hz.y, hz.r, px, py, config.player.w, config.player.h)) {
      state.hazards.splice(i, 1);
      damagePlayer(state, events, config, hz.x, hz.y);
      if (state.status === 'over') break;
    }
  }
  for (let i = state.shockwaves.length - 1; i >= 0; i -= 1) {
    const sw = state.shockwaves[i];
    sw.life -= dt;
    sw.r = 8 + (1 - sw.life / sw.maxLife) * sw.maxR;
    if (!sw.hit && Math.abs(sw.x - state.playerX) < sw.r * 0.85 && py + config.player.h >= sw.y - 12) {
      sw.hit = true;
      damagePlayer(state, events, config, sw.x, sw.y);
      if (state.status === 'over') break;
    }
    if (sw.life <= 0) state.shockwaves.splice(i, 1);
  }

  // 更新样本（高波次具备轻微磁吸）
  for (let i = state.samples.length - 1; i >= 0; i -= 1) {
    const sp = state.samples[i];
    sp.y += sp.vy * dt;
    sp.rot += dt * 3;
    if (state.wave >= 3 && sp.y > config.surveyY - 120) {
      sp.x += clamp(state.playerX - sp.x, -70 * dt, 70 * dt);
    }
    if (sp.y - sp.r > config.height) { state.samples.splice(i, 1); continue; }
    if (circleRectHit(sp.x, sp.y, sp.r, px, py, config.player.w, config.player.h)) {
      state.samples.splice(i, 1);
      state.combo += 1;
      state.comboTimer = config.comboWindow;
      let gain = 100 * Math.min(state.combo, 8);
      if (sp.kind === 'battery') { state.dashCooldown = 0; gain += 60; }
      else if (sp.kind === 'shield') { state.shield = Math.min(2, state.shield + 1); gain += 50; }
      state.score += gain;
      state.collected += 1;
      events.push({ type: 'collect', gain, combo: state.combo, kind: sp.kind || 'sample', x: sp.x, y: sp.y });
    }
  }

  // 存活分（浮点累积，显示时取整，避免小 dt 下 round 恒为 0）
  state.score += dt * 8 * d;
  return events;
}

function damagePlayer(state, events, config, x, y) {
  if (state.dashTimer > 0) { state.dodges += 1; events.push({ type: 'dodge', x, y }); return false; }
  if (state.invulnTimer > 0) return false;
  if (state.shield > 0) {
    state.shield -= 1;
    state.invulnTimer = config.invulnSeconds * 0.7;
    events.push({ type: 'shield', x, y });
    return false;
  }
  state.lives -= 1;
  state.hits += 1;
  state.combo = 0;
  state.comboTimer = 0;
  state.invulnTimer = config.invulnSeconds;
  events.push({ type: 'hit', lives: state.lives, x, y });
  if (state.lives <= 0) {
    state.status = 'over';
    events.push({ type: 'over', score: state.score, collected: state.collected });
  }
  return true;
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
    this.input = { left: false, right: false, targetX: null, dash: false };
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
    this.input.dash = false;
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
    this.shake = 0;
    this.input.left = false;
    this.input.right = false;
    this.input.targetX = null;
    this.input.dash = false;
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
    else if (k === "shift" || (k === " " && this.state.status === "playing")) {
      e.preventDefault();
      this.input.dash = true;
    } else if ((k === " " || k === "enter") && this.state.status !== "playing") {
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
        const col = ev.kind === "battery" ? "#8ef0c0" : ev.kind === "shield" ? "#a6b7ff" : "#7fe6ff";
        this._burst(ev.x, ev.y, col, this.reducedMotion ? 8 : 16);
        this._sfx("collect");
        this.onEvent(ev);
      } else if (ev.type === "hit") {
        this._burst(ev.x, ev.y, "#ff6a3d", this.reducedMotion ? 12 : 26);
        this.shake = 10;
        this._sfx("hit");
        this.onEvent(ev);
      } else if (ev.type === "impact") {
        this._burst(ev.x, ev.y, "#ff8a3d", this.reducedMotion ? 6 : 14);
        this.shake = Math.max(this.shake || 0, 3);
      } else if (ev.type === "shield") {
        this._burst(ev.x, ev.y, "#a6b7ff", 18);
        this.shake = 5;
        this._sfx("collect");
      } else if (ev.type === "dash") {
        this._burst(ev.x, GAME_CONFIG.player.y + 16, "#7fe6ff", 10);
      } else if (ev.type === "wave") {
        this._sfx("start");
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
      const input = { ...this.input };
      this.input.dash = false;
      const events = stepGame(this.state, dt, input);
      if (events.length) this._handleEvents(events);
    }
    this._updateParticles(dt);
    this._updateEmbers(dt);
    this.shake = Math.max(0, (this.shake || 0) * 0.86);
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
    ctx.save();
    if (this.shake > 0.3) ctx.translate((Math.random() - 0.5) * this.shake, (Math.random() - 0.5) * this.shake);
    const sky = ctx.createLinearGradient(0, 0, 0, H);
    sky.addColorStop(0, "#1d1220");
    sky.addColorStop(0.28, "#1b1018");
    sky.addColorStop(0.62, "#120c15");
    sky.addColorStop(1, "#060910");
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, W, H);
    // 远山与火山灰霾
    const glow = ctx.createRadialGradient(W / 2, 118, 10, W / 2, 140, 320);
    glow.addColorStop(0, "rgba(255,110,48,0.30)");
    glow.addColorStop(0.45, "rgba(210,70,40,0.10)");
    glow.addColorStop(1, "rgba(210,70,40,0)");
    ctx.fillStyle = glow; ctx.fillRect(0, 0, W, H);
    this._drawRidges(ctx, W, H);
    this._drawVolcano(ctx, W);
    this._drawEmbers(ctx);
    this._drawGround(ctx, W, H);
    this._drawTrajectories(ctx);
    this._drawShockwaves(ctx);
    this._drawSamples(ctx);
    this._drawHazards(ctx);
    this._drawPlayer(ctx);
    this._drawParticles(ctx);
    this._drawRadar(ctx, W);
    this._drawCombo(ctx, W);
    ctx.restore();
  }

  _drawRidges(ctx, W, H) {
    const shift = (this.state.playerX - W / 2) * 0.035;
    const layers = [
      { y: 232, amp: 30, freq: 0.011, color: "rgba(28,20,32,0.86)", k: 0.4 },
      { y: 282, amp: 22, freq: 0.018, color: "rgba(22,16,25,0.92)", k: 0.75 },
      { y: 332, amp: 16, freq: 0.025, color: "rgba(15,12,19,0.96)", k: 1.2 }
    ];
    for (const L of layers) {
      ctx.beginPath();
      ctx.moveTo(-20, H);
      for (let x = -20; x <= W + 20; x += 12) {
        const t = x + shift * L.k;
        const y = L.y + Math.sin(t * L.freq) * L.amp + Math.sin(t * L.freq * 2.7 + 1.4) * L.amp * 0.34;
        ctx.lineTo(x, y);
      }
      ctx.lineTo(W + 20, H); ctx.closePath();
      ctx.fillStyle = L.color; ctx.fill();
    }
  }

  _drawTrajectories(ctx) {
    for (const hz of this.state.hazards) {
      if (!hz.gravity || !Number.isFinite(hz.landingX)) continue;
      const tRemain = clamp((hz.groundY - hz.y) / Math.max(80, Math.abs(hz.vy)), 0, 3);
      const pulse = 0.35 + 0.25 * Math.sin(this.animTime * 12);
      ctx.save();
      ctx.setLineDash([4, 6]);
      ctx.strokeStyle = "rgba(255,120,60," + (0.22 + pulse * 0.4) + ")";
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(hz.x, hz.y);
      ctx.quadraticCurveTo((hz.x + hz.landingX) / 2, Math.min(hz.y, hz.groundY) - 46, hz.landingX, hz.groundY);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.beginPath();
      ctx.ellipse(hz.landingX, hz.groundY, Math.max(8, 26 - tRemain * 6), 6, 0, 0, Math.PI * 2);
      ctx.strokeStyle = "rgba(255,108,52," + (0.35 + pulse * 0.5) + ")";
      ctx.lineWidth = 1.6; ctx.stroke();
      ctx.restore();
    }
  }

  _drawShockwaves(ctx) {
    for (const sw of this.state.shockwaves || []) {
      const a = Math.max(0, sw.life / sw.maxLife);
      ctx.save();
      ctx.beginPath();
      ctx.ellipse(sw.x, sw.y, sw.r, sw.r * 0.24, 0, 0, Math.PI * 2);
      ctx.strokeStyle = "rgba(255,146,72," + (a * 0.85) + ")";
      ctx.lineWidth = 2.4 * a + 0.5;
      ctx.stroke();
      ctx.restore();
    }
  }

  _drawRadar(ctx, W) {
    ctx.save();
    const x = 16, y = 14, w = 190, h = 28;
    ctx.fillStyle = "rgba(7,12,22,0.68)";
    ctx.fillRect(x, y, w, h);
    ctx.strokeStyle = "rgba(127,212,255,0.35)"; ctx.lineWidth = 1;
    ctx.strokeRect(x, y, w, h);
    ctx.fillStyle = "rgba(160,210,240,0.65)"; ctx.font = "9px monospace"; ctx.textAlign = "left";
    ctx.fillText("THREAT RADAR / 弹道雷达", x + 6, y + 10);
    for (const hz of this.state.hazards) {
      if (!hz.gravity) continue;
      const px = x + 6 + (hz.landingX / W) * (w - 12);
      const near = 1 - clamp((hz.groundY - hz.y) / 320, 0, 1);
      ctx.fillStyle = near > 0.65 ? "#ff5a4a" : "#ff9b4a";
      ctx.fillRect(px - 2, y + 14, 4, 10);
    }
    const px = x + 6 + (this.state.playerX / W) * (w - 12);
    ctx.fillStyle = "#7fe6ff";
    ctx.beginPath(); ctx.moveTo(px, y + 24); ctx.lineTo(px - 3, y + 27); ctx.lineTo(px + 3, y + 27); ctx.closePath(); ctx.fill();
    ctx.restore();
  }

  _drawVolcano(ctx, W) {
    const cx = W / 2;
    ctx.save();
    // 上升的火山灰烟柱
    for (let i = 0; i < 7; i += 1) {
      const life = ((this.animTime * 0.16 + i / 7) % 1);
      const py = 104 - life * 108;
      const px = cx + Math.sin(life * 4 + this.animTime * 0.4) * 18 * life + life * 24;
      const r = 12 + life * 34;
      const g = ctx.createRadialGradient(px, py, 2, px, py, r);
      g.addColorStop(0, "rgba(96,80,86," + (0.30 * (1 - life)) + ")");
      g.addColorStop(1, "rgba(96,80,86,0)");
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(px, py, r, 0, Math.PI * 2); ctx.fill();
    }
    ctx.beginPath();
    ctx.moveTo(cx - 270, 0);
    ctx.lineTo(cx - 62, 62);
    ctx.lineTo(cx - 30, 98);
    ctx.lineTo(cx - 24, 116);
    ctx.lineTo(cx + 24, 116);
    ctx.lineTo(cx + 30, 98);
    ctx.lineTo(cx + 62, 62);
    ctx.lineTo(cx + 270, 0);
    ctx.closePath();
    const rock = ctx.createLinearGradient(0, 0, 0, 130);
    rock.addColorStop(0, "#22151c");
    rock.addColorStop(0.7, "#171019");
    rock.addColorStop(1, "#0b0b12");
    ctx.fillStyle = rock; ctx.fill();
    // 山体熔岩裂纹
    ctx.strokeStyle = "rgba(255,108,48,0.34)";
    ctx.lineWidth = 1.3;
    for (const side of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(cx + side * 20, 114);
      ctx.lineTo(cx + side * 44, 84);
      ctx.lineTo(cx + side * 76, 68);
      ctx.lineTo(cx + side * 104, 44);
      ctx.stroke();
    }
    const pulse = 0.85 + 0.15 * Math.sin(this.animTime * 2.4);
    const glow = ctx.createRadialGradient(cx, 113, 2, cx, 113, 76);
    glow.addColorStop(0, "rgba(255,132,58," + (0.95 * pulse) + ")");
    glow.addColorStop(0.35, "rgba(255,68,28,0.42)");
    glow.addColorStop(1, "rgba(255,60,20,0)");
    ctx.fillStyle = glow; ctx.fillRect(cx - 86, 48, 172, 124);
    ctx.beginPath(); ctx.ellipse(cx, 114, 24, 7, 0, 0, Math.PI * 2);
    ctx.fillStyle = "#ff9a4a"; ctx.fill();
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
    const y = GAME_CONFIG.surveyY + GAME_CONFIG.player.h;
    const ground = ctx.createLinearGradient(0, 330, 0, H);
    ground.addColorStop(0, "rgba(20,16,22,0)");
    ground.addColorStop(0.45, "rgba(28,20,24,0.88)");
    ground.addColorStop(1, "rgba(12,10,16,1)");
    ctx.fillStyle = ground;
    ctx.fillRect(0, 330, W, H - 330);
    // 透视测量网格
    ctx.strokeStyle = "rgba(160,130,110,0.09)"; ctx.lineWidth = 1;
    const scroll = (this.state.playerX * 0.12) % 64;
    for (let x = -64; x < W + 64; x += 64) {
      ctx.beginPath(); ctx.moveTo(x - scroll, 350); ctx.lineTo(x - scroll * 1.8, H); ctx.stroke();
    }
    for (let gy = 360; gy < H; gy += 28) {
      ctx.beginPath(); ctx.moveTo(0, gy); ctx.lineTo(W, gy); ctx.stroke();
    }
    // 观测作业线
    ctx.strokeStyle = "rgba(127,212,255,0.28)";
    ctx.setLineDash([12, 8]);
    ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke();
    ctx.setLineDash([]);
    // 逐渐上涨的熔岩潮（视觉压迫，最高不吞没作业线）
    const rise = Math.min(GAME_CONFIG.floodMaxRise, this.state.elapsed * 0.9);
    const floodY = GAME_CONFIG.floodStart - rise;
    const lava = ctx.createLinearGradient(0, floodY - 10, 0, H);
    lava.addColorStop(0, "rgba(255,140,60,0)");
    lava.addColorStop(0.25, "rgba(255,92,36,0.55)");
    lava.addColorStop(1, "rgba(180,34,14,0.92)");
    ctx.fillStyle = lava;
    ctx.beginPath();
    ctx.moveTo(0, H);
    for (let x = 0; x <= W; x += 16) {
      const waveY = floodY + Math.sin(x * 0.025 + this.animTime * 2.3) * 4 + Math.sin(x * 0.06 - this.animTime * 3.1) * 2;
      ctx.lineTo(x, waveY);
    }
    ctx.lineTo(W, H); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = "rgba(255,186,92,0.65)"; ctx.lineWidth = 1.5;
    ctx.beginPath();
    for (let x = 0; x <= W; x += 16) {
      const waveY = floodY + Math.sin(x * 0.025 + this.animTime * 2.3) * 4 + Math.sin(x * 0.06 - this.animTime * 3.1) * 2;
      x ? ctx.lineTo(x, waveY) : ctx.moveTo(x, waveY);
    }
    ctx.stroke();
  }

  _drawSamples(ctx) {
    for (const sp of this.state.samples) {
      const kind = sp.kind || "sample";
      const rgb = kind === "battery" ? "142,240,192" : kind === "shield" ? "166,183,255" : "127,230,255";
      ctx.save();
      ctx.translate(sp.x, sp.y);
      ctx.rotate(sp.rot);
      const glow = ctx.createRadialGradient(0, 0, 1, 0, 0, sp.r * 2.8);
      glow.addColorStop(0, "rgba(" + rgb + ",0.6)");
      glow.addColorStop(1, "rgba(" + rgb + ",0)");
      ctx.fillStyle = glow;
      ctx.fillRect(-sp.r * 2.8, -sp.r * 2.8, sp.r * 5.6, sp.r * 5.6);
      ctx.strokeStyle = "rgb(" + rgb + ")";
      ctx.lineWidth = 1.6;
      ctx.fillStyle = "rgba(10,20,32,0.85)";
      if (kind === "battery") {
        ctx.fillRect(-7, -10, 14, 20); ctx.strokeRect(-7, -10, 14, 20);
        ctx.fillStyle = "rgb(" + rgb + ")"; ctx.fillRect(-3, -13, 6, 3);
        ctx.fillRect(-4, -4, 8, 10);
      } else if (kind === "shield") {
        ctx.beginPath();
        ctx.moveTo(0, -sp.r); ctx.lineTo(sp.r, -4); ctx.lineTo(sp.r * 0.7, sp.r * 0.75);
        ctx.lineTo(0, sp.r); ctx.lineTo(-sp.r * 0.7, sp.r * 0.75); ctx.lineTo(-sp.r, -4);
        ctx.closePath(); ctx.fill(); ctx.stroke();
      } else {
        ctx.beginPath();
        ctx.moveTo(0, -sp.r); ctx.lineTo(sp.r, 0); ctx.lineTo(0, sp.r); ctx.lineTo(-sp.r, 0);
        ctx.closePath(); ctx.fill(); ctx.stroke();
      }
      ctx.restore();
    }
  }

  _drawHazards(ctx) {
    for (const hz of this.state.hazards) {
      const vx = hz.vx || hz.drift || 0;
      const vy = hz.vy || 120;
      const tailX = hz.x - vx * 0.12, tailY = hz.y - vy * 0.12;
      const tail = ctx.createLinearGradient(tailX, tailY - hz.r * 2, hz.x, hz.y);
      tail.addColorStop(0, "rgba(255,90,40,0)");
      tail.addColorStop(1, "rgba(255,130,56,0.55)");
      ctx.fillStyle = tail;
      ctx.beginPath();
      ctx.moveTo(tailX - hz.r * 0.4, tailY);
      ctx.lineTo(tailX + hz.r * 0.4, tailY);
      ctx.lineTo(hz.x + hz.r * 0.7, hz.y);
      ctx.lineTo(hz.x - hz.r * 0.7, hz.y);
      ctx.closePath(); ctx.fill();
      const halo = ctx.createRadialGradient(hz.x, hz.y, 1, hz.x, hz.y, hz.r * 2.5);
      halo.addColorStop(0, "rgba(255,110,40,0.45)");
      halo.addColorStop(1, "rgba(255,110,40,0)");
      ctx.fillStyle = halo;
      ctx.fillRect(hz.x - hz.r * 2.5, hz.y - hz.r * 2.5, hz.r * 5, hz.r * 5);
      ctx.save();
      ctx.translate(hz.x, hz.y); ctx.rotate(hz.rot);
      ctx.beginPath();
      const sides = hz.kind === "clast" ? 7 : 9;
      for (let k = 0; k < sides; k += 1) {
        const a = k * Math.PI * 2 / sides;
        const rr = hz.r * (0.82 + 0.22 * Math.sin(k * 3.7 + hz.rot));
        k ? ctx.lineTo(Math.cos(a) * rr, Math.sin(a) * rr) : ctx.moveTo(Math.cos(a) * rr, Math.sin(a) * rr);
      }
      ctx.closePath();
      const g = ctx.createRadialGradient(-hz.r * 0.25, -hz.r * 0.25, 1, 0, 0, hz.r);
      g.addColorStop(0, "#ffe6a0");
      g.addColorStop(0.45, "#ff8a3d");
      g.addColorStop(1, "#8e2214");
      ctx.fillStyle = g; ctx.fill();
      ctx.strokeStyle = "rgba(255,180,90,0.75)"; ctx.lineWidth = 1; ctx.stroke();
      ctx.restore();
    }
  }

  _drawPlayer(ctx) {
    const { player } = GAME_CONFIG;
    const x = this.state.playerX - player.w / 2;
    const y = player.y;
    const dashing = this.state.dashTimer > 0;
    const blink = this.state.invulnTimer > 0 && Math.floor(this.animTime * 12) % 2 === 0;
    ctx.save();
    if (blink) ctx.globalAlpha = 0.45;
    // 前照灯光锥
    const beam = ctx.createLinearGradient(this.state.playerX, y + 12, this.state.playerX, y - 92);
    beam.addColorStop(0, "rgba(160,225,255,0.22)");
    beam.addColorStop(1, "rgba(160,225,255,0)");
    ctx.fillStyle = beam;
    ctx.beginPath();
    ctx.moveTo(this.state.playerX - 14, y + 8);
    ctx.lineTo(this.state.playerX + 14, y + 8);
    ctx.lineTo(this.state.playerX + 54, y - 92);
    ctx.lineTo(this.state.playerX - 54, y - 92);
    ctx.closePath(); ctx.fill();
    // 冲刺残影
    if (dashing) {
      ctx.fillStyle = "rgba(127,230,255,0.22)";
      ctx.fillRect(x - 18, y, player.w, player.h);
      ctx.fillRect(x + 18, y, player.w, player.h);
    }
    const glow = ctx.createRadialGradient(this.state.playerX, y + 12, 2, this.state.playerX, y + 12, 52);
    glow.addColorStop(0, dashing ? "rgba(127,240,255,0.38)" : "rgba(120,200,255,0.20)");
    glow.addColorStop(1, "rgba(120,200,255,0)");
    ctx.fillStyle = glow;
    ctx.fillRect(this.state.playerX - 52, y - 40, 104, 100);
    // 履带
    ctx.fillStyle = "#0a1723";
    ctx.beginPath(); ctx.roundRect(x - 2, y + player.h - 10, player.w + 4, 12, 5); ctx.fill();
    ctx.strokeStyle = "#4a6f88"; ctx.lineWidth = 1; ctx.stroke();
    const tread = (this.animTime * 40) % 8;
    ctx.fillStyle = "#244056";
    for (let tx = x + tread; tx < x + player.w; tx += 8) ctx.fillRect(tx, y + player.h - 8, 3, 8);
    // 车体
    const body = ctx.createLinearGradient(0, y, 0, y + player.h);
    body.addColorStop(0, "#245574"); body.addColorStop(1, "#0e263a");
    ctx.beginPath(); ctx.roundRect(x, y, player.w, player.h - 8, 5);
    ctx.fillStyle = body; ctx.fill();
    ctx.strokeStyle = dashing ? "#c2f6ff" : "#7fd4ff"; ctx.lineWidth = 1.6; ctx.stroke();
    // 驾驶舱与观测天线
    ctx.beginPath(); ctx.roundRect(x + player.w * 0.24, y + 4, player.w * 0.52, player.h * 0.42, 3);
    ctx.fillStyle = "rgba(170,235,255,0.88)"; ctx.fill();
    ctx.strokeStyle = "#7fd4ff"; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(this.state.playerX, y); ctx.lineTo(this.state.playerX, y - 13); ctx.stroke();
    ctx.beginPath(); ctx.arc(this.state.playerX, y - 14, 2.6, 0, Math.PI * 2);
    ctx.fillStyle = "#ff8a3d"; ctx.fill();
    // 护盾
    if (this.state.shield > 0) {
      ctx.beginPath(); ctx.arc(this.state.playerX, y + 12, 36, 0, Math.PI * 2);
      ctx.strokeStyle = "rgba(166,183,255," + (0.45 + 0.2 * Math.sin(this.animTime * 5)) + ")";
      ctx.lineWidth = 2; ctx.stroke();
    }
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
    ctx.save();
    ctx.textAlign = "center";
    // 波次与冲刺冷却
    ctx.font = "600 11px monospace";
    ctx.fillStyle = "rgba(255,211,160,0.8)";
    ctx.fillText("WAVE " + this.state.wave + " · SHIFT 冲刺", W - 92, 28);
    const cd = 1 - this.state.dashCooldown / GAME_CONFIG.dash.cooldown;
    ctx.fillStyle = "rgba(255,255,255,0.12)";
    ctx.fillRect(W - 152, 36, 120, 5);
    ctx.fillStyle = cd >= 1 ? "#8ef0c0" : "#7fe6ff";
    ctx.fillRect(W - 152, 36, 120 * clamp(cd, 0, 1), 5);
    if (this.state.shield > 0) {
      ctx.fillStyle = "#a6b7ff";
      ctx.fillText("护盾 ×" + this.state.shield, W - 92, 56);
    }
    if (this.state.combo >= 3) {
      ctx.font = "700 24px system-ui, sans-serif";
      ctx.shadowColor = "rgba(255,140,60,0.8)"; ctx.shadowBlur = 16;
      ctx.fillStyle = "rgba(255,200,120," + Math.min(1, this.state.comboTimer / 0.6) + ")";
      ctx.fillText("连击 ×" + this.state.combo, W / 2, 168);
    }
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

