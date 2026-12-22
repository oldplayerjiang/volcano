/**
 * 行星编年史 · 时间机器
 * 以真实标志性喷发为节点，把时间轴变成一部可播放的地球纪录片。
 * 事件仅采用 GVP 公开记录与公认史实；旁白为科普叙述，非实时预警。
 */

import { TOUR_CHAPTERS } from './stories.js';

/** 由导览章节派生核心历史事件，补充透镜/强度/镜头编排参数 */
const CHAPTER_EVENTS = TOUR_CHAPTERS.map((c, i) => ({
  id: c.id,
  year: c.year,
  yearLabel: c.yearLabel,
  volcanoId: c.volcanoId,
  title: c.title,
  subtitle: c.subtitle,
  narrative: c.narrative,
  vei: c.events?.[0]?.vei ?? (i === 0 ? 5 : i === 1 ? 7 : i === 2 ? 6 : 5),
  lens: c.id === 'vesuvius-79' ? 'orbit' : c.id === 'hunga-tonga-2022' ? 'relief' : i % 2 ? 'magma' : 'orbit',
  camera: c.camera?.distance || 1.66,
  eruption: true,
  kind: 'history'
}));

/** 现代持续观测节点：让年表延伸到当下，展示“活着的地球” */
const LIVE_EVENTS = [
  { id: 'live-etna', year: 2026, yearLabel: '当代', volcanoId: '211060', title: '永不熄灭的灯火', subtitle: '意大利 · 西西里岛', narrative: '埃特纳是欧洲最活跃的火山，几乎持续不断的strombolian活动让它被称作“地中海的灯塔”。夜间熔岩与山脚城市灯火同框，是行星上最独特的景观之一。', vei: 2, lens: 'orbit', camera: 1.72, eruption: true, kind: 'live' },
  { id: 'live-stromboli', year: 2026, yearLabel: '当代', volcanoId: '211040', title: '斯特龙博利式喷发的原型', subtitle: '意大利 · 埃奥利群岛', narrative: '斯特龙博利以每隔数分钟一次的温和爆发定义了“strombolian”这一术语。它像地球的心跳，两千多年来持续向夜空抛射炽热火山弹。', vei: 2, lens: 'magma', camera: 1.58, eruption: true, kind: 'live' },
  { id: 'live-nyiragongo', year: 2026, yearLabel: '当代', volcanoId: '223030', title: '熔岩湖的心跳', subtitle: '刚果（金） · 东非裂谷', narrative: '尼拉贡戈拥有一个巨大而活跃的熔岩湖，低黏度熔岩在火山口内翻涌。它位于人口稠密城市旁，是东非裂谷最危险的火山之一。', vei: 3, lens: 'magma', camera: 1.6, eruption: true, kind: 'live' },
  { id: 'live-kilauea', year: 2026, yearLabel: '当代', volcanoId: '332010', title: '夏威夷的造岛之手', subtitle: '美国 · 夏威夷群岛', narrative: '基拉韦厄的熔岩不断流入海洋，把岛屿向大海延伸。 hotspots 之上，地球内部的热流正以最温和的方式塑造新的陆地。', vei: 2, lens: 'relief', camera: 1.7, eruption: true, kind: 'live' },
  { id: 'live-merapi', year: 2026, yearLabel: '当代', volcanoId: '263250', title: '爪哇岛的定时警报', subtitle: '印度尼西亚 · 爪哇岛', narrative: '默拉皮是全球监测最密集的火山之一，频繁的火山碎屑流让它与数百万居民的生活紧密相连。它是理解火山风险管理的最佳课堂。', vei: 3, lens: 'orbit', camera: 1.64, eruption: true, kind: 'live' }
];

/** 完整编年史年表：历史大事件按年份升序，随后是当代观测节点 */
export const CHRONICLE_EVENTS = [...CHAPTER_EVENTS, ...LIVE_EVENTS];

/** 编年史控制器：纯状态机，UI 通过 onEvent 接收编排指令 */
export class Chronicle {
  constructor({ events = CHRONICLE_EVENTS, onEvent = () => {}, random = Math.random } = {}) {
    this.events = events;
    this.onEvent = onEvent;
    this.random = random;
    this.index = -1;
    this.playing = false;
    this.speed = 1;
    this.elapsed = 0;
    this.dwell = 5.2; // 每个事件停留秒数（乘以速度倒数）
  }

  get current() { return this.events[this.index] || null; }
  get count() { return this.events.length; }

  /** 跳到指定事件并发出编排指令 */
  go(index) {
    if (!this.events.length) return null;
    const i = Math.max(0, Math.min(this.events.length - 1, Number(index) || 0));
    this.index = i;
    this.elapsed = 0;
    const event = this.events[i];
    this.onEvent({ type: 'event', index: i, event, total: this.events.length });
    return event;
  }

  start(index = 0) {
    this.playing = true;
    this.elapsed = 0;
    this.go(index);
    this.onEvent({ type: 'play' });
  }

  pause() {
    this.playing = false;
    this.onEvent({ type: 'pause' });
  }

  toggle() {
    if (this.playing) this.pause();
    else this.start(this.index < 0 ? 0 : this.index);
  }

  next() {
    const next = this.index + 1;
    if (next >= this.events.length) { this.pause(); return null; }
    return this.go(next);
  }

  prev() { return this.go(this.index <= 0 ? 0 : this.index - 1); }

  setSpeed(v) {
    const n = Number(v);
    this.speed = Math.max(0.25, Math.min(4, Number.isFinite(n) ? n : 1));
    this.onEvent({ type: 'speed', speed: this.speed });
  }

  /** 由渲染循环按帧驱动；返回是否切换了事件 */
  tick(dt) {
    if (!this.playing || this.index < 0) return false;
    this.elapsed += Math.max(0, Math.min(Number(dt) || 0, 0.5)) * this.speed;
    if (this.elapsed >= this.dwell) {
      this.next();
      return true;
    }
    return false;
  }

  /** 播放进度 0..1，供进度条使用 */
  get progress() { return Math.min(1, this.elapsed / this.dwell); }

  stop() {
    this.playing = false;
    this.index = -1;
    this.elapsed = 0;
    this.onEvent({ type: 'stop' });
  }
}
