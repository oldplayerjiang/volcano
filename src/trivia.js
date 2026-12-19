/** @typedef {{ id: string, text: string, category: string, source: string }} TriviaItem */

const SOURCE = Object.freeze({
  usgs: 'USGS Volcano Hazards Program（https://www.usgs.gov/programs/VHP）',
  usgsHazards: 'USGS Understanding Volcano Hazards（https://pubs.usgs.gov/gip/hazards/）',
  usgsDynamicEarth: 'USGS This Dynamic Earth（https://pubs.usgs.gov/gip/dynamic/dynamic.html）',
  gvp: 'Smithsonian Institution, Global Volcanism Program（https://volcano.si.edu/）',
  nasa: 'NASA Solar System Exploration（https://science.nasa.gov/solar-system/）',
  nasaEO: 'NASA Earth Observatory（https://earthobservatory.nasa.gov/）',
  noaa: 'NOAA Ocean Exploration（https://oceanexplorer.noaa.gov/）',
  britannica: 'Encyclopaedia Britannica — Volcano（https://www.britannica.com/science/volcano）'
});

const ITEMS = [
  // 喷发机制
  { id: 'T001', text: '岩浆并不是地心一整片液态海洋；它通常是岩石小比例部分熔融后形成的熔体、晶体与气泡混合物。', category: '喷发机制', source: SOURCE.usgsDynamicEarth },
  { id: 'T002', text: '岩浆能向上运移，主要因为整体密度低于周围岩石；挥发分和构造裂隙也会帮助它穿过地壳。', category: '喷发机制', source: SOURCE.usgsDynamicEarth },
  { id: 'T003', text: '岩浆上升时压力降低，溶解的气体会出泡；气泡膨胀并把岩浆碎裂，是许多爆炸式喷发的关键。', category: '喷发机制', source: SOURCE.usgs },
  { id: 'T004', text: '玄武质岩浆 SiO2 较低、黏度较小，气体较易逸出，常形成流动性熔岩流；流纹质岩浆通常更黏稠。', category: '喷发机制', source: SOURCE.usgs },
  { id: 'T005', text: '岩浆与水接触可发生蒸汽岩浆喷发，把岩浆碎成细灰，并形成低矮的碎屑环或低平火山口。', category: '喷发机制', source: SOURCE.usgsHazards },
  { id: 'T006', text: '破火山口不只是“炸出来的大坑”；多数大型破火山口与岩浆房排空后上覆岩层塌陷有关。', category: '喷发机制', source: SOURCE.usgs },
  { id: 'T007', text: '火山碎屑流由热气体、火山灰和岩块组成，沿坡向下运动；它和熔岩流是两种不同的现象。', category: '喷发机制', source: SOURCE.usgsHazards },
  { id: 'T008', text: '喷发柱能升到高空，是因为它不断卷入周围空气而获得浮力，不只是靠初始喷出速度。', category: '喷发机制', source: SOURCE.usgs },
  { id: 'T009', text: '同一座火山在一次喷发中可能先表现为溢流式、随后转为爆炸式，取决于岩浆成分、气体含量和通道状态。', category: '喷发机制', source: SOURCE.usgs },
  { id: 'T010', text: '火山闪电来自灰柱内颗粒碰撞造成的电荷分离，是喷发现象，并不等同于普通雷暴云放电。', category: '喷发机制', source: SOURCE.usgs },

  // 地球化学
  { id: 'T011', text: '按 SiO2 含量由少到多，常见火山岩大致排成玄武岩—安山岩—英安岩—流纹岩序列，通常越富硅越黏稠。', category: '地球化学', source: SOURCE.usgs },
  { id: 'T012', text: '火山气体以水蒸气为主，也常含 CO2、SO2、H2S 和卤素；比例会随岩浆类型、温度与深度变化。', category: '地球化学', source: SOURCE.usgs },
  { id: 'T013', text: 'CO2 往往在较深、压力较高时就从岩浆中出溶，而 H2O 常在更浅处才大量析出。', category: '地球化学', source: SOURCE.usgs },
  { id: 'T014', text: '含硫气体进入大气后可转化为硫酸盐气溶胶，反射部分太阳辐射，从而影响地气系统的辐射平衡。', category: '地球化学', source: SOURCE.nasaEO },
  { id: 'T015', text: '熔体包裹体是晶体中封闭的微小岩浆样本，能保存喷发前的熔体成分与挥发分线索。', category: '地球化学', source: SOURCE.gvp },
  { id: 'T016', text: '捕虏体是岩浆带上来的深部岩石碎片，像“天然探针”，可让研究者间接认识地幔或深部地壳。', category: '地球化学', source: SOURCE.usgsDynamicEarth },
  { id: 'T017', text: 'Sr、Nd、Pb 等同位素比值常用于判别岩浆来源，及岩浆在上升过程中是否受到地壳物质混染。', category: '地球化学', source: SOURCE.usgsDynamicEarth },
  { id: 'T018', text: '结晶分异会改变剩余岩浆成分：早期矿物析出后，残余熔体可能更富硅并富集挥发分。', category: '地球化学', source: SOURCE.usgs },
  { id: 'T019', text: '不同成分的岩浆混合可能改变黏度与气体行为，也会在岩石中留下斑晶、条带等混合痕迹。', category: '地球化学', source: SOURCE.usgs },
  { id: 'T020', text: '氧逸度会影响铁、硫等元素的价态，进而改变气体种类与矿物组合，是岩浆化学的重要参数。', category: '地球化学', source: SOURCE.britannica },

  // 历史事件
  { id: 'T021', text: '公元 79 年维苏威火山喷发掩埋了庞贝和赫库兰尼姆，是古典时期被详细记录的火山灾害之一。', category: '历史事件', source: SOURCE.gvp },
  { id: 'T022', text: '1815 年坦博拉火山喷发后，1816 年北半球多地夏季偏冷，因而被称为“无夏之年”。', category: '历史事件', source: SOURCE.gvp },
  { id: 'T023', text: '1883 年喀拉喀托火山喷发并引发海啸，远距离观测站还记录到气压波。', category: '历史事件', source: SOURCE.gvp },
  { id: 'T024', text: '1912 年阿拉斯加诺瓦鲁普塔喷发形成“万烟谷”，是 20 世纪规模最大的火山喷发之一。', category: '历史事件', source: SOURCE.gvp },
  { id: 'T025', text: '1963 年冰岛叙尔特塞岛从海底喷发中开始形成，此后成为研究新生火山岛的长期样地。', category: '历史事件', source: SOURCE.gvp },
  { id: 'T026', text: '1980 年圣海伦斯火山发生侧向爆发，山体滑坡、侧向爆发与火山碎屑流显著重塑了山坡。', category: '历史事件', source: SOURCE.usgs },
  { id: 'T027', text: '1985 年哥伦比亚内瓦多·德·鲁伊斯火山的火山泥流沿谷地奔袭，造成严重人员伤亡。', category: '历史事件', source: SOURCE.usgsHazards },
  { id: 'T028', text: '1991 年菲律宾皮纳图博喷发把硫酸盐气溶胶送入平流层，全球平均气温在其后约一两年内略有下降。', category: '历史事件', source: SOURCE.nasaEO },
  { id: 'T029', text: '2010 年冰岛艾雅法拉火山灰影响欧洲航空运行，显示火山灰对喷气发动机和航空调度的影响。', category: '历史事件', source: SOURCE.gvp },
  { id: 'T030', text: '2018 年基拉韦厄火山在东裂谷带喷发，同时峰顶岩浆系统排空，引起破火山口区域塌陷。', category: '历史事件', source: SOURCE.usgs },

  // 行星火山
  { id: 'T031', text: '火星奥林匹斯山高约 22 公里，是太阳系中已知最高的火山。', category: '行星火山', source: SOURCE.nasa },
  { id: 'T032', text: '火星塔尔西斯地区的多座巨型盾状火山，说明那里曾长期、反复喷出流动性强的玄武岩。', category: '行星火山', source: SOURCE.nasa },
  { id: 'T033', text: '月海不是水体，而是远古玄武岩熔岩填充大型盆地后形成的暗色平原。', category: '行星火山', source: SOURCE.nasa },
  { id: 'T034', text: '阿波罗样品显示，许多月海玄武岩形成于约 31 亿至 38 亿年前。', category: '行星火山', source: SOURCE.nasa },
  { id: 'T035', text: '金星表面大面积被火山平原与熔岩流覆盖，雷达测绘揭示出众多火山构造。', category: '行星火山', source: SOURCE.nasa },
  { id: 'T036', text: '木卫一是太阳系中已知火山活动最频繁的天体，潮汐加热为其岩浆活动提供能量。', category: '行星火山', source: SOURCE.nasa },
  { id: 'T037', text: '土卫二南极裂缝喷出的羽流含水汽和冰粒，提示其冰壳下存在海洋与热活动。', category: '行星火山', source: SOURCE.nasa },
  { id: 'T038', text: '旅行者 2 号曾在海卫一观测到氮气喷泉，这是低温火山活动的一种表现。', category: '行星火山', source: SOURCE.nasa },
  { id: 'T039', text: '谷神星上的阿胡纳山被认为可能与冰岩浆上涌有关，是矮行星上的冰火山候选地貌。', category: '行星火山', source: SOURCE.nasa },
  { id: 'T040', text: '地球是目前已知唯一具有板块构造，并且火山活动与板块边界密切耦合的行星。', category: '行星火山', source: SOURCE.usgsDynamicEarth },

  // 观测技术
  { id: 'T041', text: '地震仪可记录岩浆运移引起的震群和火山颤动，是监测火山状态的基础手段。', category: '观测技术', source: SOURCE.usgs },
  { id: 'T042', text: 'GNSS/GPS 能测出厘米乃至毫米级地表位移，帮助判断岩浆是否在浅部聚集。', category: '观测技术', source: SOURCE.usgs },
  { id: 'T043', text: 'InSAR 卫星雷达通过比较不同时相的相位来绘制地表形变，且基本不受云层遮挡影响。', category: '观测技术', source: SOURCE.nasaEO },
  { id: 'T044', text: '卫星紫外光谱仪可追踪 SO2 柱，热红外传感器则能发现地表热异常。', category: '观测技术', source: SOURCE.nasaEO },
  { id: 'T045', text: '倾斜仪记录火山坡面的微小角度变化，常比肉眼观察更早发现山体鼓胀。', category: '观测技术', source: SOURCE.usgs },
  { id: 'T046', text: '钻孔应变仪测量岩体微小伸缩，对深部压力变化较为敏感。', category: '观测技术', source: SOURCE.usgs },
  { id: 'T047', text: '地面 DOAS 利用光谱测量火山气体，可用于估算 SO2 排放通量。', category: '观测技术', source: SOURCE.usgs },
  { id: 'T048', text: '次声阵列能远距离记录爆炸产生的低频声波，可补充地震与卫星观测。', category: '观测技术', source: SOURCE.usgs },
  { id: 'T049', text: '激光雷达与摄影测量可生成高精度地形，用于比较喷发前后的体积变化。', category: '观测技术', source: SOURCE.nasaEO },
  { id: 'T050', text: '火山灰云通常结合卫星、雷达和气象模型追踪，以支持落灰评估与航空运行决策。', category: '观测技术', source: SOURCE.usgsHazards },

  // 火山类型
  { id: 'T051', text: '盾状火山由低黏度玄武岩反复铺展形成，坡度平缓，夏威夷群岛是典型代表。', category: '火山类型', source: SOURCE.usgs },
  { id: 'T052', text: '层状火山由熔岩与火山碎屑交替堆积，常呈陡峭锥形，多与俯冲带环境有关。', category: '火山类型', source: SOURCE.usgs },
  { id: 'T053', text: '火山渣锥由喷出的火山渣围绕喷口堆积而成，通常规模较小、形成时间较短。', category: '火山类型', source: SOURCE.usgs },
  { id: 'T054', text: '熔岩穹丘由高黏度岩浆在喷口缓慢挤出并堆叠而成，其边缘崩落可产生碎屑流。', category: '火山类型', source: SOURCE.usgsHazards },
  { id: 'T055', text: '破火山口是岩浆房排空后形成的大型塌陷凹地，直径常以公里计。', category: '火山类型', source: SOURCE.usgs },
  { id: 'T056', text: '裂隙式喷发指岩浆沿地壳裂缝排出，冰岛与夏威夷都可见到这种形式。', category: '火山类型', source: SOURCE.usgs },
  { id: 'T057', text: '低平火山口（maar）多由岩浆与水相互作用形成，边缘是低矮的碎屑环。', category: '火山类型', source: SOURCE.usgsHazards },
  { id: 'T058', text: '冰下火山在冰川下喷发可形成平顶桌状火山（tuya），冰岛留有典型地貌。', category: '火山类型', source: SOURCE.gvp },
  { id: 'T059', text: '海山是海底火山，顶部若被海浪削平，则称为平顶海山（guyot）。', category: '火山类型', source: SOURCE.noaa },
  { id: 'T060', text: '泥火山喷出泥、水和气体而非岩浆，常与沉积盆地中的流体通道有关。', category: '火山类型', source: SOURCE.britannica },

  // 火山产物
  { id: 'T061', text: '地下流动的熔融物质称为岩浆，喷出地表后通常改称为熔岩。', category: '火山产物', source: SOURCE.usgs },
  { id: 'T062', text: '浮石富含气泡、密度较低，有些能浮在水面；气泡是喷发时膨胀后被“冻结”的结构。', category: '火山产物', source: SOURCE.usgs },
  { id: 'T063', text: '火山渣与浮石相似，但气泡通常更大、颜色更深，常见于玄武岩质火山渣锥。', category: '火山产物', source: SOURCE.usgs },
  { id: 'T064', text: '黑曜石是熔岩快速冷却形成的天然玻璃，因来不及结晶而常具贝壳状断口。', category: '火山产物', source: SOURCE.britannica },
  { id: 'T065', text: '火山碎屑按粒径常分为火山灰（小于 2 毫米）、火山砾（2–64 毫米）和火山弹或火山块（大于 64 毫米）。', category: '火山产物', source: SOURCE.usgsHazards },
  { id: 'T066', text: '火山弹在空中飞行并旋转冷却，可形成纺锤形或表面开裂的“面包皮”外形。', category: '火山产物', source: SOURCE.usgsHazards },
  { id: 'T067', text: '凝灰岩由火山灰等碎屑压实、胶结而成，可保存喷发与沉积环境的信息。', category: '火山产物', source: SOURCE.usgs },
  { id: 'T068', text: '熔结凝灰岩（ignimbrite）多由火山碎屑密度流堆积并在高温下焊结形成。', category: '火山产物', source: SOURCE.usgs },
  { id: 'T069', text: '柱状节理是玄武岩冷却收缩产生的规则裂隙，常形成近似六边形的石柱。', category: '火山产物', source: SOURCE.usgs },
  { id: 'T070', text: '熔岩管是熔岩流表面凝固后，内部液态熔岩继续流动并排空所留下的通道。', category: '火山产物', source: SOURCE.usgs },

  // 海底火山
  { id: 'T071', text: '地球大部分岩浆活动发生在洋中脊，新的洋壳在那里不断生成。', category: '海底火山', source: SOURCE.usgsDynamicEarth },
  { id: 'T072', text: '洋中脊喷出的玄武岩遇到海水迅速冷却，常形成外貌似枕头的枕状熔岩。', category: '海底火山', source: SOURCE.noaa },
  { id: 'T073', text: '黑烟囱是海底热液喷口，热液携带金属离子，冷却后沉淀出深色硫化物颗粒。', category: '海底火山', source: SOURCE.noaa },
  { id: 'T074', text: '白烟囱通常温度较低，喷出物以浅色硅酸盐和硫化物颗粒为主。', category: '海底火山', source: SOURCE.noaa },
  { id: 'T075', text: '深海数百巴的压力会显著提高水的沸点，热液可在超过 300 摄氏度时仍保持液态。', category: '海底火山', source: SOURCE.noaa },
  { id: 'T076', text: '深海热液生态依靠化能合成微生物固定化学能，并不直接依赖阳光。', category: '海底火山', source: SOURCE.noaa },
  { id: 'T077', text: '夏威夷—皇帝海山链记录了太平洋板块越过热点后留下的火山岛与海山轨迹。', category: '海底火山', source: SOURCE.usgsDynamicEarth },
  { id: 'T078', text: '浅海火山喷发若堆积物高出海面，可形成新岛屿或使原有岛屿增长。', category: '海底火山', source: SOURCE.gvp },
  { id: 'T079', text: '海底火山体滑坡会扰动上覆水体，并可能引发海啸，是海底灾害研究的一部分。', category: '海底火山', source: SOURCE.noaa },
  { id: 'T080', text: '海底火山活动释放的铁、硅等元素会改变局部海水化学，并参与长期的海洋元素循环。', category: '海底火山', source: SOURCE.noaa }
];

export const TRIVIA = Object.freeze(ITEMS.map((item) => Object.freeze({ ...item })));

const MS_PER_DAY = 86_400_000;

function utcDayStart(value) {
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) return null;
    return Date.UTC(value.getUTCFullYear(), value.getUTCMonth(), value.getUTCDate());
  }
  if (typeof value === 'number' && Number.isFinite(value)) {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return null;
    return Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate());
  }
  if (typeof value === 'string') {
    const match = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(value.trim());
    if (!match) return null;
    const year = Number(match[1]);
    const month = Number(match[2]);
    const day = Number(match[3]);
    const date = new Date(Date.UTC(year, month - 1, day));
    const valid = date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
    return valid ? date.getTime() : null;
  }
  return null;
}

function toIdSet(excludeIds) {
  if (excludeIds == null) return new Set();
  if (typeof excludeIds === 'string') return new Set([excludeIds]);
  if (typeof excludeIds !== 'object' && typeof excludeIds !== 'function') return new Set();
  if (typeof excludeIds[Symbol.iterator] !== 'function') return new Set();
  return new Set(excludeIds);
}

/** 按 UTC 日历日确定当天条目；无效日期回退到第一条。 */
export function getDailyTrivia(date) {
  const day = utcDayStart(date);
  const index = day == null
    ? 0
    : ((Math.floor(day / MS_PER_DAY) % TRIVIA.length) + TRIVIA.length) % TRIVIA.length;
  return TRIVIA[index];
}

/** 从未被排除的条目中随机取一条；全部排除时返回 null。random 可注入以便复现。 */
export function getRandomTrivia(excludeIds, random = Math.random) {
  const excluded = toIdSet(excludeIds);
  const pool = TRIVIA.filter((item) => !excluded.has(item.id));
  if (pool.length === 0) return null;
  const raw = typeof random === 'function' ? random() : Math.random();
  const value = Number.isFinite(raw) ? Math.min(Math.max(raw, 0), 0.999_999_999_999) : 0;
  return pool[Math.floor(value * pool.length)];
}

/** 按分类精确匹配（忽略首尾空白）返回新数组；未知分类返回空数组。 */
export function getTriviaByCategory(category) {
  if (typeof category !== 'string') return [];
  const name = category.trim();
  if (!name) return [];
  return TRIVIA.filter((item) => item.category === name);
}
