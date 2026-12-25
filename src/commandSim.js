/**
 * 火脉急报（ERUPTION COMMAND）—— 火山应急指挥推演核心
 * 纯状态机，不触碰 DOM；地形高程、熔岩流、预警遥测与应急决策均可测试复现。
 */

export const SIM = Object.freeze({
  w: 96,
  h: 60,
  cx: 48,
  cy: 30,
  vent: [48, 30],
  budgetStart: 120,
  budgetMax: 180,
  budgetRegen: 2.6,
  costs: { evacuate: 25, barrier: 18, sensor: 30 },
  maxBarriers: 8,
  maxSensors: 4,
  evacSeconds: 6,
  phases: [
    { id: 'calm', name: '平静期', duration: 8, alert: 1, vent: 0, ash: 0, tremor: 0.08, so2: 0.05 },
    { id: 'unrest', name: '地震扰动', duration: 11, alert: 2, vent: 0, ash: 0.05, tremor: 0.42, so2: 0.28 },
    { id: 'fissure', name: '裂隙喷发', duration: 12, alert: 3, vent: 0.55, ash: 0.45, tremor: 0.72, so2: 0.68 },
    { id: 'paroxysm', name: '主喷发', duration: 13, alert: 4, vent: 1.15, ash: 1.0, tremor: 0.95, so2: 0.95 },
    { id: 'lava', name: '熔岩漫流', duration: 16, alert: 3, vent: 0.68, ash: 0.38, tremor: 0.58, so2: 0.62 },
    { id: 'wane', name: '衰减期', duration: 12, alert: 2, vent: 0.12, ash: 0.12, tremor: 0.24, so2: 0.25 }
  ]
});

const clamp = (v, min, max) => Math.max(min, Math.min(max, v));
const idx = (x, y) => y * SIM.w + x;

/** 确定性火山岛高程场：盾状锥体 + 放射山脊 + 山顶破火山口与东南溢口 + 海岸 */
export function buildElevation() {
  const out = new Float32Array(SIM.w * SIM.h);
  for (let y = 0; y < SIM.h; y += 1) {
    for (let x = 0; x < SIM.w; x += 1) {
      const dx = (x - SIM.cx) / 45;
      const dy = (y - SIM.cy) / 28;
      const r = Math.hypot(dx, dy);
      const a = Math.atan2(dy, dx);
      let e = Math.pow(Math.max(0, 1 - r), 1.25);
      e += Math.max(0, 1 - r) * Math.min(1, r * 5) * (0.032 * Math.sin(a * 5 + 0.7 + r * 2.6) + 0.016 * Math.cos(a * 9 - 1.2 - r * 1.9));
      e += 0.018 * Math.sin(x * 0.31) * Math.cos(y * 0.27) * Math.max(0, 1 - r);
      // 山顶破火山口
      const cr = Math.hypot((x - SIM.cx) / 4.6, (y - SIM.cy) / 3.4);
      e -= 0.07 * Math.exp(-cr * cr * 1.4);
      // 东南方向溢口，引导熔岩流形成主河道
      const da = Math.atan2(Math.sin(a - 0.72), Math.cos(a - 0.72));
      e -= 0.12 * Math.exp(-(da * da) / 0.06) * Math.exp(-Math.pow((r - 0.11) / 0.16, 2));
      out[idx(x, y)] = clamp(e, 0, 1);
    }
  }
  return out;
}

const SITE_DEFS = [
  { id: 'obs', name: '主观测站', x: 32, y: 20, population: 60, isObservatory: true },
  { id: 'north', name: '北坡观测村', x: 39, y: 12, population: 420 },
  { id: 'east', name: '东岸港镇', x: 73, y: 35, population: 860 },
  { id: 'south', name: '南麓科考站', x: 56, y: 46, population: 210 },
  { id: 'west', name: '西谷牧场', x: 26, y: 35, population: 330 }
];

export function createSimState(random = Math.random) {
  const elevation = buildElevation();
  return {
    status: 'ready', // ready | playing | over
    random,
    time: 0,
    simAccum: 0,
    speed: 1,
    paused: false,
    phaseIndex: 0,
    phase: SIM.phases[0],
    phaseTime: 0,
    elevation,
    lava: new Float32Array(elevation.length),
    heat: new Float32Array(elevation.length),
    crust: new Float32Array(elevation.length),
    barriers: new Uint8Array(elevation.length),
    sensors: [],
    sites: SITE_DEFS.map((s) => ({ ...s, evacuated: false, evacProgress: 0, evacuating: false, damaged: false, heat: 0 })),
    budget: SIM.budgetStart,
    science: 0,
    saved: 0,
    casualties: 0,
    tremor: 0.08,
    so2: 0.05,
    deform: 0,
    windAngle: 0.6,
    ash: 0,
    score: 0,
    grade: '—',
    warned: false,
    earlyWarned: false,
    events: []
  };
}

export function siteAt(state, x, y) {
  return state.sites.find((s) => Math.hypot(s.x - x, s.y - y) <= 5.5) || null;
}

/** 执行应急动作，返回 { ok, reason, events } */
export function applyAction(state, action = {}) {
  if (state.status !== 'playing') return { ok: false, reason: 'not-playing', events: [] };
  const cost = SIM.costs[action.type];
  if (cost === undefined) return { ok: false, reason: 'unknown-action', events: [] };
  if (state.budget < cost) return { ok: false, reason: 'budget', events: [] };
  const events = [];

  if (action.type === 'evacuate') {
    const site = state.sites.find((s) => s.id === action.siteId) || siteAt(state, action.x, action.y);
    if (!site || site.evacuated || site.damaged) return { ok: false, reason: 'site', events: [] };
    site.evacuating = true;
    state.budget -= cost;
    events.push({ type: 'evac-order', site: site.id, name: site.name });
    return { ok: true, events };
  }

  const x = Math.round(action.x), y = Math.round(action.y);
  if (x < 2 || x >= SIM.w - 2 || y < 2 || y >= SIM.h - 2) return { ok: false, reason: 'bounds', events: [] };
  if (state.elevation[idx(x, y)] < 0.08) return { ok: false, reason: 'sea', events: [] };

  if (action.type === 'barrier') {
    if (state.barriers[idx(x, y)]) return { ok: false, reason: 'occupied', events: [] };
    if (state.barriers.reduce((a, b) => a + b, 0) >= SIM.maxBarriers) return { ok: false, reason: 'limit', events: [] };
    state.barriers[idx(x, y)] = 1;
    state.budget -= cost;
    events.push({ type: 'barrier', x, y });
    return { ok: true, events };
  }

  if (action.type === 'sensor') {
    if (state.sensors.length >= SIM.maxSensors) return { ok: false, reason: 'limit', events: [] };
    if (state.sensors.some((s) => Math.hypot(s.x - x, s.y - y) < 9)) return { ok: false, reason: 'near', events: [] };
    state.sensors.push({ x, y });
    state.budget -= cost;
    events.push({ type: 'sensor', x, y });
    return { ok: true, events };
  }
  return { ok: false, reason: 'unknown-action', events: [] };
}

/** 单步熔岩流：按高程差向 8 邻域扩散，屏障阻流，热量衰减结壳 */
function flowLava(state, dt) {
  const { w, h } = SIM;
  const { elevation: e, lava, heat, crust, barriers } = state;
  const next = new Float32Array(lava.length);
  const nextHeat = new Float32Array(heat.length);

  for (let i = 0; i < lava.length; i += 1) {
    if (lava[i] <= 0.002) continue;
    const mass = lava[i];
    const h0 = e[i] + mass * 0.12;
    const x = i % w, y = (i / w) | 0;
    let out = 0;
    const share = [];
    let total = 0;
    for (let dy = -1; dy <= 1; dy += 1) {
      for (let dx = -1; dx <= 1; dx += 1) {
        if (!dx && !dy) continue;
        const nx = x + dx, ny = y + dy;
        if (nx < 0 || nx >= w || ny < 0 || ny >= h) continue;
        const j = idx(nx, ny);
        if (barriers[j]) continue;
        const dh = h0 - (e[j] + lava[j] * 0.12);
        if (dh <= 0) continue;
        const weight = dh * (dx && dy ? 0.7 : 1);
        share.push(j, weight);
        total += weight;
      }
    }
    const mobile = Math.min(mass * 0.92, mass * heat[i] * 5.2 * dt);
    if (total > 0) {
      for (let k = 0; k < share.length; k += 2) {
        const transfer = mobile * (share[k + 1] / total);
        next[share[k]] += transfer;
        nextHeat[share[k]] = Math.max(nextHeat[share[k]], heat[i] * 0.97);
        out += transfer;
      }
    }
    const remain = mass - out;
    next[i] += remain;
    nextHeat[i] = Math.max(nextHeat[i], heat[i] * (1 - 0.05 * dt));
  }
  for (let i = 0; i < lava.length; i += 1) {
    lava[i] = clamp(next[i], 0, 2.4);
    heat[i] = nextHeat[i];
    crust[i] = clamp(crust[i] + (lava[i] > 0.03 && heat[i] < 0.42 ? 0.25 * dt : -0.06 * dt), 0, 1);
    if (heat[i] < 0.16 && lava[i] > 0) lava[i] *= Math.max(0, 1 - 0.35 * dt);
  }
}

function finishGame(state, reason) {
  state.status = 'over';
  const savedPop = state.sites.reduce((a, s) => a + (s.evacuated || (!s.damaged && !s.evacuating) ? s.population : 0), 0);
  state.saved = savedPop;
  state.score = Math.max(0, Math.round(
    savedPop * 2 + state.science * 12 + state.budget * 0.6 - state.casualties * 3 + (reason === 'complete' ? 250 : 0)
  ));
  state.grade = reason === 'destroyed' ? 'C' : state.casualties === 0 && state.score >= 2200 ? 'S'
    : state.score >= 1650 ? 'A' : state.score >= 1100 ? 'B' : 'C';
  state.events.push({ type: 'over', score: state.score, grade: state.grade, saved: savedPop, casualties: state.casualties, reason });
}

/** 推进一帧，返回本帧事件；固定 0.05s 子步保证熔岩流数值稳定 */
export function stepSim(state, dt, random = state.random) {
  const events = [];
  if (state.status !== 'playing' || state.paused) return events;
  const total = clamp(Number(dt) || 0, 0, 0.05) * state.speed;
  state.events = events;
  state.simAccum += total;
  let steps = 0;
  while (state.simAccum >= 0.05 && steps < 4 && state.status === 'playing') {
    state.simAccum -= 0.05;
    stepFixed(state, 0.05, random, events);
    steps += 1;
  }
  return events;
}

function stepFixed(state, dt, rnd, events) {
  state.time += dt;
  state.phaseTime += dt;
  state.budget = Math.min(SIM.budgetMax, state.budget + SIM.budgetRegen * dt);
  state.windAngle += (rnd() - 0.5) * 0.06;

  // 阶段推进
  if (state.phaseTime >= state.phase.duration) {
    state.phaseTime = 0;
    state.phaseIndex += 1;
    if (state.phaseIndex >= SIM.phases.length) {
      finishGame(state, 'complete');
      return;
    }
    state.phase = SIM.phases[state.phaseIndex];
    events.push({ type: 'phase', id: state.phase.id, name: state.phase.name, alert: state.phase.alert });
    if (state.phase.id === 'fissure' && !state.warned) {
      state.warned = true;
      events.push({ type: 'warning', level: 'orange', text: '裂隙喷发开始，熔岩正越过山顶溢口' });
    }
  }

  const ph = state.phase;
  const jitter = (rnd() - 0.5) * 0.08;
  state.tremor = clamp(ph.tremor + jitter, 0, 1);
  state.so2 = clamp(ph.so2 + jitter * 0.6, 0, 1);
  state.deform = clamp(state.deform + (ph.vent > 0 ? 0.012 : -0.006) * dt, 0, 1);
  state.ash = clamp(state.ash + (ph.ash - state.ash) * dt * 0.8, 0, 1);

  // 监测网提前预警并持续产出科研数据
  if (state.sensors.length && !state.earlyWarned && state.time > 3.5) {
    state.earlyWarned = true;
    events.push({ type: 'warning', level: 'yellow', text: '测震网捕捉到火山性微震群，建议提前疏散' });
  }
  state.science += state.sensors.length * (0.45 + ph.tremor * 0.8) * dt;

  // 喷口注入
  const [vx, vy] = SIM.vent;
  const vi = idx(vx, vy);
  if (ph.vent > 0) {
    state.lava[vi] = clamp(state.lava[vi] + ph.vent * dt * 6.0, 0, 2.4);
    state.heat[vi] = 1;
  }
  // 主喷发期山坡裂隙开启次生喷口，威胁两侧聚落
  if (ph.id === 'paroxysm' || ph.id === 'lava') {
    const rate = ph.id === 'paroxysm' ? 3.4 : 1.2;
    for (const [fx, fy] of [[66, 34], [52, 41], [42, 18]]) {
      const fi = idx(fx, fy);
      state.lava[fi] = clamp(state.lava[fi] + dt * rate, 0, 2.4);
      state.heat[fi] = 1;
    }
  }

  flowLava(state, dt);

  // 定居点受影响与疏散进度
  for (const s of state.sites) {
    let localHeat = 0, localMass = 0;
    for (let dy = -3; dy <= 3; dy += 1) {
      for (let dx = -3; dx <= 3; dx += 1) {
        const x = s.x + dx, y = s.y + dy;
        if (x < 0 || x >= SIM.w || y < 0 || y >= SIM.h) continue;
        const j = idx(x, y);
        localHeat = Math.max(localHeat, state.lava[j] * state.heat[j]);
        localMass += state.lava[j];
      }
    }
    s.heat = clamp(Math.max(localHeat, localMass / 10), 0, 1);
    if (s.evacuating && !s.evacuated && !s.damaged) {
      s.evacProgress = clamp(s.evacProgress + dt / SIM.evacSeconds, 0, 1);
      if (s.evacProgress >= 1) {
        s.evacuated = true;
        s.evacuating = false;
        events.push({ type: 'evacuated', site: s.id, name: s.name, population: s.population });
      }
    }
    if (s.heat > 0.20 && !s.damaged) {
      s.damaged = true;
      const lost = Math.round(s.population * (s.evacuated ? 0 : s.evacuating ? 1 - s.evacProgress : 1));
      state.casualties += lost;
      events.push({ type: 'site-hit', site: s.id, name: s.name, lost, observatory: Boolean(s.isObservatory) });
    }
  }
  if (state.casualties > 700) { finishGame(state, 'casualties'); }
}

/** 便捷查询：当前预警等级 1–4 */
export function alertLevel(state) {
  return SIM.phases[state.phaseIndex]?.alert ?? 1;
}
