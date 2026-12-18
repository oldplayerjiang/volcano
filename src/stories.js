/**
 * 导览章节与著名喷发事件。
 * 仅整理 GVP 公开资料与公认史实，不补写未经验证的伤亡、VEI 或喷发次数。
 */

export const TOUR_CHAPTERS = [
  {
    id: 'vesuvius-79',
    volcanoId: '211020',
    title: '被火山灰凝固的城市',
    subtitle: '意大利 · 那不勒斯湾',
    year: 79,
    yearLabel: '公元 79 年',
    narrative:
      '那不勒斯湾的平静被维苏威的普林尼式喷发打破。火山灰与火山碎屑流掩埋了庞贝与赫库兰尼姆，也让人类第一次以文字留下对火山喷发的系统观察。',
    camera: { distance: 1.62, duration: 2800 },
    events: [
      {
        year: 79,
        label: '庞贝与赫库兰尼姆被掩埋',
        summary: '维苏威发生灾难性喷发，火山灰覆盖两座城市，成为火山史上最著名的事件之一。',
        source: 'GVP 与公开史实'
      },
      {
        year: 1944,
        label: '最近一次喷发',
        summary: '资料记录维苏威自 1944 年后未再喷发，它是世界上监测最严密、周边人口最稠密的火山之一。',
        source: 'GVP'
      }
    ]
  },
  {
    id: 'tambora-1815',
    volcanoId: '264040',
    title: '让世界失去夏季',
    subtitle: '印度尼西亚 · 松巴哇岛',
    year: 1815,
    yearLabel: '1815 年',
    narrative:
      '坦博拉的喷发规模被列为 VEI 7，是过去数百年中最猛烈的一次。喷发物进入平流层后，次年全球多地出现“无夏之年”。',
    camera: { distance: 1.7, duration: 2800 },
    events: [
      {
        year: 1815,
        label: 'VEI 7 级大喷发',
        summary: '现有公开资料将这次喷发列为 VEI 7，是近现代最具全球气候影响的火山事件之一。',
        vei: 7,
        source: 'GVP 与公开史实'
      },
      {
        year: 1816,
        label: '无夏之年',
        summary: '喷发后的次年，全球多地出现异常低温与农作物减产，火山影响越过海洋抵达大陆。',
        source: '公开气候史资料'
      }
    ]
  },
  {
    id: 'krakatau-1883',
    volcanoId: '262000',
    title: '海啸穿过印度洋',
    subtitle: '印度尼西亚 · 巽他海峡',
    year: 1883,
    yearLabel: '1883 年',
    narrative:
      '喀拉喀托的剧烈崩塌与喷发引发毁灭性海啸。灾难让科学界第一次系统性讨论火山、海啸与远距离预警之间的联系。',
    camera: { distance: 1.65, duration: 2800 },
    events: [
      {
        year: 1883,
        label: '大喷发与海啸',
        summary: '1883 年的大喷发引发海啸，现有中文资料记录造成 3.6 万多人死亡。',
        source: 'GVP 与公开史实'
      },
      {
        year: 2018,
        label: '阿纳克喀拉喀托海底滑坡',
        summary: '2018 年其子火山的一次喷发再次引发海啸，说明火山灾害并未随 1883 年结束。',
        source: 'GVP 与公开报道'
      }
    ]
  },
  {
    id: 'st-helens-1980',
    volcanoId: '321050',
    title: '一次侧向爆破',
    subtitle: '美国 · 喀斯喀特山脉',
    year: 1980,
    yearLabel: '1980 年',
    narrative:
      '圣海伦斯在 1980 年 5 月 18 日发生侧向爆破，山顶高度显著降低。它改变了公众对火山的认知，也推动了现代监测体系的发展。',
    camera: { distance: 1.6, duration: 2800 },
    events: [
      {
        year: 1980,
        label: '5 月 18 日大喷发',
        summary: '大喷发使山顶降低约 400 米，是美国历史上最著名的火山灾害之一。',
        source: 'GVP 与公开史实'
      }
    ]
  },
  {
    id: 'pinatubo-1991',
    volcanoId: '273083',
    title: '卫星时代的气候印记',
    subtitle: '菲律宾 · 吕宋岛',
    year: 1991,
    yearLabel: '1991 年',
    narrative:
      '皮纳图博在 1991 年 6 月 15 日进入大规模喷发，VEI 6 的火山灰与气溶胶环绕全球，并在随后几年留下可测量的降温信号。',
    camera: { distance: 1.58, duration: 2800 },
    events: [
      {
        year: 1991,
        label: 'VEI 6 级喷发',
        summary: '这次喷发是 20 世纪第二大规模事件，资料记录全球平均气温下降约 0.5°C。',
        vei: 6,
        source: 'GVP 与公开史实'
      }
    ]
  },
  {
    id: 'hunga-tonga-2022',
    volcanoId: '243040',
    title: '海底火山改写海啸认知',
    subtitle: '汤加 · 洪阿哈阿帕伊岛',
    year: 2022,
    yearLabel: '2022 年',
    narrative:
      '2022 年 1 月 15 日，洪阿哈阿帕伊岛海底火山发生卫星时代观测到的最强烈喷发之一，冲击波与海啸跨越数千公里。',
    camera: { distance: 1.68, duration: 2800 },
    events: [
      {
        year: 2022,
        label: '卫星时代的强喷发',
        summary: '喷发引发全球范围海啸，成为研究海底火山、大气波与海洋连通性的标志性事件。',
        source: 'GVP 与公开报道'
      }
    ]
  }
];

/** 为长卷与故事卡补充展示字段；仍只复用已有文案，不新增史实判断 */
TOUR_CHAPTERS.forEach((chapter, index) => {
  chapter.kicker = `第 ${String(index + 1).padStart(2, '0')} 章 · ${chapter.yearLabel}`;
  chapter.summary = chapter.events[0]?.summary || chapter.narrative;
  chapter.source = chapter.events[0]?.source || 'GVP 与公开史实';
  chapter.shareSummary = `${chapter.title} · ${chapter.narrative.slice(0, 42)}…`;
});

/** 时间轴上的著名喷发节点；年份用于同步导览与详情故事视图 */
export const TIMELINE_EVENTS = TOUR_CHAPTERS.map((chapter) => ({
  year: chapter.year,
  yearLabel: chapter.yearLabel,
  volcanoId: chapter.volcanoId,
  title: chapter.title,
  label: chapter.events[0]?.label || chapter.title
}));

const STORY_BY_VOLCANO = new Map(TOUR_CHAPTERS.map((chapter) => [chapter.volcanoId, chapter]));

export function getVolcanoStory(volcanoId) {
  return STORY_BY_VOLCANO.get(volcanoId) || null;
}
