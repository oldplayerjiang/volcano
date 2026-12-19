import { formatElevation, formatYear, tCountry, tEvidence, tType } from './i18n.js';

function shuffle(items, random) {
  const arr = items.slice();
  for (let i = arr.length - 1; i > 0; i -= 1) {
    const j = Math.floor(random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

/** 由真实数据生成线索题；random 可注入，便于测试与复现 */
export function buildQuiz(list, { count = 5, random = Math.random } = {}) {
  const pool = list.filter((v) => v.id && v.zh && v.c && v.t && v.el != null && Number.isFinite(v.y));
  const shuffled = shuffle(pool, random);
  const targets = shuffled.slice(0, Math.min(count, shuffled.length));
  return targets.map((target) => {
    const sameRegion = pool.filter((v) => v.id !== target.id && v.r && v.r === target.r);
    const distractorPool = shuffle(sameRegion.length >= 3 ? sameRegion : shuffled, random)
      .filter((v) => v.id !== target.id);
    const options = shuffle([target, ...distractorPool.slice(0, 3)], random);
    return {
      targetId: target.id,
      answer: target.id,
      options: options.map((v) => ({ id: v.id, name: v.zh || v.n })),
      clues: [
        ['所在地区', tCountry(target.c)],
        ['火山类型', tType(target.t)],
        ['海拔', formatElevation(target.el)],
        ['最近喷发', formatYear(target.y)],
        ['活动证据', tEvidence(target.ev)]
      ].filter(([, value]) => value && value !== '—' && value !== '未知')
    };
  });
}
