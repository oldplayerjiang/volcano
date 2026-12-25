/**
 * 行星气候与「火山严冬」多火山并发推演引擎 (Planetary Climate & Volcanic Winter Sandbox)
 *
 * 物理教学模型依据：
 * 1. 平流层 SO₂ 注入量标定：参照 1991 皮纳图博 (VEI 6 ≈ 20 Mt SO₂ → 峰值 -0.5°C)、
 *    1815 坦博拉 (VEI 7 ≈ 60 Mt SO₂ → 1816“无夏之年”峰值 -1.3°C) 及 Timmreck et al. (2010) 超巨型喷发气溶胶凝聚自限效应。
 * 2. 布鲁尔—多布森环流 (Brewer-Dobson Circulation) 南北半球分配：
 *    热带喷发 (|lat| ≤ 22°) 可跨赤道向南北两半球平流层输送；中高纬喷发主要滞留于本半球。
 * 3. 海洋混合层热惯性滞后：SO₂ 氧化成硫酸盐气溶胶约需 ~2.2 个月，e 折沉降寿命 ~13–21 个月，
 *    地表均温峰值响应滞后喷发约 11–17 个月。
 * 注：本模块为地球系统科学教学推演模型，非实时气象或灾害预测。
 */

export const MAX_CHAIN_VOLCANOES = 5;

const BASE_SO2_MT = {
  4: 0.85,
  5: 3.8,
  6: 20.0,
  7: 62.0,
  8: 460.0
};

export const CLIMATE_PRESETS = [
  {
    id: 'tambora-1815',
    name: '1815 坦博拉 · 无夏之年',
    badge: '历史基准复现',
    desc: '复现 1815 年印尼坦博拉 VEI 7 巨爆：约 60 Mt SO₂ 注入赤道平流层，次年引发全球“无夏之年”。',
    items: [{ volcanoId: '264040', vei: 7, startMonth: 0 }]
  },
  {
    id: 'ring-chain',
    name: '环太平洋火环三连爆',
    badge: '多源叠加推演',
    desc: '推演富士山 (VEI 5)、皮纳图博 (VEI 6) 与喀拉喀托 (VEI 6) 在半年内接连爆发的跨纬度气溶胶叠加效应。',
    items: [
      { volcanoId: '283030', vei: 5, startMonth: 0 },
      { volcanoId: '273083', vei: 6, startMonth: 2 },
      { volcanoId: '262000', vei: 6, startMonth: 5 }
    ]
  },
  {
    id: 'taupo-winter',
    name: '陶波 VEI 8 · 行星火山严冬',
    badge: '极端冰室推演',
    desc: '推演新西兰陶波级 VEI 8 超级火山爆发叠加长白山千年量级喷发，触发海冰反照率正反馈与行星火山严冬。',
    items: [
      { volcanoId: '241070', vei: 8, startMonth: 0 },
      { volcanoId: '305060', vei: 7, startMonth: 3 }
    ]
  },
  {
    id: 'nh-asymmetry',
    name: '北半球高纬封锁',
    badge: '半球不对称性',
    desc: '冰岛格里姆斯维特 (64°N) 与长白山 (42°N) 联合爆发，直观验证中高纬平流层气溶胶向南半球扩散受阻。',
    items: [
      { volcanoId: '373010', vei: 6, startMonth: 0 },
      { volcanoId: '305060', vei: 7, startMonth: 1 }
    ]
  }
];

/** 估算单次喷发注入平流层的有效 SO₂ 质量 (Megatons, Mt) */
export function estimateSo2Megatons(volcano, vei = 6) {
  const clamped = Math.max(4, Math.min(8, Math.round(Number(vei) || 6)));
  const base = BASE_SO2_MT[clamped] || 20;
  const ts = String(volcano?.ts || '');
  const tectonicFactor = /Subduction/i.test(ts)
    ? 1.08
    : /Rift/i.test(ts)
      ? 1.02
      : 0.9;
  // 高纬对流层顶更低（~9 km vs 赤道 ~17 km），中等规模喷发更易穿透对流层顶
  const latAbs = Math.abs(Number(volcano?.la) || 0);
  const tropopauseFactor = clamped <= 5 && latAbs > 48 ? 1.18 : 1.0;
  return Number((base * tectonicFactor * tropopauseFactor).toFixed(2));
}

/** 根据布鲁尔—多布森环流规律，计算平流层气溶胶在北半球 (NH) 与南半球 (SH) 的分配权重 */
export function partitionHemispheres(lat = 0) {
  const phi = Math.max(-89, Math.min(89, Number(lat) || 0));
  const abs = Math.abs(phi);
  if (abs <= 22) {
    // 热带平流层管道：向南北两半球双向输送，略偏向所在半球
    const nh = 0.5 + 0.22 * (phi / 22);
    return { nh: Number(nh.toFixed(3)), sh: Number((1 - nh).toFixed(3)), regime: '热带跨半球双向输送' };
  }
  // 副热带与中高纬：受平流层极向经圈环流约束，绝大部分滞留本半球
  const ownShare = Math.min(0.94, 0.78 + ((abs - 22) / 68) * 0.16);
  const nh = phi >= 0 ? ownShare : 1 - ownShare;
  return {
    nh: Number(nh.toFixed(3)),
    sh: Number((1 - nh).toFixed(3)),
    regime: phi >= 0 ? '北半球中高纬环流封锁' : '南半球中高纬环流封锁'
  };
}

/** 根据当前全球降温幅度 (°C, 正值代表降温量) 给出行星生态与文明响应分级 */
export function assessClimateImpact(coolingMagC = 0) {
  const c = Math.max(0, Number(coolingMagC) || 0);
  if (c < 0.12) {
    return {
      tier: 0,
      level: '平流层背景微扰',
      color: '#7fe6ff',
      summary: '局地航空灰云改道与绚丽火山紫霞晚霞，全球均温处于自然年际波动范围内。'
    };
  }
  if (c < 0.45) {
    return {
      tier: 1,
      level: '半球辐射削减 · 火山紫霞',
      color: '#6ce8ff',
      summary: '全球日照直射下降、散射辐射增强，高纬夏季生长期缩短约 1–2 周。'
    };
  }
  if (c < 0.95) {
    return {
      tier: 2,
      level: '皮纳图博级气候响应',
      color: '#f5b971',
      summary: '全球均温显著下探 0.5°C 级，亚洲与非洲夏季风减弱，局部干旱与早霜风险上升。'
    };
  }
  if (c < 2.2) {
    return {
      tier: 3,
      level: '1816「无夏之年」农业危机',
      color: '#ff7a3d',
      summary: '北半球盛夏出现六月飞雪与杀伤性霜冻，主要粮食产区大幅减产，季风异常波及全球。'
    };
  }
  return {
    tier: 4,
    level: '行星级「火山严冬」',
    color: '#ff4b3e',
    summary: '冰雪反照率正反馈启动，大陆冰盖与海冰线向中纬扩张，全球生态系统面临极端严寒考验。'
  };
}

/**
 * 推演 0..totalMonths 个月的多火山叠加平流层气溶胶与全球地表温度距平轨迹
 * @param {Array<{ volcano: object, vei: number, startMonth?: number }>} chain
 * @param {number} [totalMonths=60]
 */
export function simulateClimateTimeline(chain = [], totalMonths = 60) {
  const valid = (chain || []).filter((item) => item && item.volcano).slice(0, MAX_CHAIN_VOLCANOES);
  const prepared = valid.map((item) => {
    const vei = Math.max(4, Math.min(8, Math.round(Number(item.vei) || 6)));
    const startMonth = Math.max(0, Math.min(totalMonths - 2, Math.round(Number(item.startMonth) || 0)));
    const so2Mt = estimateSo2Megatons(item.volcano, vei);
    const part = partitionHemispheres(item.volcano.la);
    const tauBuild = 2.2;
    const tauDecay = vei >= 8 ? 21.5 : vei === 7 ? 16.0 : 13.2;
    // 归一化包络峰值因子，使 (1 - exp(-t/tb))*exp(-t/td) 峰值归一到 1.0
    const tPeak = tauBuild * Math.log(1 + tauDecay / tauBuild);
    const peakNorm = (1 - Math.exp(-tPeak / tauBuild)) * Math.exp(-tPeak / tauDecay) || 1;
    return {
      volcano: item.volcano,
      vei,
      startMonth,
      so2Mt,
      nhShare: part.nh,
      shShare: part.sh,
      regime: part.regime,
      tauBuild,
      tauDecay,
      peakNorm
    };
  });

  const totalSo2Mt = Number(prepared.reduce((s, e) => s + e.so2Mt, 0).toFixed(1));
  const frames = [];
  let tempAnom = 0; // °C (负值表示降温)
  let minTempAnom = 0;
  let peakCoolingMonth = 0;
  let maxAod = 0;

  // 海洋混合层热松弛时间常数（月）
  const tauOcean = 7.4;

  for (let m = 0; m <= totalMonths; m++) {
    let nhBurdenMt = 0;
    let shBurdenMt = 0;

    for (const e of prepared) {
      const age = m - e.startMonth;
      if (age < 0) continue;
      const env = ((1 - Math.exp(-age / e.tauBuild)) * Math.exp(-age / e.tauDecay)) / e.peakNorm;
      // 大质量喷发气溶胶凝并沉降的亚线性有效光学负荷缩放 (Timmreck scaling)
      const effMt = 20 * Math.pow(e.so2Mt / 20, 0.78) * env;
      nhBurdenMt += effMt * e.nhShare * 2; // 半球面积权重 ×2
      shBurdenMt += effMt * e.shShare * 2;
    }

    // 标定：20 Mt 全球均匀等效 → AOD_550 ≈ 0.155
    const nhAod = Number((nhBurdenMt * 0.00775).toFixed(4));
    const shAod = Number((shBurdenMt * 0.00775).toFixed(4));
    const globalAod = Number(((nhAod + shAod) * 0.5).toFixed(4));
    if (globalAod > maxAod) maxAod = globalAod;

    // 顶层净短波辐射强迫 ΔF (W/m²)
    const forcingWm2 = globalAod > 0
      ? -24.2 * Math.log(1 + globalAod * 1.06)
      : 0;

    // 瞬态海洋混合层响应平衡温度：约 0.215 °C / (W/m²)
    const eqDeltaT = forcingWm2 * 0.215;
    if (m > 0) {
      tempAnom += ((eqDeltaT - tempAnom) / tauOcean);
    }

    const deltaT = Number(tempAnom.toFixed(3));
    if (deltaT < minTempAnom) {
      minTempAnom = deltaT;
      peakCoolingMonth = m;
    }

    const solarDimPct = Number(Math.min(38, globalAod * 18.5).toFixed(2));
    frames.push({
      month: m,
      nhAod,
      shAod,
      globalAod,
      forcingWm2: Number(forcingWm2.toFixed(2)),
      deltaT,
      coolingMagC: Math.abs(deltaT),
      solarDimPct
    });
  }

  return {
    eruptions: prepared,
    totalSo2Mt,
    peakCoolingC: Number(Math.abs(minTempAnom).toFixed(2)),
    minDeltaT: Number(minTempAnom.toFixed(2)),
    peakCoolingMonth,
    maxAod: Number(maxAod.toFixed(3)),
    frames
  };
}

/** 生成 60 个月全球均温距平推演曲线 SVG */
export function buildClimateCurveSvg(simResult, currentMonth = 14) {
  const frames = simResult?.frames || [];
  if (!frames.length) return '';
  const W = 380;
  const H = 96;
  const padL = 38;
  const padR = 12;
  const padT = 12;
  const padB = 20;
  const pw = W - padL - padR;
  const ph = H - padT - padB;

  const minT = Math.min(-0.6, simResult.minDeltaT * 1.15);
  const xOf = (m) => padL + (m / Math.max(1, frames.length - 1)) * pw;
  const yOf = (dt) => padT + (Math.abs(Math.min(0, dt)) / Math.abs(minT)) * ph;

  const pts = frames.map((f) => `${xOf(f.month).toFixed(1)},${yOf(f.deltaT).toFixed(1)}`).join(' ');
  const areaPts = `${xOf(0).toFixed(1)},${padT} ${pts} ${xOf(frames.length - 1).toFixed(1)},${padT}`;

  const clampedM = Math.max(0, Math.min(frames.length - 1, Math.round(currentMonth)));
  const cur = frames[clampedM];
  const cx = xOf(clampedM).toFixed(1);
  const cy = yOf(cur.deltaT).toFixed(1);

  // 标注各火山引爆时刻
  const markers = (simResult.eruptions || []).map((e) => {
    const ex = xOf(e.startMonth).toFixed(1);
    return `<line x1="${ex}" y1="${padT}" x2="${ex}" y2="${padT + ph}" stroke="rgba(255,122,61,0.45)" stroke-width="1" stroke-dasharray="2,2" />
            <circle cx="${ex}" cy="${padT}" r="2.6" fill="#ff7a3d" />`;
  }).join('');

  return `
    <svg viewBox="0 0 ${W} ${H}" class="climate-curve-svg" aria-label="60个月全球地表温度距平推演曲线">
      <defs>
        <linearGradient id="coolAreaGrad" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#4de1ff" stop-opacity="0.06" />
          <stop offset="100%" stop-color="#4de1ff" stop-opacity="0.38" />
        </linearGradient>
      </defs>
      <line x1="${padL}" y1="${padT}" x2="${W - padR}" y2="${padT}" stroke="rgba(255,255,255,0.16)" stroke-width="1" />
      <line x1="${padL}" y1="${padT + ph * 0.5}" x2="${W - padR}" y2="${padT + ph * 0.5}" stroke="rgba(255,255,255,0.06)" stroke-width="1" stroke-dasharray="3,3" />
      <line x1="${padL}" y1="${padT + ph}" x2="${W - padR}" y2="${padT + ph}" stroke="rgba(255,255,255,0.08)" stroke-width="1" />
      <text x="${padL - 5}" y="${padT + 3}" fill="#93a1b5" font-size="8.5" text-anchor="end">0.0°C</text>
      <text x="${padL - 5}" y="${padT + ph * 0.5 + 3}" fill="#7ad7ff" font-size="8.5" text-anchor="end">${(minT * 0.5).toFixed(1)}°C</text>
      <text x="${padL - 5}" y="${padT + ph + 3}" fill="#62e8ff" font-size="8.5" text-anchor="end">${minT.toFixed(1)}°C</text>
      ${markers}
      <polygon points="${areaPts}" fill="url(#coolAreaGrad)" />
      <polyline points="${pts}" fill="none" stroke="#4de1ff" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" />
      <line x1="${cx}" y1="${padT}" x2="${cx}" y2="${padT + ph}" stroke="#f5b971" stroke-width="1.2" />
      <circle cx="${cx}" cy="${cy}" r="3.8" fill="#f5b971" stroke="#08101d" stroke-width="1.3" />
      <text x="${padL}" y="${H - 4}" fill="#8c97a8" font-size="8.5">喷发首月</text>
      <text x="${xOf(12).toFixed(1)}" y="${H - 4}" fill="#8c97a8" font-size="8.5" text-anchor="middle">+1 年</text>
      <text x="${xOf(24).toFixed(1)}" y="${H - 4}" fill="#8c97a8" font-size="8.5" text-anchor="middle">+2 年</text>
      <text x="${xOf(36).toFixed(1)}" y="${H - 4}" fill="#8c97a8" font-size="8.5" text-anchor="middle">+3 年</text>
      <text x="${W - padR}" y="${H - 4}" fill="#8c97a8" font-size="8.5" text-anchor="end">+5 年</text>
    </svg>`;
}

/**
 * 行星气候沙盒状态控制器
 */
export class ClimateSandbox {
  constructor({ onChange = () => {} } = {}) {
    this.onChange = onChange;
    this.chain = [];
    this.month = 0;
    this.playing = false;
    this.activePresetId = null;
    this.result = null;
    this._acc = 0;
  }

  get active() {
    return this.chain.length > 0;
  }

  get currentFrame() {
    if (!this.result?.frames?.length) return null;
    const idx = Math.max(0, Math.min(this.result.frames.length - 1, Math.round(this.month)));
    return this.result.frames[idx];
  }

  _recompute({ jumpToPeak = false, autoPlay = true } = {}) {
    if (!this.chain.length) {
      this.result = null;
      this.playing = false;
      this.month = 0;
      this.onChange(this);
      return;
    }
    this.result = simulateClimateTimeline(this.chain, 60);
    if (jumpToPeak) {
      this.month = this.result.peakCoolingMonth || 14;
      this.playing = false;
    } else if (autoPlay) {
      this.month = 0;
      this.playing = true;
      this._acc = 0;
    }
    this.onChange(this);
  }

  setSingle(volcano, vei = 6) {
    if (!volcano) return;
    this.activePresetId = null;
    this.chain = [{ volcano, vei: Math.max(4, Math.min(8, Number(vei) || 6)), startMonth: 0 }];
    this._recompute({ autoPlay: true });
  }

  addOrUpdateVolcano(volcano, vei = 6) {
    if (!volcano) return false;
    this.activePresetId = null;
    const cleanVei = Math.max(4, Math.min(8, Number(vei) || 6));
    const existing = this.chain.find((c) => c.volcano.id === volcano.id);
    if (existing) {
      existing.vei = cleanVei;
    } else {
      if (this.chain.length >= MAX_CHAIN_VOLCANOES) {
        this.chain.shift();
      }
      const nextStart = this.chain.length ? Math.min(18, this.chain.length * 2) : 0;
      this.chain.push({ volcano, vei: cleanVei, startMonth: nextStart });
    }
    this._recompute({ autoPlay: true });
    return true;
  }

  removeVolcano(volcanoId) {
    const before = this.chain.length;
    this.chain = this.chain.filter((c) => c.volcano.id !== volcanoId);
    if (this.chain.length !== before) {
      this.activePresetId = null;
      if (!this.chain.length) this.clear();
      else this._recompute({ jumpToPeak: true, autoPlay: false });
    }
  }

  loadPreset(presetId, volcanoList = []) {
    const preset = CLIMATE_PRESETS.find((p) => p.id === presetId);
    if (!preset) return null;
    const items = [];
    for (const entry of preset.items) {
      const v = volcanoList.find((x) => x.id === entry.volcanoId);
      if (v) items.push({ volcano: v, vei: entry.vei, startMonth: entry.startMonth || 0 });
    }
    if (!items.length) return null;
    this.activePresetId = preset.id;
    this.chain = items;
    this._recompute({ autoPlay: true });
    return preset;
  }

  setMonth(month) {
    this.playing = false;
    this.month = Math.max(0, Math.min(60, Number(month) || 0));
    this.onChange(this);
  }

  togglePlay() {
    if (!this.active) return false;
    if (!this.playing && this.month >= 59) this.month = 0;
    this.playing = !this.playing;
    this.onChange(this);
    return this.playing;
  }

  tick(dt) {
    if (!this.active || !this.playing) return false;
    // 每秒推进约 4.2 个月（约 14 秒走完 5 年气候演化并停在末态或循环观察）
    this.month += dt * 4.2;
    if (this.month >= 60) {
      this.month = 60;
      this.playing = false;
    }
    this.onChange(this);
    return true;
  }

  clear() {
    this.chain = [];
    this.result = null;
    this.playing = false;
    this.month = 0;
    this.activePresetId = null;
    this.onChange(this);
  }
}

