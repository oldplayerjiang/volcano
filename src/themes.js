/**
 * 主题星群 · 按火山气质策展探索
 * 从 GVP 详情主题标签（tg）聚合主题星群，提供按气质而非坐标的探索动线。
 */

export const THEME_DEFS = [
  { id: 'lava-lake', name: '熔岩湖俱乐部', subtitle: 'LAVA LAKES', desc: '地球深处的熔岩在火口内持续翻涌，肉眼可见的液态地幔信使。', tags: ['熔岩湖'] },
  { id: 'caldera', name: '破火山口巨环', subtitle: 'CALDERAS', desc: '岩浆房排空后山体塌陷留下的巨型环形构造，见证过最猛烈的爆发。', tags: ['破火山口'] },
  { id: 'ice-fire', name: '冰与火之歌', subtitle: 'ICE & FIRE', desc: '冰川与火山共存，融水、冰下喷发与火山泥流交织出极端地貌。', tags: ['冰川'] },
  { id: 'great-eruptions', name: '历史大喷发', subtitle: 'HISTORIC ERUPTIONS', desc: '被文字与仪器共同记录的标志性喷发，改写了人类对地球的认知。', tags: ['历史大喷发'] },
  { id: 'persistent', name: '持续的心跳', subtitle: 'PERSISTENT ACTIVITY', desc: '几乎不曾停歇的活动火山，像地球规律而稳定的脉搏。', tags: ['持续喷发'] },
  { id: 'crater-lake', name: '火山口湖', subtitle: 'CRATER LAKES', desc: '积水成湖的火口，把炽热过往封存进静谧的深蓝。', tags: ['火山口湖'] }
];

/** 由 details 的 tg 标签生成带火山 ID 列表的主题星群 */
export function buildThemes(volcanoes, details) {
  const tagToIds = new Map();
  for (const v of volcanoes || []) {
    const tags = details?.[v.id]?.tg || [];
    for (const t of tags) {
      if (!tagToIds.has(t)) tagToIds.set(t, []);
      tagToIds.get(t).push(v.id);
    }
  }
  return THEME_DEFS.map((def) => {
    const ids = [];
    const seen = new Set();
    for (const t of def.tags) {
      for (const id of tagToIds.get(t) || []) {
        if (!seen.has(id)) { seen.add(id); ids.push(id); }
      }
    }
    return { ...def, count: ids.length, volcanoIds: ids };
  }).filter((t) => t.count > 0);
}