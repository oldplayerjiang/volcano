/**
 * 字段中英文对照表。
 * 原始数据来自史密森尼全球火山计划（GVP），字段值为英文，这里做展示层翻译。
 * 存在主权争议或标注特殊的条目保留原文，不做翻译。
 */

export const TYPE_ZH = {
  Stratovolcano: '层状火山',
  'Stratovolcano(es)': '层状火山（群）',
  'Stratovolcano?': '层状火山（存疑）',
  'Volcanic field': '火山场',
  Shield: '盾状火山',
  'Shield(s)': '盾状火山（群）',
  'Shield(pyroclastic)': '盾状火山（火山碎屑质）',
  Caldera: '破火山口',
  'Caldera(s)': '破火山口（群）',
  Complex: '复合火山',
  Compound: '复合锥火山',
  'Fissure vent': '裂隙喷发口',
  'Fissure vent(s)': '裂隙喷发口（群）',
  'Pyroclastic cone': '火山碎屑锥',
  'Pyroclastic cone(s)': '火山碎屑锥（群）',
  'Lava dome': '熔岩穹丘',
  'Lava dome(s)': '熔岩穹丘（群）',
  Maar: '玛珥火山（低平火山口）',
  'Maar(s)': '玛珥火山（群）',
  'Crater rows': '火口列',
  'Tuff cone': '凝灰岩锥',
  'Tuff cone(s)': '凝灰岩锥（群）',
  'Tuff ring(s)': '凝灰岩环',
  Cone: '火山锥',
  'Lava cone': '熔岩锥',
  'Lava cone(es)': '熔岩锥（群）',
  'Explosion crater(s)': '爆炸火口（群）'
};

export const LANDFORM_ZH = {
  Composite: '复合型',
  Cluster: '簇状',
  Shield: '盾状',
  Caldera: '破火山口',
  'Minor (Basaltic)': '小型（玄武质）',
  Minor: '小型',
  'Minor (Silicic)': '小型（硅质）'
};

export const EVIDENCE_ZH = {
  'Eruption Observed': '有喷发观测记录',
  'Eruption Dated': '喷发年代已测定',
  'Evidence Credible': '证据可信',
  'Evidence Uncertain': '证据存疑',
  'Unrest / Holocene': '全新世（仅有扰动记录）'
};

const SETTING_ZH = {
  'Subduction zone': '俯冲带',
  'Rift zone': '裂谷带',
  Intraplate: '板内'
};
const CRUST_ZH = {
  'Continental crust (> 25 km)': '大陆地壳（>25 km）',
  'Oceanic crust (< 15 km)': '大洋地壳（<15 km）',
  'Intermediate crust (15-25 km)': '过渡型地壳（15–25 km）',
  'Crustal thickness unknown': '地壳厚度未知'
};

export function translateTectonic(value) {
  if (!value) return '未知';
  const [setting, crust] = value.split(' / ');
  const a = SETTING_ZH[setting] ?? setting;
  const b = crust ? CRUST_ZH[crust] ?? crust : null;
  return b ? `${a} · ${b}` : a;
}

export const ROCK_ZH = {
  'Andesite / Basaltic Andesite': '安山岩 / 玄武安山岩',
  'Basalt / Picro-Basalt': '玄武岩 / 苦橄玄武岩',
  Dacite: '英安岩',
  'Trachybasalt / Tephrite Basanite': '粗面玄武岩 / 碱玄岩',
  Rhyolite: '流纹岩',
  'No Data (checked)': '无数据',
  'Trachyte / Trachydacite': '粗面岩 / 粗面英安岩',
  'Trachyandesite / Basaltic Trachyandesite': '粗面安山岩 / 玄武粗面安山岩',
  Foidite: '副长石岩',
  Phonolite: '响岩',
  'Phono-tephrite / Tephri-phonolite': '响质碱玄岩 / 碱玄质响岩'
};

export const REGION_ZH = {
  'Northwestern Pacific Volcanic Regions': '西北太平洋火山区',
  'South America Volcanic Regions': '南美洲火山区',
  'North America Volcanic Regions': '北美洲火山区',
  'Eastern Africa Volcanic Regions': '东非火山区',
  'Middle America-Caribbean Volcanic Regions': '中美洲—加勒比火山区',
  'Sunda-Banda Volcanic Regions': '巽他—班达火山区',
  'Western Pacific Volcanic Regions': '西太平洋火山区',
  'Southwestern Pacific Volcanic Regions': '西南太平洋火山区',
  'Atlantic Ocean Volcanic Regions': '大西洋火山区',
  'Tonga-Kermadec Volcanic Regions': '汤加—克马德克火山区',
  'Eastern Pacific Volcanic Regions': '东太平洋火山区',
  'Antarctic-Scotia Volcanic Regions': '南极—斯科舍火山区',
  'Arabia-Central Asia Volcanic Regions': '阿拉伯—中亚火山区',
  'European Volcanic Regions': '欧洲火山区',
  'Northern Africa Volcanic Regions': '北非火山区',
  'Southern Pacific Volcanic Regions': '南太平洋火山区',
  'Eastern Asia Volcanic Regions': '东亚火山区',
  'Somalian-Antarctic Volcanic Regions': '索马里—南极火山区',
  'Eastern Australia Volcanic Regions': '澳大利亚东部火山区'
};

export const SUBREGION_ZH = {
  'Aeolian Volcanic Arc': '伊奥利亚火山弧',
  'Afar Rift Volcanic Province': '阿法尔裂谷火山区',
  'Alaska Peninsula Volcanic Arc': '阿拉斯加半岛火山弧',
  'Albertine Rift Volcanic Province': '阿尔伯丁裂谷火山区',
  'Aleutian Ridge Volcanic Arc': '阿留申海岭火山弧',
  'Amsterdam-St. Paul Hotspot Volcano Group': '阿姆斯特丹-圣保罗热点火山群',
  'Andaman Volcanic Province': '安达曼火山区',
  'Antarctic Peninsula Volcanic Province': '南极半岛火山区',
  'Arctic Ridge Volcanic Province': '北极海岭火山区',
  'Austral Andean Volcanic Arc': '奥斯特拉尔安第斯火山弧',
  'Austral-Cook Hotspot Volcano Group': '奥斯特拉尔-库克热点火山群',
  'Azores-Terceira Rift Volcanic Province': '亚速尔-特塞拉裂谷火山区',
  'Baikal Rift Volcanic Province': '贝加尔裂谷火山区',
  'Balleny Hotspot Volcano Group': '巴勒尼热点火山群',
  'Basin and Range Volcanic Province': '盆岭火山区',
  'Bismarck Sea Volcanic Province': '俾斯麦海火山区',
  'Bismarck Volcanic Arc': '俾斯麦火山弧',
  'Bougainville Volcanic Arc': '布干维尔火山弧',
  'California Coast Ranges Volcano Group': '加利福尼亚海岸山脉火山群',
  'Canary Volcanic Province': '加那利火山区',
  'Cape Verde Hotspot Volcano Group': '佛得角热点火山群',
  'Caucasus Volcanic Province': '高加索火山区',
  'Central America Volcanic Arc': '中美洲火山弧',
  'Central Anatolian Volcanic Province': '中安纳托利亚火山区',
  'Central Andean Volcanic Arc': '中安第斯火山弧',
  'Central East Asia Volcanic Province': '中东亚火山区',
  'Central European Volcanic Province': '中欧火山区',
  'Central Kamchatka Volcanic Arc': '堪察加中部火山弧',
  'Central Mid-Atlantic Rift Volcanic Province': '中大西洋裂谷中部火山区',
  'Chiapanecan Volcanic Arc': '恰帕斯火山弧',
  'Crozet Hotspot Volcano Group': '克罗泽热点火山群',
  'East Central Sahara Volcanic Province': '撒哈拉中东部火山区',
  'Eastern Kamchatka Volcanic Arc': '堪察加东部火山弧',
  'Eastern Philippine Volcanic Arc': '菲律宾东部火山弧',
  'Fiji Volcanic Arc': '斐济火山弧',
  'Galapagos Hotspot Volcano Group': '加拉帕戈斯热点火山群',
  'Galapagos Rift Volcanic Province': '加拉帕戈斯裂谷火山区',
  'Garibaldi Volcanic Arc': '加里波第火山弧',
  'Gulf of California Rift Volcanic Province': '加利福尼亚湾裂谷火山区',
  'Halmahera Volcanic Arc': '哈马黑拉火山弧',
  'Hawaiian-Emperor Hotspot Volcano Group': '夏威夷-天皇热点火山群',
  'Hellenic Volcanic Arc': '希腊火山弧',
  'High Cascades Volcanic Arc': '高喀斯喀特火山弧',
  'High Lava Plains Volcanic Province': '高熔岩平原火山区',
  'Iceland Neovolcanic Rift Volcanic Province': '冰岛新火山裂谷火山区',
  'Inner Banda Volcanic Arc': '班达内弧火山弧',
  'Interior Western Canada Volcanic Province': '加拿大西部内陆火山区',
  'Italian Peninsula Volcanic Provinces': '意大利半岛火山区',
  'Izu Volcanic Arc': '伊豆火山弧',
  'Kenyan Rift Volcanic Province': '肯尼亚裂谷火山区',
  'Kerguelen Hotspot Volcano Group': '凯尔盖朗热点火山群',
  'Kuril Volcanic Arc': '千岛火山弧',
  'Lesser Antilles Volcanic Arc': '小安的列斯火山弧',
  'Luzon Volcanic Arc': '吕宋火山弧',
  'Madagascar-Comoros Volcanic Province': '马达加斯加-科摩罗火山区',
  'Madeira Hotspot Volcano Group': '马德拉热点火山群',
  'Main Ethiopian Rift Volcanic Province': '埃塞俄比亚主裂谷火山区',
  'Mariana Volcanic Arc': '马里亚纳火山弧',
  'Marion Hotspot Volcano Group': '马里恩热点火山群',
  'Mathematicians Ridge Volcanic Province': '数学家海岭火山区',
  'McMurdo Volcanic Province': '麦克默多火山区',
  'Middle Kermadec Volcanic Arc': '克马德克中段火山弧',
  'Mindanao Volcanic Province': '棉兰老火山区',
  'Nankai Volcanic Arc': '南海火山弧',
  'Negros-Sulu Volcanic Arc': '内格罗斯-苏禄火山弧',
  'Northeast Japan Volcanic Arc': '日本东北火山弧',
  'Northeast Lau Basin Volcano Group': '劳盆地东北火山群',
  'Northeast Pacific Rifts Volcanic Province': '东北太平洋裂谷火山区',
  'Northeastern Australia Volcanic Province': '澳大利亚东北部火山区',
  'Northern Alaska-Bering Sea Volcanic Province': '阿拉斯加北部-白令海火山区',
  'Northern Andean Volcanic Arc': '北安第斯火山弧',
  'Northern Arabia Volcanic Province': '阿拉伯北部火山区',
  'Northern Cordilleran Volcanic Province': '北科迪勒拉火山区',
  'Northern East Pacific Rise Volcanic Province': '东太平洋海隆北段火山区',
  'Northern Galapagos Volcanic Province': '加拉帕戈斯北部火山区',
  'Northern Kermadec Volcanic Arc': '克马德克北段火山弧',
  'Northern Tibetan Plateau Volcanic Province': '青藏高原北部火山区',
  'Ogasawara Volcanic Arc': '小笠原火山弧',
  'Pacific-Antarctic Ridge Volcanic Province': '太平洋-南极海岭火山区',
  'Pitcairn Hotspot Volcano Group': '皮特凯恩热点火山群',
  'Queen Charlotte Volcano Group': '夏洛特皇后火山群',
  'Red Sea Rift Volcanic Province': '红海裂谷火山区',
  'Reunion Hotspot Volcano Group': '留尼汪热点火山群',
  'Rukwa Rift Volcanic Province': '鲁夸裂谷火山区',
  'Ryukyu Volcanic Arc': '琉球火山弧',
  'Salas y Gómez Ridge Volcano Group': '萨拉斯-戈麦斯海岭火山群',
  'Samoan Hotspot Volcano Group': '萨摩亚热点火山群',
  'Sangihe Volcanic Arc': '桑义赫火山弧',
  'Sicily Volcanic Province': '西西里火山区',
  'Society Islands Hotspot Volcano Group': '社会群岛热点火山群',
  'Solomon Volcanic Province': '所罗门火山区',
  'South Sandwich Volcanic Arc': '南桑威奇火山弧',
  'South Shetlands Volcanic Arc': '南设得兰火山弧',
  'Southeast Asia Volcanic Province': '东南亚火山区',
  'Southeast Sahara Volcanic Province': '撒哈拉东南部火山区',
  'Southeastern Australia Volcanic Province': '澳大利亚东南部火山区',
  'Southern Andean Volcanic Arc': '南安第斯火山弧',
  'Southern Atlantic Volcano Group': '南大西洋火山群',
  'Southern East Pacific Rise Volcanic Province': '东太平洋海隆南段火山区',
  'Southern Kermadec Volcanic Arc': '克马德克南段火山弧',
  'Southwest Arabia Volcanic Province': '阿拉伯西南部火山区',
  'Sunda Volcanic Arc': '巽他火山弧',
  'Taupo Volcanic Arc': '陶波火山弧',
  'Tofua Volcanic Arc': '托富阿火山弧',
  'Trans-Mexican Volcanic Arc': '跨墨西哥火山弧',
  'Trobriand Volcanic Province': '特罗布里恩德火山区',
  'Vanuatu Volcanic Arc': '瓦努阿图火山弧',
  'West Central Sahara Volcanic Province': '撒哈拉中西部火山区',
  'Western Africa Volcanic Province': '西非火山区',
  'Western Anatolian Volcanic Province': '西安纳托利亚火山区',
  'Western Antarctica Volcanic Province': '西南极火山区',
  'Western Arabia Volcanic Province': '阿拉伯西部火山区',
  'Western European Volcanic Province': '西欧火山区',
  'Western North Island Volcanic Province': '北岛西部火山区',
  'Wrangell Volcanic Arc': '兰格尔火山弧',
  'Yellowstone-Snake River Hotspot Volcano Group': '黄石-蛇河热点火山群'
};

export const COUNTRY_ZH = {
  'United States': '美国',
  Japan: '日本',
  Indonesia: '印度尼西亚',
  Russia: '俄罗斯',
  Chile: '智利',
  Ethiopia: '埃塞俄比亚',
  'Papua New Guinea': '巴布亚新几内亚',
  Ecuador: '厄瓜多尔',
  Iceland: '冰岛',
  Mexico: '墨西哥',
  Canada: '加拿大',
  'New Zealand': '新西兰',
  Philippines: '菲律宾',
  Tonga: '汤加',
  Kenya: '肯尼亚',
  Antarctica: '南极洲',
  France: '法国',
  'Chile-Argentina': '智利—阿根廷',
  'Undersea Features': '海底地貌',
  'El Salvador': '萨尔瓦多',
  'United Kingdom': '英国',
  Argentina: '阿根廷',
  Italy: '意大利',
  Guatemala: '危地马拉',
  Nicaragua: '尼加拉瓜',
  Colombia: '哥伦比亚',
  Peru: '秘鲁',
  Portugal: '葡萄牙',
  Vanuatu: '瓦努阿图',
  Yemen: '也门',
  'Costa Rica': '哥斯达黎加',
  China: '中国',
  Spain: '西班牙',
  Turkiye: '土耳其',
  'Saudi Arabia': '沙特阿拉伯',
  'Solomon Islands': '所罗门群岛',
  'Chile-Bolivia': '智利—玻利维亚',
  Greece: '希腊',
  Tanzania: '坦桑尼亚',
  Dominica: '多米尼克',
  Eritrea: '厄立特里亚',
  Chad: '乍得',
  Sudan: '苏丹',
  Australia: '澳大利亚',
  Armenia: '亚美尼亚',
  'DR Congo': '刚果（金）',
  Cameroon: '喀麦隆',
  Algeria: '阿尔及利亚',
  Honduras: '洪都拉斯',
  Georgia: '格鲁吉亚',
  'Armenia-Azerbaijan': '亚美尼亚—阿塞拜疆',
  'Ethiopia-Eritrea': '埃塞俄比亚—厄立特里亚',
  Uganda: '乌干达',
  'Union of the Comoros': '科摩罗',
  'South Africa': '南非',
  Samoa: '萨摩亚',
  Fiji: '斐济',
  Vietnam: '越南',
  Mongolia: '蒙古',
  'South Korea': '韩国',
  'Saint Kitts and Nevis': '圣基茨和尼维斯',
  Grenada: '格林纳达',
  Norway: '挪威',
  'Cabo Verde': '佛得角',
  Germany: '德国',
  'Ethiopia-Djibouti': '埃塞俄比亚—吉布提',
  'Ethiopia-Eritrea-Djibouti': '埃塞俄比亚—厄立特里亚—吉布提',
  'Eritrea-Djibouti': '厄立特里亚—吉布提',
  Djibouti: '吉布提',
  'DR Congo-Rwanda': '刚果（金）—卢旺达',
  'Equatorial Guinea': '赤道几内亚',
  Niger: '尼日尔',
  'Syria-Jordan-Saudi Arabia': '叙利亚—约旦—沙特阿拉伯',
  Iran: '伊朗',
  India: '印度',
  'Burma (Myanmar)': '缅甸',
  'China-North Korea': '中国—朝鲜',
  'Mexico-Guatemala': '墨西哥—危地马拉',
  'Guatemala-El Salvador': '危地马拉—萨尔瓦多',
  Panama: '巴拿马',
  'Colombia-Ecuador': '哥伦比亚—厄瓜多尔',
  Bolivia: '玻利维亚',
  'Saint Lucia': '圣卢西亚',
  'Saint Vincent and the Grenadines': '圣文森特和格林纳丁斯',
  Netherlands: '荷兰'
};

export const tType = (v) => TYPE_ZH[v] ?? v ?? '未知';
export const tLandform = (v) => LANDFORM_ZH[v] ?? v ?? '未知';
export const tEvidence = (v) => EVIDENCE_ZH[v] ?? v ?? '未知';
export const tRock = (v) => ROCK_ZH[v] ?? v ?? '未知';
export const tRegion = (v) => REGION_ZH[v] ?? v ?? '未知';
export const tSubregion = (v) => (v ? SUBREGION_ZH[v] ?? v : '');
export const tCountry = (v) => COUNTRY_ZH[v] ?? v ?? '未知';

/** 最近喷发年份的显示文本 */
export function formatYear(y) {
  if (y === null || y === undefined) return '年代不明';
  // GVP 的 0 表示公元前后交界/年代不明，公历无公元 0 年
  if (y === 0) return '年代不明（公元前后）';
  if (y < 0) return `公元前 ${Math.abs(y)} 年`;
  return `${y} 年`;
}

/** 最近活动年份：当前年份且为观测证据时，避免被误读为实时喷发 */
export function formatActivityYear(v) {
  if (!v) return formatYear(null);
  const currentYear = new Date().getFullYear();
  const base = formatYear(v.y);
  if (v.y >= currentYear && v.ev === 'Eruption Observed') return `${base} · 有观测记录`;
  return base;
}

/** 活动性分级，用于标记配色与图例 */
export const ACTIVITY_CLASSES = [
  { key: 'recent', label: '2000 年后喷发', color: '#ff3d2e' },
  { key: 'c20', label: '1900–1999 年喷发', color: '#ff8a1f' },
  { key: 'historic', label: '公元 1–1899 年喷发', color: '#ffc83d' },
  { key: 'holocene', label: '全新世 / 年代不明', color: '#fff1c2' }
];

export function activityClass(y) {
  if (y !== null && y !== undefined) {
    if (y >= 2000) return ACTIVITY_CLASSES[0];
    if (y >= 1900) return ACTIVITY_CLASSES[1];
    if (y > 0) return ACTIVITY_CLASSES[2];
  }
  return ACTIVITY_CLASSES[3];
}

export const ELEVATION_BANDS = [
  { key: 'submarine', label: '海底火山', test: (el) => el < 0 },
  { key: 'low', label: '海拔 < 1000 米', test: (el) => el >= 0 && el < 1000 },
  { key: 'mid', label: '海拔 1000–3000 米', test: (el) => el >= 1000 && el < 3000 },
  { key: 'high', label: '海拔 ≥ 3000 米', test: (el) => el >= 3000 }
];

export function elevationBand(el) {
  if (typeof el !== 'number' || !Number.isFinite(el)) return null;
  return ELEVATION_BANDS.find((band) => band.test(el)) || null;
}

/** VEI 只标注公开史实中明确给出的等级 */
export function tVei(vei) {
  if (!Number.isFinite(vei)) return '未分级';
  if (vei >= 8) return 'VEI 8 · 行星级超级火山事件';
  if (vei === 7) return 'VEI 7 · 超巨型破火山口崩塌';
  if (vei === 6) return 'VEI 6 · 巨型平流层喷发';
  if (vei === 5) return 'VEI 5 · 特大普林尼式喷发';
  if (vei === 4) return 'VEI 4 · 灾难性普林尼喷发';
  return `VEI ${vei}`;
}

/** 时间轴观察窗口：只改变显隐口径，不改变原始喷发年份 */
export const TIME_WINDOWS = [
  { key: 'cumulative', label: '累计至今', hint: '显示截至所选年份已有记录的火山' },
  { key: 'rolling5', label: '滚动 5 年', hint: '显示所选年份及此前 4 年有喷发记录的火山' },
  { key: 'decade', label: '完整十年', hint: '显示所选年份所在十年内有喷发记录的火山' },
  { key: 'single', label: '单一年份', hint: '仅显示该年份有喷发记录的火山' }
];

/** 火山标记的视觉编码模式：颜色与尺寸只表达字段，不表达危险等级 */
export const ENCODING_MODES = [
  { key: 'activity', label: '活动年代', hint: '颜色与大小对应最近喷发年份区间' },
  { key: 'evidence', label: '证据等级', hint: '颜色区分 GVP 活动证据类别' },
  { key: 'type', label: '火山类型', hint: '颜色区分主要火山类型，大小保持一致' }
];

export const LAYER_MODES = [
  { key: 'all', label: '全部火山', hint: '显示筛选结果中的全部火山' },
  { key: 'famous', label: '著名火山', hint: '只显示精选著名火山' },
  { key: 'active', label: '2000 年后', hint: '只显示 2000 年以后有喷发记录的火山' }
];

export const DATA_TERMS = {
  noData: '暂无数据',
  unrated: '未分级',
  uncertain: '证据存疑',
  notRealtime: '非实时数据',
  source: '数据来源',
  caveat: '已知偏差'
};

/** 时间窗口文案 */
export function tTimeWindow(key) {
  return TIME_WINDOWS.find((w) => w.key === key)?.label || TIME_WINDOWS[0].label;
}

/** 经纬度显示 */
export function formatCoords(lat, lon) {
  const ns = lat >= 0 ? 'N' : 'S';
  const ew = lon >= 0 ? 'E' : 'W';
  return `${Math.abs(lat).toFixed(3)}°${ns}，${Math.abs(lon).toFixed(3)}°${ew}`;
}

/** 海拔显示（负值为海底火山） */
export function formatElevation(el) {
  if (el === null || el === undefined) return '未知';
  if (el < 0) return `海平面以下 ${Math.abs(el)} 米`;
  return `${el} 米`;
}
