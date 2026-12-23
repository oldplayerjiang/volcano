/**
 * 岩浆工厂 · 构造×地壳×岩石成因推理机
 * 依据 GVP 构造背景、地壳厚度与主要岩石，给出教学性成因推断。
 * 所有推断均为教学模型，非实测岩浆成分或喷发预警，界面须明确标注。
 */

/** 岩石 → 二氧化硅倾向、黏度、含气量与典型喷发风格 */
const ROCK_MODEL = {
  'Basalt / Picro-Basalt': { silica: '低（~45–52%）', viscosity: '低', gas: '低', style: '溢流 · 夏威夷式', landform: '盾状火山 / 熔岩流', sio2: 48 },
  'Andesite / Basaltic Andesite': { silica: '中（~53–63%）', viscosity: '中高', gas: '中高', style: '普林尼式 · 斯特龙博利式', landform: '成层火山', sio2: 58 },
  'Dacite': { silica: '中高（~63–70%）', viscosity: '高', gas: '高', style: '爆发式 · 火山碎屑流', landform: '熔岩穹丘 / 成层火山', sio2: 66 },
  'Rhyolite': { silica: '高（>70%）', viscosity: '极高', gas: '极高', style: '剧烈爆发 · 破火山口', landform: '破火山口 / 熔岩穹丘', sio2: 73 },
  'Trachybasalt / Tephrite Basanite': { silica: '低–中，富碱', viscosity: '低–中', gas: '中', style: '溢流与斯特龙博利式交替', landform: '盾状火山 / 火山锥', sio2: 49 },
  'Trachyte / Trachydacite': { silica: '中高，富碱', viscosity: '高', gas: '高', style: '爆发式 · 熔岩穹丘', landform: '成层火山 / 穹丘', sio2: 64 },
  'Phonolite / Tephrite': { silica: '中，强富碱', viscosity: '中高', gas: '中高', style: '爆发式', landform: '火山锥 / 破火山口', sio2: 56 },
  'Basaltic Trachyandesite': { silica: '中，富碱', viscosity: '中', gas: '中', style: '溢流与爆发交替', landform: '成层火山', sio2: 55 },
  'Trachyandesite / Basaltic Trachyandesite': { silica: '中，富碱', viscosity: '中', gas: '中', style: '溢流与爆发交替', landform: '成层火山', sio2: 55 },
  'Foidite': { silica: '低，强不饱和富碱', viscosity: '低', gas: '低–中', style: '溢流 · 熔岩湖与火山锥', landform: '盾状火山 / 熔岩湖', sio2: 42 },
  'Phonolite': { silica: '中，富碱', viscosity: '高', gas: '中高', style: '爆发式 · 熔岩穹丘', landform: '成层火山 / 穹丘', sio2: 57 },
  'Phono-tephrite / Tephri-phonolite': { silica: '中，富碱', viscosity: '中高', gas: '中高', style: '爆发式', landform: '火山锥 / 成层火山', sio2: 53 }
};

/** 构造背景 → 岩浆生成机制 */
const TECTONIC_MODEL = {
  'Subduction zone': {
    process: '俯冲板片脱水熔融上覆地幔楔，并受地壳混染与结晶分异',
    path: '玄武岩质母岩浆 → 地壳储库分异 → 安山岩 / 英安岩',
    hazard: '爆发式为主，易生成火山碎屑流与 Lahar'
  },
  'Rift zone': {
    process: '岩石圈拉张减压熔融，软流圈物质上涌',
    path: '减压熔融 → 碱性玄武岩 / 粗面玄武岩，少量分异为粗面岩',
    hazard: '溢流为主，裂隙式喷发与熔岩湖常见'
  },
  'Intraplate': {
    process: '热点或板内应力引发深部熔融，穿过厚地壳时发生分异',
    path: '热点玄武岩 → 碱性系列或双峰式（玄武岩–流纹岩）',
    hazard: '多为溢流，局部可形成大规模盾状火山'
  }
};

const CRUST_MODEL = {
  '> 25 km': { key: 'thick', label: '厚地壳 · 大陆型（>25 km）', note: '岩浆在深部地壳储库停留更久，分异与地壳混染更显著，硅含量倾向升高' },
  '< 15 km': { key: 'thin', label: '薄地壳 · 大洋型（<15 km）', note: '岩浆上升路径短，分异有限，更常以低黏度玄武岩直接喷出' },
  '15-25 km': { key: 'intermediate', label: '过渡型地壳（15–25 km）', note: '分异程度介于大洋与大陆之间，可出现中性至碱性岩系' },
  unknown: { key: 'unknown', label: '地壳厚度未明', note: '仅据构造背景与岩石类型作教学推断' }
};

/** 解析 GVP 构造背景字符串 */
export function parseTectonic(ts) {
  if (!ts) return { setting: 'unknown', crust: CRUST_MODEL.unknown };
  const setting = /Subduction/i.test(ts) ? 'Subduction zone'
    : /Rift/i.test(ts) ? 'Rift zone'
    : /Intraplate/i.test(ts) ? 'Intraplate' : 'unknown';
  const crustKey = />\s*25/i.test(ts) ? '> 25 km'
    : /<\s*15/i.test(ts) ? '< 15 km'
    : /15\s*[-–]\s*25/i.test(ts) ? '15-25 km' : 'unknown';
  return { setting, crust: CRUST_MODEL[crustKey] || CRUST_MODEL.unknown };
}

/** 为单座火山生成岩浆指纹（教学推断） */
export function magmaFingerprint(v) {
  if (!v) return null;
  const { setting, crust } = parseTectonic(v.ts);
  const rock = ROCK_MODEL[v.rock] || {
    silica: '未给出', viscosity: '未给出', gas: '未给出',
    style: '需结合现场监测判断', landform: '—', sio2: 55
  };
  const tect = TECTONIC_MODEL[setting] || {
    process: '构造背景未明确，成因需结合区域地质资料判断',
    path: '—', hazard: '—'
  };
  // 地壳厚度对黏度的教学性修正（厚地壳促进分异 → 硅含量升高）
  const boost = crust.key === 'thick' ? 5 : crust.key === 'thin' ? -4 : 0;
  const inferredSio2 = Math.max(42, Math.min(78, (rock.sio2 || 55) + boost));
  return {
    volcanoId: v.id,
    setting,
    settingLabel: setting === 'Subduction zone' ? '俯冲带' : setting === 'Rift zone' ? '裂谷带' : setting === 'Intraplate' ? '板内 / 热点' : '未明确',
    crust,
    rock: v.rock || '未知',
    silica: rock.silica,
    viscosity: rock.viscosity,
    gas: rock.gas,
    style: rock.style,
    landform: rock.landform,
    process: tect.process,
    path: tect.path,
    hazard: tect.hazard,
    inferredSio2,
    disclaimer: '教学性成因推断，非实测岩浆成分或喷发预警'
  };
}

/** 统计全球成因组合（供科学实验室矩阵/节点高亮） */
export function petrogenesisGroups(list) {
  const groups = new Map();
  for (const v of list || []) {
    const fp = magmaFingerprint(v);
    const key = fp.setting + '|' + fp.crust.key;
    if (!groups.has(key)) groups.set(key, { key, setting: fp.setting, settingLabel: fp.settingLabel, crust: fp.crust, ids: [], rocks: new Map() });
    const g = groups.get(key);
    g.ids.push(v.id);
    const r = v.rock || '未知';
    g.rocks.set(r, (g.rocks.get(r) || 0) + 1);
  }
  return [...groups.values()].sort((a, b) => b.ids.length - a.ids.length).map((g) => ({
    ...g,
    count: g.ids.length,
    topRocks: [...g.rocks.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([name, n]) => ({ name, n }))
  }));
}
