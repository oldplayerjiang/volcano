/**
 * 将史密森尼 GVP（全球火山计划）原始 GeoJSON 转换为前端使用的精简数据。
 *
 * 输入：
 *   data/raw/gvp.json        —— GVP WFS 导出的全新世火山数据
 *   data/curated-zh.json     —— 著名火山的中文名称与简介
 *   data/names-zh/*.json     —— 其余火山的中文名称（按批次拆分）
 * 输出：
 *   public/data/volcanoes.json  —— 列表与标记使用的基础数据
 *   public/data/details.json    —— 按需加载的详情（地质摘要、照片、中文简介）
 *
 * 用法：npm run data
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { pinyin } from 'pinyin-pro';
import { ACTIVITY_CLASSES, tCountry, tEvidence, tRegion, tSubregion, tType, translateTectonic } from '../src/i18n.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const readJson = (p) => JSON.parse(fs.readFileSync(path.join(root, p), 'utf8'));
const writeJson = (p, data) => {
  const file = path.join(root, p);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(data), 'utf8');
  console.log(`写入 ${p}（${(fs.statSync(file).size / 1024).toFixed(0)} KB）`);
};

const raw = readJson('data/raw/gvp.json');
const curated = readJson('data/curated-zh.json');

// 合并 data/names-zh/ 下的所有批次
const namesDir = path.join(root, 'data/names-zh');
const namesZh = {};
const dupIds = [];
for (const file of fs.readdirSync(namesDir).filter((f) => f.endsWith('.json')).sort()) {
  const batch = readJson(`data/names-zh/${file}`);
  for (const [id, zh] of Object.entries(batch)) {
    if (namesZh[id] && namesZh[id] !== zh) dupIds.push(`${id}（${file}）`);
    namesZh[id] = zh;
  }
}
if (dupIds.length) console.warn('警告：names-zh 中存在重复且不一致的编号：', dupIds.join(', '));

const clean = (v) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim() : v);
const num = (v) => (v === null || v === undefined || v === '' ? null : Number(v));
const pinyinFor = (text) => {
  if (!text) return '';
  const full = pinyin(text, { toneType: 'none', type: 'array' }).join('');
  const initials = pinyin(text, { pattern: 'first', toneType: 'none', type: 'array' }).join('');
  return `${full} ${initials}`;
};

/** 英文数词 → 数字，用于“three eruptions”这类明确写出的次数 */
const WORD_NUMBERS = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, fifteen: 15, twenty: 20 };

/** 仅从 GVP 地质摘要中抽取明确写出的“N eruptions”，不做推测或补算 */
const parseEruptionCount = (summary) => {
  if (!summary) return null;
  // 先剔除“VEI 3-4 eruptions”这类强度区间，避免把上限误当作次数
  // 把 “VEI 3-4 eruptions” 折叠为 “eruptions”，保留次数词（如 three）与 eruptions 的关联
  const cleaned = summary.replace(/VEI\s+\d+\s*[-\u2013]\s*\d+\s+(eruptions?)/gi, '$1');
  const match = cleaned.match(/\b((?:more than|over|at least|about|approximately|roughly)\s+)?(\d{1,4}|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|fifteen|twenty)\s+(?:confirmed\s+|historical\s+|known\s+|recorded\s+)?eruptions\b/i);
  if (!match) return null;
  const count = WORD_NUMBERS[match[2].toLowerCase()] ?? Number(match[2]);
  if (!Number.isFinite(count) || count <= 0) return null;
  // 未带程度词时排除“1631 eruption”这类年份误判；年份也不应被当作次数
  if (!match[1] && count >= 1000 && count <= new Date().getFullYear()) return null;
  return { count, phrase: match[0].replace(/\s+/g, ' ').trim(), qualified: Boolean(match[1]) };
};

/** 为每座火山生成一句中文概述（依据 GVP 字段拼装） */
const buildOverview = (v, name) => {
  const sub = tSubregion(v.sr);
  const place =
    v.c === 'Undersea Features' ? sub || tRegion(v.r) : `${tCountry(v.c)}${sub ? `的${sub}` : ''}`;
  const type = v.t ? tType(v.t) : '火山';
  const el =
    v.el === null
      ? ''
      : v.el < 0
        ? `，山顶位于海平面以下 ${Math.abs(v.el)} 米`
        : `，海拔 ${v.el} 米`;
  const erupt =
    v.y === null
      ? '最近一次喷发的年代不明'
      : v.y < 0
        ? `最近一次喷发约在公元前 ${Math.abs(v.y)} 年`
        : `最近一次喷发在 ${v.y} 年`;
  const ev = v.ev ? `，${tEvidence(v.ev)}` : '';
  const tec = v.ts ? `构造背景为${translateTectonic(v.ts)}。` : '';
  return `${name}位于${place}，是一座${type}${el}。${erupt}${ev}。${tec}`;
};

const list = [];
const details = {};
const detailsCore = {};
const detailsSummary = {};

for (const f of raw.features) {
  const p = f.properties;
  const id = String(p.Volcano_Number);
  const [lon, lat] = f.geometry.coordinates;
  const cur = curated[id] || null;
  const zhName = cur?.zh || namesZh[id] || null;

  const v = {
    id,
    n: clean(p.Volcano_Name),
    zh: zhName,
    py: pinyinFor(zhName),
    c: clean(p.Country) || null,
    r: clean(p.Region) || null,
    sr: clean(p.Subregion) || null,
    la: num(p.Latitude ?? lat),
    lo: num(p.Longitude ?? lon),
    el: num(p.Elevation),
    y: num(p.Last_Eruption_Year),
    t: clean(p.Primary_Volcano_Type) || null,
    lf: clean(p.Volcanic_Landform) || null,
    ev: clean(p.Evidence_Category) || null,
    ts: clean(p.Tectonic_Setting) || null,
    rock: clean(p.Major_Rock_Type) || null,
    ft: Boolean(cur)
  };
  list.push(v);

  const summary = clean(p.Geological_Summary) || null;
  const eruption = parseEruptionCount(summary);
  const core = {
    p: p.Primary_Photo_Link || null,
    pc: clean(p.Primary_Photo_Caption) || null,
    pcr: clean(p.Primary_Photo_Credit) || null,
    d: cur ? cur.desc : null,
    tg: cur ? cur.tags || [] : [],
    o: buildOverview(v, zhName || v.n),
    hs: Boolean(summary),
    eruptionCount: eruption?.count ?? null,
    eruptionCountPhrase: eruption?.phrase ?? null,
    eruptionCountQualified: eruption?.qualified ?? false
  };
  detailsCore[id] = core;
  details[id] = { s: summary, ...core };
  if (summary) detailsSummary[id] = { s: summary };
}

const knownIds = new Set(list.map((v) => v.id));
const unknownCurated = Object.keys(curated).filter((id) => !knownIds.has(id));
if (unknownCurated.length) {
  console.warn('警告：curated-zh.json 中存在数据集中没有的火山编号：', unknownCurated.join(', '));
}
const unknownNames = Object.keys(namesZh).filter((id) => !knownIds.has(id));
if (unknownNames.length) {
  console.warn('警告：names-zh 中存在数据集中没有的火山编号：', unknownNames.join(', '));
}
const noZh = list.filter((v) => !v.zh).map((v) => `${v.id} ${v.n}`);
if (noZh.length) {
  console.warn(`警告：${noZh.length} 座火山缺少中文名：`, noZh.slice(0, 20).join(', '));
} else {
  console.log('全部火山均已有中文名');
}

list.sort((a, b) => (b.ft - a.ft) || ((b.y ?? -99999) - (a.y ?? -99999)));
writeJson('public/data/volcanoes.json', list);
writeJson('public/data/details.json', details);
writeJson('public/data/details-core.json', detailsCore);
writeJson('public/data/details-summary.json', detailsSummary);

const meta = {
  generatedAt: new Date().toISOString(),
  source: {
    name: 'Smithsonian Institution Global Volcanism Program（GVP）',
    nameZh: '史密森尼学会全球火山计划',
    dataset: 'Volcanoes of the World / Holocene Volcanoes',
    url: 'https://volcano.si.edu/',
    note: '本项目使用 GVP 公开数据；中文名称与精选简介由本项目整理。'
  },
  totals: {
    volcanoes: list.length,
    famous: list.filter((v) => v.ft).length,
    recent2000: list.filter((v) => v.y !== null && v.y >= 2000).length,
    withSummary: Object.keys(detailsSummary).length,
    withEruptionCount: Object.values(detailsCore).filter((d) => d.eruptionCount != null).length
  },
  definitions: [
    ['活动强度', '按最近一次喷发年份分区间展示，是时间分区，不是 VEI 或危险等级。'],
    ['VEI', '火山爆发指数；本项目只为公开史实中明确给出等级的著名事件标注。未标注不等于规模小。'],
    ['可解析喷发次数', '仅从 GVP 英文地质摘要中明确写出的“N eruptions”提取；带 about/over 等词时显示“约”。未做推断或补算。'],
    ['证据存疑', '保留 GVP 的 Evidence_Category 原文语义，不把存疑记录当作确认喷发。']
  ],
  caveats: [
    '数据不是实时喷发监测；当前活动请查阅 GVP 周报或当地火山观测机构。',
    '最近活动显示为当前年份且证据为 Eruption Observed 时，表示 GVP 当年有观测记录，不等同于实时持续喷发。',
    '小喷发、偏远地区与海底喷发存在漏报；1980 年后卫星与监测能力提升，记录数量上升部分来自观测能力变化。',
    '喷发日期常只精确到年；无年份或公元前年份会单独归类，不参与“2000 年以来”等统计。',
    '景点照片与视频为独立资料来源，详情中分别标注版权；不代表 GVP 官方影像。'
  ],
  visualLegend: {
    activityClasses: ACTIVITY_CLASSES.map(({ key, label, color }) => ({ key, label, color })),
    noData: '暂无数据 / 年代不明',
    unrated: '未分级',
    uncertain: '证据存疑'
  }
};
writeJson('public/data/meta.json', meta);

const stat = (label, fn) => console.log(`${label}: ${list.filter(fn).length}`);
console.log(`火山总数: ${list.length}，其中著名火山: ${list.filter((v) => v.ft).length}`);
stat('2000 年后喷发', (v) => v.y !== null && v.y >= 2000);
stat('1900–1999 年喷发', (v) => v.y !== null && v.y >= 1900 && v.y < 2000);
stat('公元 1–1899 年喷发', (v) => v.y !== null && v.y > 0 && v.y < 1900);
stat('年代不明/全新世', (v) => v.y === null || v.y <= 0);
stat('海底火山（海拔为负）', (v) => v.el !== null && v.el < 0);
stat('摘要含明确喷发次数', (v) => detailsCore[v.id]?.eruptionCount != null);
