import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { amapUrl, haversineKm, wgs84ToGcj02 } from '../src/coords.js';
import { GLOSSARY, SHORTCUTS } from '../src/glossary.js';
import { activityClass, formatYear, tEvidence, tType, tVei } from '../src/i18n.js';
import { addVisited, emptyPassport, evaluateBadges, loadPassport, markBadges, passportStats, savePassport } from '../src/passport.js';
import { buildQuiz } from '../src/quiz.js';
import { ARCHIVES, MYSTERIES, getArchive, getDailyMystery } from '../src/narrative.js';
import { TRIVIA, getDailyTrivia, getRandomTrivia } from '../src/trivia.js';
import { activityScore, formatDistance, regionPulse, similarVolcanoes } from '../src/metrics.js';
import { GAME_CONFIG, BEST_KEY, circleRectHit, createGameState, difficultyAt, loadBest, saveBest, stepGame } from '../src/game.js';
import { CHRONICLE_EVENTS, Chronicle } from '../src/chronicle.js';
import { magmaFingerprint, petrogenesisGroups, parseTectonic } from '../src/petrology.js';
import { buildThemes, THEME_DEFS } from '../src/themes.js';
import { isSpecimenId, SPECIMEN_IDS } from '../src/specimenRenderer.js';
import { SIM, createSimState, stepSim, applyAction, siteAt, alertLevel } from '../src/commandSim.js';

describe('坐标工具', () => {
  it('同一点距离为零', () => {
    expect(haversineKm(18, 125, 18, 125)).toBe(0);
  });

  it('赤道 1 度经度约 111 公里', () => {
    expect(haversineKm(0, 0, 0, 1)).toBeCloseTo(111.19, 1);
  });

  it('距离计算不因经度跨越 180 度而放大', () => {
    expect(haversineKm(0, 179, 0, -179)).toBeCloseTo(222.39, 1);
  });

  it('境外坐标不做 GCJ-02 偏移', () => {
    expect(wgs84ToGcj02(-122.4, 37.8)).toEqual({ lon: -122.4, lat: 37.8 });
  });

  it('境内坐标产生偏移并生成高德链接', () => {
    const p = wgs84ToGcj02(116.4, 39.9);
    expect(p.lon).toBeGreaterThan(116.4);
    expect(amapUrl(39.9, 116.4, '测试火山')).toContain('uri.amap.com/marker');
  });
});

describe('知识词典', () => {
  it('术语与快捷键均有内容且无重复', () => {
    expect(GLOSSARY.length).toBeGreaterThan(5);
    expect(new Set(GLOSSARY.map((x) => x.term)).size).toBe(GLOSSARY.length);
    expect(GLOSSARY.every((x) => x.en && x.text)).toBe(true);
    expect(SHORTCUTS.some(([key]) => key === '/')).toBe(true);
    expect(SHORTCUTS.some(([key]) => key === '?')).toBe(true);
  });
});

describe('展示层格式化', () => {
  it('年份与活动分级', () => {
    expect(formatYear(null)).toBe('年代不明');
    expect(formatYear(-50)).toBe('公元前 50 年');
    expect(activityClass(2020).key).toBe('recent');
    expect(activityClass(1950).key).toBe('c20');
    expect(activityClass(1000).key).toBe('historic');
    expect(activityClass(null).key).toBe('holocene');
  });

  it('字段翻译保留未知值', () => {
    expect(tType('Stratovolcano')).toBe('层状火山');
    expect(tEvidence('Eruption Observed')).toBe('有喷发观测记录');
    expect(tType('Unknown Type')).toBe('Unknown Type');
  });
});



describe('火山护照', () => {
  const list = JSON.parse(readFileSync(new URL('../public/data/volcanoes.json', import.meta.url), 'utf8'));

  it('本地记录在损坏或缺失时安全回退', () => {
    const store = { getItem: () => '{bad json', setItem: () => {} };
    expect(loadPassport(store)).toEqual(emptyPassport());
    expect(loadPassport({ getItem: () => null, setItem: () => {} })).toEqual(emptyPassport());
  });

  it('探索记录去重并能写入存储', () => {
    let p = addVisited(emptyPassport(), '211020');
    p = addVisited(p, '211020');
    expect(p.visited).toEqual(['211020']);
    let saved = null;
    savePassport(p, { getItem: () => null, setItem: (_k, v) => { saved = v; } });
    expect(JSON.parse(saved).visited).toEqual(['211020']);
  });

  it('统计与徽章按真实数据计算', () => {
    const p = { visited: ['211020'], quizBest: 4, badges: [] };
    const stats = passportStats(p, list);
    expect(stats.count).toBe(1);
    expect(stats.level).toBe(1);
    const badges = evaluateBadges(p, list);
    expect(badges.find((b) => b.id === 'first').unlocked).toBe(true);
    expect(badges.find((b) => b.id === 'quiz').unlocked).toBe(true);
    expect(badges.find((b) => b.id === 'ten').unlocked).toBe(false);
    const result = markBadges(p, list);
    expect(result.fresh.map((b) => b.id)).toContain('first');
    expect(markBadges(result.passport, list).fresh).toEqual([]);
  });
});

describe('火山侦探题生成', () => {
  const list = JSON.parse(readFileSync(new URL('../public/data/volcanoes.json', import.meta.url), 'utf8'));

  it('生成 5 题，每题 4 个不重复选项且包含答案', () => {
    const questions = buildQuiz(list, { count: 5, random: () => 0.5 });
    expect(questions).toHaveLength(5);
    for (const q of questions) {
      expect(q.options).toHaveLength(4);
      expect(new Set(q.options.map((o) => o.id)).size).toBe(4);
      expect(q.options.some((o) => o.id === q.answer)).toBe(true);
      expect(q.clues.length).toBeGreaterThanOrEqual(3);
    }
  });
});



describe('深度叙事内容', () => {
  it('档案与谜题字段完整且映射真实火山', () => {
    expect(ARCHIVES.length).toBeGreaterThanOrEqual(10);
    expect(MYSTERIES.length).toBeGreaterThanOrEqual(8);
    const archive = getArchive(ARCHIVES[0].volcanoId);
    expect(archive?.chapters.length).toBeGreaterThanOrEqual(3);
    expect(archive?.monologue).toBeTruthy();
    expect(getArchive('not-a-volcano')).toBeNull();
  });

  it('每日一谜同一天确定', () => {
    const date = '2026-12-19';
    expect(getDailyMystery(date)?.id).toBe(getDailyMystery(date)?.id);
  });
});

describe('冷知识引擎', () => {
  it('条目充足且编号唯一', () => {
    expect(TRIVIA.length).toBeGreaterThanOrEqual(70);
    expect(new Set(TRIVIA.map((t) => t.id)).size).toBe(TRIVIA.length);
  });

  it('每日与随机抽取可复现并可排除', () => {
    expect(getDailyTrivia('2026-12-19').id).toBe(getDailyTrivia('2026-12-19').id);
    const fact = getRandomTrivia([], () => 0.2);
    expect(fact).toBeTruthy();
    expect(getRandomTrivia(TRIVIA.map((t) => t.id))).toBeNull();
  });
});

describe('智能指标', () => {
  const list = JSON.parse(readFileSync(new URL('../public/data/volcanoes.json', import.meta.url), 'utf8'));

  it('探索价值分在 0-100 且稳定', () => {
    expect(activityScore(list[0])).toBeGreaterThanOrEqual(0);
    expect(activityScore(list[0])).toBeLessThanOrEqual(100);
    expect(activityScore(null)).toBe(0);
  });

  it('相似火山排除自身且结果稳定', () => {
    const similar = similarVolcanoes(list[0], list, 5);
    expect(similar).toHaveLength(5);
    expect(similar.some((v) => v.id === list[0].id)).toBe(false);
    expect(similar.map((v) => v.id)).toEqual(similarVolcanoes(list[0], list, 5).map((v) => v.id));
  });

  it('区域统计与距离格式化', () => {
    const pulse = regionPulse(list);
    expect(pulse.length).toBeGreaterThan(0);
    expect(pulse[0]).toHaveProperty('count');
    expect(formatDistance(0.4)).toContain('m');
    expect(formatDistance(12345)).toContain(',');
    expect(formatDistance(-1)).toBe('—');
  });
});

describe('火山数据完整性', () => {
  const list = JSON.parse(readFileSync(new URL('../public/data/volcanoes.json', import.meta.url), 'utf8'));

  it('数量与编号唯一', () => {
    expect(list.length).toBeGreaterThan(1000);
    expect(new Set(list.map((v) => v.id)).size).toBe(list.length);
  });

  it('经纬度合法且名称存在', () => {
    for (const v of list) {
      expect(v.la).toBeGreaterThanOrEqual(-90);
      expect(v.la).toBeLessThanOrEqual(90);
      expect(v.lo).toBeGreaterThanOrEqual(-180);
      expect(v.lo).toBeLessThanOrEqual(180);
      expect(v.zh || v.n).toBeTruthy();
    }
  });
});



describe('数据一致性与边界修复', () => {
  it('GVP 的 0 年不再显示为公元 0 年', () => {
    expect(formatYear(0)).toContain('年代不明');
    expect(formatYear(-79)).toContain('公元前');
    expect(formatYear(1815)).toBe('1815 年');
  });

  it('VEI 描述在两个模块中一致', () => {
    // tVei 的关键描述应与 geophysics 的 VEI_SPECS 名称一致
    expect(tVei(4)).toContain('灾难性普林尼喷发');
    expect(tVei(5)).toContain('特大普林尼式喷发');
    expect(tVei(7)).toContain('超巨型破火山口崩塌');
    expect(tVei(8)).toContain('行星级超级火山事件');
  });

  it('Tolhuaca 喷发次数不再误抽 VEI 上限', () => {
    const d = JSON.parse(readFileSync(new URL('../public/data/details-core.json', import.meta.url), 'utf8'));
    expect(d['357093'].eruptionCount).toBe(3);
    expect(d['357093'].eruptionCountPhrase).toBe('three eruptions');
  });
});



describe('Blender 火山体模型资产', () => {
  it('77 座主要火山均有 GLB 模型与完整元数据', () => {
    const manifest = JSON.parse(readFileSync(new URL('../public/models/volcanoes/manifest.json', import.meta.url), 'utf8'));
    expect(manifest.count).toBe(77);
    expect(manifest.models.length).toBe(77);
    for (const m of manifest.models) {
      expect(m.id).toBeTruthy();
      expect(m.file).toBe(`${m.id}.glb`);
      expect(m.size).toBeGreaterThan(10000);
      expect(m.triangles).toBeGreaterThan(1000);
      expect(['strato', 'shield', 'caldera', 'cone', 'field', 'maar', 'dome']).toContain(m.morphology);
      expect(readFileSync(new URL(`../public/models/volcanoes/${m.file}`, import.meta.url)).subarray(0, 4).toString()).toBe('glTF');
    }
  });
});

describe('岩浆工厂 · 成因推理机', () => {
  it('解析构造背景与地壳厚度', () => {
    const a = parseTectonic('Subduction zone / Continental crust (> 25 km)');
    expect(a.setting).toBe('Subduction zone');
    expect(a.crust.key).toBe('thick');
    const b = parseTectonic('Rift zone / Oceanic crust (< 15 km)');
    expect(b.setting).toBe('Rift zone');
    expect(b.crust.key).toBe('thin');
  });

  it('为火山生成教学性岩浆指纹', () => {
    const v = { id: '211040', ts: 'Subduction zone / Continental crust (> 25 km)', rock: 'Andesite / Basaltic Andesite' };
    const fp = magmaFingerprint(v);
    expect(fp.settingLabel).toBe('俯冲带');
    expect(fp.viscosity).toBe('中高');
    expect(fp.disclaimer).toContain('教学');
    expect(fp.inferredSio2).toBeGreaterThan(58);
  });

  it('按成因组合分组且覆盖全部火山', () => {
    const list = JSON.parse(readFileSync(new URL('../public/data/volcanoes.json', import.meta.url), 'utf8'));
    const groups = petrogenesisGroups(list);
    expect(groups.reduce((s, g) => s + g.count, 0)).toBe(list.length);
    expect(groups[0].topRocks.length).toBeGreaterThan(0);
  });
});

describe('主题星群 · 策展探索', () => {
  it('从详情标签聚合出主题与火山 ID', () => {
    const list = JSON.parse(readFileSync(new URL('../public/data/volcanoes.json', import.meta.url), 'utf8'));
    const details = JSON.parse(readFileSync(new URL('../public/data/details.json', import.meta.url), 'utf8'));
    const themes = buildThemes(list, details);
    expect(themes.length).toBe(THEME_DEFS.length);
    for (const t of themes) {
      expect(t.count).toBe(t.volcanoIds.length);
      expect(t.count).toBeGreaterThan(0);
      expect(new Set(t.volcanoIds).size).toBe(t.volcanoIds.length);
    }
  });
});

describe('行星编年史 · 时间机器', () => {
  const events = [
    { id: 'a', year: 100, yearLabel: '公元 100 年', volcanoId: 'v1', title: 'A', lens: 'orbit', eruption: true, vei: 5, kind: 'history' },
    { id: 'b', year: 200, yearLabel: '公元 200 年', volcanoId: 'v2', title: 'B', lens: 'magma', eruption: true, vei: 6, kind: 'history' },
    { id: 'c', year: 300, yearLabel: '公元 300 年', volcanoId: 'v3', title: 'C', lens: 'relief', eruption: false, kind: 'live' }
  ];

  it('事件年表按年份升序且含当代节点', () => {
    const years = CHRONICLE_EVENTS.map((e) => e.year);
    for (let i = 1; i < years.length; i += 1) expect(years[i]).toBeGreaterThanOrEqual(years[i - 1]);
    expect(CHRONICLE_EVENTS.some((e) => e.kind === 'live')).toBe(true);
    expect(CHRONICLE_EVENTS.length).toBeGreaterThanOrEqual(10);
  });

  it('go 发出事件编排指令并限制索引范围', () => {
    const seen = [];
    const c = new Chronicle({ events, onEvent: (e) => seen.push(e) });
    c.go(1);
    expect(c.current.id).toBe("b");
    expect(seen.some((e) => e.type === "event" && e.event.id === "b")).toBe(true);
    c.go(99);
    expect(c.index).toBe(2);
    c.go(-5);
    expect(c.index).toBe(0);
  });

  it('播放/暂停/速度状态机', () => {
    const seen = [];
    const c = new Chronicle({ events, onEvent: (e) => seen.push(e) });
    c.start(0);
    expect(c.playing).toBe(true);
    expect(seen.some((e) => e.type === "play")).toBe(true);
    c.pause();
    expect(c.playing).toBe(false);
    c.setSpeed(9);
    expect(c.speed).toBe(4);
    c.setSpeed(0);
    expect(c.speed).toBe(0.25);
  });

  it('tick 到时自动切换事件', () => {
    let switched = false;
    const c = new Chronicle({ events, onEvent: () => {} });
    c.start(0);
    let changed = false;
    for (let i = 0; i < 60 && !changed; i += 1) changed = c.tick(0.1);
    expect(changed).toBe(true);
    expect(c.index).toBe(1);
  });

  it('暂停时 tick 不推进', () => {
    const c = new Chronicle({ events, onEvent: () => {} });
    c.start(0);
    c.pause();
    expect(c.tick(100)).toBe(false);
    expect(c.index).toBe(0);
  });

  it('next 到末尾自动暂停', () => {
    const c = new Chronicle({ events, onEvent: () => {} });
    c.start(2);
    const r = c.next();
    expect(r).toBe(null);
    expect(c.playing).toBe(false);
  });

  it('progress 在 0..1 之间', () => {
    const c = new Chronicle({ events, onEvent: () => {} });
    expect(c.progress).toBe(0);
    c.start(0);
    for (let i = 0; i < 26; i += 1) c.tick(0.1);
    expect(c.progress).toBeGreaterThan(0.4);
    expect(c.progress).toBeLessThan(0.6);
  });
});

describe('熔岩逃生 · 核心逻辑', () => {
  const fixedRandom = () => 0.5;

  it('初始状态正确', () => {
    const s = createGameState(fixedRandom);
    expect(s.status).toBe('ready');
    expect(s.lives).toBe(GAME_CONFIG.startLives);
    expect(s.playerX).toBe(GAME_CONFIG.width / 2);
    expect(s.score).toBe(0);
    expect(s.hazards).toEqual([]);
  });

  it('圆与矩形碰撞判定', () => {
    expect(circleRectHit(25, 20, 5, 0, 0, 50, 30)).toBe(true);
    expect(circleRectHit(100, 20, 5, 0, 0, 50, 30)).toBe(false);
    expect(circleRectHit(0, 0, 3, 0, 0, 50, 30)).toBe(true);
  });

  it('难度随时间上升并封顶', () => {
    expect(difficultyAt(0)).toBe(1);
    expect(difficultyAt(GAME_CONFIG.rampSeconds)).toBe(2);
    expect(difficultyAt(100000)).toBe(3.2);
  });

  it('未开始时不推进', () => {
    const s = createGameState(fixedRandom);
    const ev = stepGame(s, 0.05, { left: true });
    expect(ev).toEqual([]);
    expect(s.playerX).toBe(GAME_CONFIG.width / 2);
  });

  it('玩家按键左右移动且不越界', () => {
    const s = createGameState(fixedRandom);
    s.status = 'playing';
    stepGame(s, 0.05, { left: true });
    expect(s.playerX).toBeLessThan(GAME_CONFIG.width / 2);
    const s2 = createGameState(fixedRandom);
    s2.status = 'playing';
    for (let i = 0; i < 100; i += 1) stepGame(s2, 0.05, { left: true });
    expect(s2.playerX).toBe(GAME_CONFIG.player.w / 2);
  });

  it('指针目标优先于按键', () => {
    const s = createGameState(fixedRandom);
    s.status = 'playing';
    stepGame(s, 0.05, { left: true, targetX: GAME_CONFIG.width - 40 });
    expect(s.playerX).toBeGreaterThan(GAME_CONFIG.width / 2);
  });

  it('接住样本得分并累积连击', () => {
    const s = createGameState(fixedRandom);
    s.status = 'playing';
    const py = GAME_CONFIG.player.y + 5;
    s.samples.push({ x: s.playerX, y: py, r: 6, vy: 0, rot: 0 });
    const ev = stepGame(s, 0.02, {});
    const collect = ev.find((e) => e.type === 'collect');
    expect(collect).toBeTruthy();
    expect(s.collected).toBe(1);
    expect(s.combo).toBe(1);
    expect(s.score).toBeGreaterThanOrEqual(100);
  });

  it('连击窗口过期后清零', () => {
    const s = createGameState(fixedRandom);
    s.status = 'playing';
    s.combo = 3;
    s.comboTimer = 0.01;
    stepGame(s, 0.05, {});
    expect(s.combo).toBe(0);
  });

  it('撞击火山弹扣血并进入无敌', () => {
    const s = createGameState(fixedRandom);
    s.status = 'playing';
    const py = GAME_CONFIG.player.y + 5;
    s.hazards.push({ x: s.playerX, y: py, r: 8, vy: 0, drift: 0, rot: 0 });
    const ev = stepGame(s, 0.02, {});
    expect(ev.some((e) => e.type === 'hit')).toBe(true);
    expect(s.lives).toBe(GAME_CONFIG.startLives - 1);
    expect(s.invulnTimer).toBeGreaterThan(0);
  });

  it('生命耗尽后结束', () => {
    const s = createGameState(fixedRandom);
    s.status = 'playing';
    s.lives = 1;
    const py = GAME_CONFIG.player.y + 5;
    s.hazards.push({ x: s.playerX, y: py, r: 8, vy: 0, drift: 0, rot: 0 });
    const ev = stepGame(s, 0.02, {});
    expect(s.status).toBe('over');
    expect(ev.some((e) => e.type === 'over')).toBe(true);
  });

  it('最高分存取', () => {
    const mem = new Map();
    const storage = { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, v) };
    expect(loadBest(storage)).toBe(0);
    saveBest(1234.7, storage);
    expect(mem.get(BEST_KEY)).toBe('1234');
    expect(loadBest(storage)).toBe(1234);
  });
});

describe('标本资源治理', () => {
  it('只有注册过的火山走标本级渲染', () => {
    expect(isSpecimenId('221080')).toBe(true);
    expect(isSpecimenId(221080)).toBe(true);
    expect(isSpecimenId('211020')).toBe(false);
    expect(SPECIMEN_IDS).toEqual(['221080']);
  });

  it('弹窗只有一个标本画布，避免多 WebGL 上下文累积', () => {
    const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
    expect(html.match(/id="specimen[^"]*-canvas"/g) || []).toEqual(['id="specimen-canvas"']);
  });
});

describe('火脉急报 · 应急指挥推演', () => {
  const fixed = () => 0.5;

  it('地形高程呈盾状锥体，海岸归零', () => {
    const s = createSimState(fixed);
    const at = (x, y) => s.elevation[y * SIM.w + x];
    expect(at(SIM.cx, SIM.cy)).toBeGreaterThan(at(32, 20));
    expect(at(32, 20)).toBeGreaterThan(at(2, 2));
    expect(at(0, 0)).toBe(0);
    expect(s.sites.length).toBe(5);
    expect(s.sites.reduce((a, x) => a + x.population, 0)).toBe(1880);
  });

  it('阶段按序推进，预警等级随之升高', () => {
    const s = createSimState(fixed);
    s.status = 'playing';
    const phases = [];
    for (let i = 0; i < 700; i += 1) {
      for (const ev of stepSim(s, 0.05)) if (ev.type === 'phase') phases.push(ev.id);
    }
    expect(phases.slice(0, 3)).toEqual(['unrest', 'fissure', 'paroxysm']);
    expect(alertLevel(s)).toBe(4);
  });

  it('应急动作校验经费、海域与部署上限', () => {
    const s = createSimState(fixed);
    s.status = 'playing';
    expect(applyAction(s, { type: 'sensor', x: 0, y: 0 }).reason).toBe('bounds');
    expect(applyAction(s, { type: 'sensor', x: 3, y: 3 }).reason).toBe('sea');
    expect(applyAction(s, { type: 'sensor', x: 44, y: 24 }).ok).toBe(true);
    expect(applyAction(s, { type: 'sensor', x: 46, y: 25 }).reason).toBe('near');
    expect(applyAction(s, { type: 'barrier', x: 55, y: 43 }).ok).toBe(true);
    expect(applyAction(s, { type: 'barrier', x: 55, y: 43 }).reason).toBe('occupied');
    s.budget = 0;
    expect(applyAction(s, { type: 'evacuate', siteId: 'south' }).reason).toBe('budget');
  });

  it('疏散令在规定时间内完成并保护人口', () => {
    const s = createSimState(fixed);
    s.status = 'playing';
    const site = siteAt(s, 56, 46);
    expect(site.id).toBe('south');
    expect(applyAction(s, { type: 'evacuate', siteId: 'south' }).ok).toBe(true);
    for (let i = 0; i < 130; i += 1) stepSim(s, 0.05);
    expect(site.evacuated).toBe(true);
    expect(site.damaged).toBe(false);
  });

  it('不干预时熔岩扩散并造成伤亡，合理调度可达零伤亡', () => {
    const idle = createSimState(fixed);
    idle.status = 'playing';
    for (let i = 0; i < 1500 && idle.status === 'playing'; i += 1) stepSim(idle, 0.05);
    expect(idle.casualties).toBeGreaterThan(0);
    expect(idle.grade).toBe('C');

    const play = createSimState(fixed);
    play.status = 'playing';
    const plan = [
      [0, { type: 'sensor', x: 44, y: 24 }],
      [1, { type: 'evacuate', siteId: 'south' }],
      [2, { type: 'evacuate', siteId: 'north' }],
      [8, { type: 'barrier', x: 55, y: 43 }],
      [9, { type: 'barrier', x: 45, y: 21 }],
      [14, { type: 'evacuate', siteId: 'east' }],
      [20, { type: 'evacuate', siteId: 'west' }]
    ];
    let p = 0;
    for (let i = 0; i < 1500 && play.status === 'playing'; i += 1) {
      if (p < plan.length && play.time >= plan[p][0]) { applyAction(play, plan[p][1]); p += 1; }
      stepSim(play, 0.05);
    }
    expect(play.casualties).toBe(0);
    expect(play.score).toBeGreaterThan(idle.score);
    expect(play.grade).toBe('S');
  });

  it('熔岩逃生保留冲刺、护盾与波次机制', () => {
    const s = createGameState(fixed);
    s.status = 'playing';
    const ev = stepGame(s, 0.02, { dash: true });
    expect(ev.some((e) => e.type === 'dash')).toBe(true);
    expect(s.dashTimer).toBeGreaterThan(0);
    expect(s.dashCooldown).toBeGreaterThan(0);
    s.hazards.push({ x: s.playerX, y: 400, r: 14, vy: 100, drift: 0, rot: 0 });
    const ev2 = stepGame(s, 0.02, {});
    expect(ev2.some((e) => e.type === 'dodge')).toBe(true);
    expect(s.lives).toBe(3);
    s.dashTimer = 0;
    s.shield = 1;
    s.hazards.push({ x: s.playerX, y: 400, r: 14, vy: 100, drift: 0, rot: 0 });
    expect(stepGame(s, 0.02, {}).some((e) => e.type === 'shield')).toBe(true);
    expect(s.lives).toBe(3);
    expect(s.shield).toBe(0);
  });
});
