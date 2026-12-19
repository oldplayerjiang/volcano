/**
 * 火山“探索价值”统计与相似度工具（纯函数模块）。
 *
 * 不修改入参、不依赖随机数或当前时间，结果稳定可测。
 * 字段参考 public/data/volcanoes.json：
 *   id, n, zh, py, c, r, sr, la, lo, el, y, t, ev, ts, rock, lf, ft
 */

import { haversineKm } from './coords.js';
import { tRegion, tType } from './i18n.js';

/** 探索价值分权重（合计 100）。 */
const WEIGHTS = Object.freeze({ era: 35, evidence: 30, elevation: 20, rarity: 15 });

/** 相似度权重（合计 1）。 */
const SIM_WEIGHTS = Object.freeze({ type: 0.35, region: 0.25, elevation: 0.2, era: 0.2 });

/** 是否为可用数字（排除 NaN / Infinity / 非 number）。 */
const isNum = (x) => typeof x === 'number' && Number.isFinite(x);

/** 限制到 0..1；非法值归零。 */
const clamp01 = (x) => (Number.isFinite(x) ? Math.min(1, Math.max(0, x)) : 0);

/** 字符串稳定比较（不依赖 locale）。 */
const cmpStr = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

/** 喷发年代因子（0-1）：越近期越高。 */
function eraFactor(y) {
  if (!isNum(y)) return 0.1;          // 年代不明
  if (y >= 2000) return 1;            // 近期喷发
  if (y >= 1900) return 0.8;          // 20 世纪
  if (y >= 1) return 0.55;            // 历史时期
  return 0.3;                          // 公元前 / 全新世早期
}

/** 证据等级因子（0-1）。 */
const EVIDENCE_FACTOR = Object.freeze({
  'Eruption Observed': 1,
  'Eruption Dated': 0.85,
  'Evidence Credible': 0.7,
  'Evidence Uncertain': 0.45,
  'Unrest / Holocene': 0.3
});
function evidenceFactor(ev) {
  if (typeof ev !== 'string') return 0.15;
  return EVIDENCE_FACTOR[ev] ?? 0.15;
}

/** 海拔因子（0-1）：高海拔探索价值更高，海底火山取中性值。 */
function elevationFactor(el) {
  if (!isNum(el)) return 0.15;
  if (el < 0) return 0.3;              // 海底火山
  if (el < 1000) return 0.45;
  if (el < 3000) return 0.7;
  return 1;                            // ≥ 3000 米
}

/** 归一化类型名：去括号后缀与问号、转小写（如 Stratovolcano(es) → stratovolcano）。 */
function normalizeType(t) {
  if (typeof t !== 'string') return '';
  return t.replace(/\(.*?\)|\?/g, '').trim().toLowerCase();
}

/** 类型稀有度因子（0-1）：越稀有探索价值越高。 */
const TYPE_RARITY = Object.freeze({
  stratovolcano: 0.3,
  shield: 0.45,
  'pyroclastic cone': 0.4,
  cone: 0.4,
  'volcanic field': 0.35,
  complex: 0.6,
  compound: 0.6,
  caldera: 0.7,
  'lava dome': 0.75,
  'fissure vent': 0.7,
  maar: 0.9,
  'tuff cone': 0.9,
  'tuff ring': 0.95,
  'crater rows': 0.8,
  'explosion crater': 0.85,
  'lava cone': 0.65
});
function rarityFactor(t) {
  const key = normalizeType(t);
  if (!key) return 0.3;
  return TYPE_RARITY[key] ?? 0.3;
}

/**
 * 计算火山的探索价值分（0-100）。
 * 综合喷发年代、证据等级、海拔、类型稀有度四个维度加权得出。
 * 字段缺失时按保守默认值处理，不会抛错。
 *
 * @param {Record<string, *>} [v] 火山对象（可能包含 y/ev/el/t 字段）。
 * @returns {number} 0-100 的整数分数；入参非对象时返回 0。
 */
export function activityScore(v) {
  if (!v || typeof v !== 'object') return 0;
  const raw = WEIGHTS.era * eraFactor(v.y)
    + WEIGHTS.evidence * evidenceFactor(v.ev)
    + WEIGHTS.elevation * elevationFactor(v.el)
    + WEIGHTS.rarity * rarityFactor(v.t);
  return Math.min(100, Math.max(0, Math.round(raw)));
}

/** 类型相似度（0-1）：同归一化类型记 1，同中文译名记 0.8。 */
function typeSimilarity(a, b) {
  if (!a || !b) return 0;
  const ka = normalizeType(a);
  const kb = normalizeType(b);
  if (ka && kb && ka === kb) return 1;
  if (tType(a) === tType(b)) return 0.8;
  return 0;
}

/** 地理邻近度（0-1），经 haversineKm 计算；坐标缺失返回 0。 */
function geoProximity(a, b) {
  if (![a.la, a.lo, b.la, b.lo].every(isNum)) return 0;
  const km = haversineKm(a.la, a.lo, b.la, b.lo);
  return clamp01(1 - km / 2000);
}

/** 地区相似度（0-1）：同火山区（0.7） + 地理邻近（0.3）。 */
function regionSimilarity(a, b) {
  const sameRegion = a.r && b.r && a.r === b.r ? 1 : 0;
  return 0.7 * sameRegion + 0.3 * geoProximity(a, b);
}

/** 海拔相似度（0-1）：高差 5000 米内线性衰减。 */
function elevationSimilarity(a, b) {
  if (!isNum(a.el) || !isNum(b.el)) return 0;
  return clamp01(1 - Math.abs(a.el - b.el) / 5000);
}

/** 年代相似度（0-1）：年份差 1000 年内线性衰减。 */
function eraSimilarity(a, b) {
  if (!isNum(a.y) || !isNum(b.y)) return 0;
  return clamp01(1 - Math.abs(a.y - b.y) / 1000);
}

/**
 * 按类型 / 地区 / 海拔 / 年代加权，找出与目标最相似的火山。
 * 不修改入参；按相似度降序、id 升序稳定排序；排除目标自身（按引用或 id）。
 *
 * @param {Record<string, *>} [v] 目标火山对象。
 * @param {Array<Record<string, *>>} [list] 候选火山列表。
 * @param {number} [n=5] 返回数量（向下取整；非正数返回空数组）。
 * @returns {Array<Record<string, *>>} 相似火山对象（原对象引用，不克隆）。
 */
export function similarVolcanoes(v, list, n = 5) {
  if (!v || typeof v !== 'object' || !Array.isArray(list)) return [];
  const limit = isNum(n) ? Math.max(0, Math.floor(n)) : 5;
  if (limit === 0) return [];

  const scored = [];
  for (const c of list) {
    if (!c || typeof c !== 'object') continue;
    if (c === v || (v.id != null && c.id === v.id)) continue;
    const score = SIM_WEIGHTS.type * typeSimilarity(v.t, c.t)
      + SIM_WEIGHTS.region * regionSimilarity(v, c)
      + SIM_WEIGHTS.elevation * elevationSimilarity(v, c)
      + SIM_WEIGHTS.era * eraSimilarity(v, c);
    scored.push({ c, score });
  }
  scored.sort((a, b) => (b.score - a.score)
    || cmpStr(String(a.c.id ?? ''), String(b.c.id ?? '')));
  return scored.slice(0, limit).map((x) => x.c);
}

/**
 * 按火山区统计数量、近期喷发数与平均海拔。
 * “近期”指最近喷发年份 >= 2000，与 i18n 的 activityClass 分级一致。
 * 结果按 count 降序、region 名称升序稳定排序。
 *
 * @param {Array<Record<string, *>>} [list] 火山列表。
 * @returns {Array<{region: string, label: string, count: number, recentCount: number, avgElevation: number}>}
 *   每个火山区一条统计；label 为 tRegion 翻译后的名称。
 */
export function regionPulse(list) {
  if (!Array.isArray(list)) return [];
  const groups = new Map();
  for (const v of list) {
    if (!v || typeof v !== 'object') continue;
    const region = (typeof v.r === 'string' && v.r) ? v.r : '未知';
    let g = groups.get(region);
    if (!g) {
      g = { region, count: 0, recentCount: 0, elevSum: 0, elevN: 0 };
      groups.set(region, g);
    }
    g.count += 1;
    if (isNum(v.y) && v.y >= 2000) g.recentCount += 1;
    if (isNum(v.el)) { g.elevSum += v.el; g.elevN += 1; }
  }
  return [...groups.values()]
    .map((g) => ({
      region: g.region,
      label: tRegion(g.region),
      count: g.count,
      recentCount: g.recentCount,
      avgElevation: g.elevN ? Math.round(g.elevSum / g.elevN) : 0
    }))
    .sort((a, b) => (b.count - a.count) || cmpStr(a.region, b.region));
}

/**
 * 将公里数格式化为可读距离字符串。
 * < 1 km 显示米；< 10 km 保留 1 位小数；其余四舍五入并加千分位分隔符。
 * 非法或负数输入返回 '—'。
 *
 * @param {number} km 距离（公里）。
 * @returns {string} 格式化后的距离。
 */
export function formatDistance(km) {
  if (!isNum(km) || km < 0) return '—';
  if (km < 1) return `${Math.round(km * 1000)} m`;
  if (km < 10) return `${km.toFixed(1)} km`;
  const grouped = String(Math.round(km)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return `${grouped} km`;
}
