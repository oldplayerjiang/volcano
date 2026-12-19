export const STORAGE_KEY = 'volcano-passport-v1';

export function emptyPassport() {
  return { visited: [], quizBest: 0, badges: [] };
}

function safeStorage() {
  try { return globalThis.localStorage || null; } catch { return null; }
}

export function loadPassport(storage = safeStorage()) {
  if (!storage) return emptyPassport();
  try {
    const raw = storage.getItem(STORAGE_KEY);
    if (!raw) return emptyPassport();
    const data = JSON.parse(raw);
    return {
      visited: Array.isArray(data.visited) ? data.visited.map(String) : [],
      quizBest: Number.isFinite(data.quizBest) ? data.quizBest : 0,
      badges: Array.isArray(data.badges) ? data.badges.map(String) : []
    };
  } catch {
    return emptyPassport();
  }
}

export function savePassport(passport, storage = safeStorage()) {
  if (!storage) return;
  try { storage.setItem(STORAGE_KEY, JSON.stringify(passport)); } catch { /* 隐私模式下忽略 */ }
}

export function addVisited(passport, id) {
  if (id == null) return passport;
  const key = String(id);
  if ((passport.visited || []).some((v) => String(v) === key)) return passport;
  return { ...passport, visited: [...(passport.visited || []), key] };
}

export function passportStats(passport, list) {
  const ids = new Set((passport.visited || []).map(String));
  const volcanoes = list.filter((v) => ids.has(String(v.id)));
  return {
    count: volcanoes.length,
    countries: new Set(volcanoes.map((v) => v.c).filter(Boolean)).size,
    regions: new Set(volcanoes.map((v) => v.r).filter(Boolean)).size,
    highest: volcanoes.reduce((m, v) => Math.max(m, Number(v.el) || 0), 0),
    oldest: volcanoes.reduce((m, v) => Math.min(m, Number.isFinite(v.y) ? v.y : Infinity), Infinity),
    level: Math.floor(volcanoes.length / 5) + 1,
    volcanoes
  };
}

export const BADGES = [
  { id: 'first', name: '初探者', desc: '探索第一座火山', target: 1, progress: (s) => s.count },
  { id: 'ten', name: '十座成行', desc: '探索 10 座火山', target: 10, progress: (s) => s.count },
  { id: 'regions', name: '跨越五区', desc: '探索 5 个不同火山区', target: 5, progress: (s) => s.regions },
  { id: 'caldera', name: '破火山口猎人', desc: '探索 3 座破火山口', target: 3, progress: (s) => s.volcanoes.filter((v) => /Caldera/i.test(v.t || '')).length },
  { id: 'time', name: '时光旅人', desc: '探索 5 座 1900 年前喷发的火山', target: 5, progress: (s) => s.volcanoes.filter((v) => Number.isFinite(v.y) && v.y < 1900).length },
  { id: 'high', name: '高海拔收藏家', desc: '探索 3 座海拔 3000 米以上的火山', target: 3, progress: (s) => s.volcanoes.filter((v) => (Number(v.el) || 0) >= 3000).length },
  { id: 'quiz', name: '火山侦探', desc: '侦探挑战答对 4 题以上', target: 4, progress: (_s, p) => p.quizBest || 0 }
];

export function evaluateBadges(passport, list) {
  const stats = passportStats(passport, list);
  return BADGES.map((b) => {
    const current = b.progress(stats, passport, list);
    return {
      id: b.id,
      name: b.name,
      desc: b.desc,
      current: Math.min(current, b.target),
      target: b.target,
      unlocked: current >= b.target
    };
  });
}

export function markBadges(passport, list) {
  const next = evaluateBadges(passport, list).filter((b) => b.unlocked).map((b) => b.id);
  const before = new Set(passport.badges || []);
  return {
    passport: { ...passport, badges: next },
    fresh: next.filter((id) => !before.has(id)).map((id) => BADGES.find((b) => b.id === id))
  };
}
