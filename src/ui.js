import {
  ACTIVITY_CLASSES,
  DATA_TERMS,
  ENCODING_MODES,
  LAYER_MODES,
  TIME_WINDOWS,
  activityClass,
  elevationBand,
  formatCoords,
  formatElevation,
  formatYear,
  tCountry,
  tEvidence,
  tLandform,
  tRegion,
  tRock,
  tSubregion,
  tType,
  tVei,
  translateTectonic
} from './i18n.js';
import { amapUrl, haversineKm } from './coords.js';
import { GLOSSARY, SHORTCUTS } from './glossary.js';
import { addVisited, emptyPassport, evaluateBadges, loadPassport, markBadges, passportStats, savePassport } from './passport.js';
import { buildQuiz } from './quiz.js';
import { createAmbientAudio } from './audio.js';
import { activityScore, similarVolcanoes } from './metrics.js';
import { platformLinks, satelliteLinks, curatedLinks } from './links.js';
import { TIMELINE_EVENTS, getVolcanoStory } from './stories.js';

const BASE = import.meta.env.BASE_URL;
const PAGE_SIZE = 80;

// 媒体地址既可能是绝对 URL（外部托管），也可能是相对文件名（仓库内旧布局）
const isAbsoluteUrl = (value) => /^https?:\/\//i.test(value || '');
const resolveMediaUrl = (value, dir = 'videos/') =>
  value ? (isAbsoluteUrl(value) ? value : `${BASE}${dir}${value}`) : null;
// 加载失败时回退到旧的仓库内路径 /videos/<文件名>，保证迁移期平滑切换
const legacyVideoUrl = (src) => {
  if (!src) return null;
  let name;
  try {
    name = new URL(src, location.href).pathname.split('/').pop() || '';
  } catch {
    name = String(src).split('/').pop() || '';
  }
  if (!name) return null;
  try { name = decodeURIComponent(name); } catch { /* 保留原始文件名 */ }
  return `${BASE}videos/${name}`;
};

const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

export class UI {
  /**
   * @param {object} options
   * @param {Array<object>} options.list 火山基础数据
   * @param {() => Promise<object>} [options.loadDetails] 按需加载详情数据
   * @param {(v: object) => void} options.onSelect
   * @param {() => void} options.onClose
   * @param {(v: object) => void} options.onLocate
   * @param {() => void} options.onLayoutChange
   * @param {() => Promise<object>} [options.loadSummaries]
   * @param {(v: object) => void} [options.onTerrain]
   * @param {() => void} [options.onTerrainClose]
   * @param {() => void} [options.onTourToggle]
   * @param {() => void} [options.onTourPrev]
   * @param {() => void} [options.onTourNext]
   * @param {(index: number) => void} [options.onTourStep]
   * @param {() => void} [options.onTourClose]
   * @param {() => void} [options.onStoryScrollToggle]
   * @param {() => void} [options.onPresentToggle]
   * @param {(index: number) => void} [options.onStoryChapter]
   * @param {(event: object) => void} [options.onTimelineEvent]
   * @param {(mode: string) => void} [options.onTimelineWindow]
   * @param {(mode: string) => void} [options.onEncodingChange]
   * @param {(mode: string) => void} [options.onLayerModeChange]
   * @param {(predicate: (v: object) => boolean) => void} [options.onFilterChange]
   * @param {object} [options.meta] 数据来源与口径元数据
   */
  constructor({
    list,
    loadDetails,
    onSelect,
    onClose,
    onLocate,
    onLayoutChange,
    loadSummaries,
    onWander,
    onTerrain,
    onTerrainClose,
    onTourToggle,
    onTourPrev,
    onTourNext,
    onTourStep,
    onTourClose,
    onStoryScrollToggle,
    onPresentToggle,
    onStoryChapter,
    onTimelineEvent,
    onTimelineWindow,
    onEncodingChange,
    onLayerModeChange,
    onFilterChange,
    meta
  }) {
    this.list = list;
    this.onSelect = onSelect;
    this.onClose = onClose;
    this.onLocate = onLocate;
    this.onLayoutChange = onLayoutChange;
    this.onTerrain = onTerrain || null;
    this.onTerrainClose = onTerrainClose || null;
    this.onTourToggle = onTourToggle || null;
    this.onTourPrev = onTourPrev || null;
    this.onTourNext = onTourNext || null;
    this.onTourStep = onTourStep || null;
    this.onTourClose = onTourClose || null;
    this.onStoryScrollToggle = onStoryScrollToggle || null;
    this.onPresentToggle = onPresentToggle || null;
    this.onStoryChapter = onStoryChapter || null;
    this.onTimelineEvent = onTimelineEvent || null;
    this.onTimelineWindow = onTimelineWindow || null;
    this.onEncodingChange = onEncodingChange || null;
    this.onLayerModeChange = onLayerModeChange || null;
    this.onFilterChange = onFilterChange || null;
    this.meta = meta || null;
    this.loadSummaries = loadSummaries || null;
    this.onWander = onWander || null;
    this.loadDetails = loadDetails || (() => Promise.resolve({}));
    this.passport = loadPassport();
    this.quiz = null;
    this.ambient = null;
    this.details = null;
    this._storyChapters = [];
    this.summaries = null;

    this.tab = 'featured';
    this.detailView = 'overview';
    this.query = '';
    this.filters = { country: '', activity: '', region: '', elevation: '' };
    this.encoding = 'activity';
    this.compareIds = [
      this.list.find((v) => v.id === '211020')?.id || this.list[0]?.id,
      this.list.find((v) => v.id === '273083')?.id || this.list[1]?.id
    ].filter(Boolean);
    this.filtered = [];
    this.rendered = 0;
    this.selectedId = null;
    this.currentV = null;
    this.detailOpen = false;
    this.clips = [];
    this.currentClip = null;
    this.renderToken = 0;

    for (const v of list) {
      v._s = [v.n, v.zh, v.py, v.c, tCountry(v.c), v.r, tRegion(v.r), v.sr, tSubregion(v.sr)]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
    }

    this.el = {
      sidebar: document.getElementById('sidebar'),
      search: document.getElementById('search'),
      tabs: [...document.querySelectorAll('.tab')],
      country: document.getElementById('filter-country'),
      activity: document.getElementById('filter-activity'),
      region: document.getElementById('filter-region'),
      elevation: document.getElementById('filter-elevation'),
      markerEncoding: document.getElementById('marker-encoding'),
      layerMode: document.getElementById('layer-mode'),
      filterReset: document.getElementById('filter-reset'),
      list: document.getElementById('list'),
      legend: document.getElementById('legend'),
      detail: document.getElementById('detail'),
      tooltip: document.getElementById('tooltip'),
      label: document.getElementById('marker-label'),
      stats: document.getElementById('stats'),
      rotate: document.getElementById('toggle-rotate'),
      modal: document.getElementById('video-modal'),
      dataModal: document.getElementById('data-modal'),
      dataBody: document.getElementById('data-body'),
      glossaryModal: document.getElementById('glossary-modal'),
      glossaryBody: document.getElementById('glossary-body'),
      passportModal: document.getElementById('passport-modal'),
      passportBody: document.getElementById('passport-body'),
      quizModal: document.getElementById('quiz-modal'),
      quizBody: document.getElementById('quiz-body'),
      toast: document.getElementById('toast'),
      archiveModal: document.getElementById('archive-modal'),
      archiveBody: document.getElementById('archive-body'),
      dailyContent: document.getElementById('daily-content'),
      player: document.getElementById('video-player'),
      videoEmpty: document.getElementById('video-empty'),
      videoTabs: document.getElementById('video-tabs'),
      videoTitle: document.getElementById('video-title'),
      videoDesc: document.getElementById('video-desc'),
      videoCredit: document.getElementById('video-credit'),
      btnTour: document.getElementById('btn-tour'),
      tourCard: document.getElementById('tour-card'),
      tourKicker: document.getElementById('tour-kicker'),
      tourYear: document.getElementById('tour-year'),
      tourTitle: document.getElementById('tour-title'),
      tourSubtitle: document.getElementById('tour-subtitle'),
      tourNarrative: document.getElementById('tour-narrative'),
      tourEvents: document.getElementById('tour-events'),
      tourDots: document.getElementById('tour-dots'),
      tourPrev: document.getElementById('tour-prev'),
      tourNext: document.getElementById('tour-next'),
      timelineEvents: document.getElementById('timeline-events'),
      timelineWindow: document.getElementById('timeline-window')
    };

    const countries = [...new Set(this.list.map((v) => v.c).filter(Boolean))]
      .map((c) => [c, tCountry(c)])
      .sort((a, b) => a[1].localeCompare(b[1], 'zh-CN'));
    this.el.country.innerHTML =
      '<option value="">全部国家</option>' +
      countries.map(([c, zh]) => `<option value="${esc(c)}">${esc(zh)}</option>`).join('');

    const regions = [...new Set(this.list.map((v) => v.r).filter(Boolean))]
      .map((r) => [r, tRegion(r)])
      .sort((a, b) => a[1].localeCompare(b[1], 'zh-CN'));
    if (this.el.region) {
      this.el.region.innerHTML =
        '<option value="">全部地区</option>' +
        regions.map(([r, zh]) => `<option value="${esc(r)}">${esc(zh)}</option>`).join('');
    }

    this._bind();
    this._renderLegend();
    this._renderTimelineEvents();
    setTimeout(() => this.renderDaily(), 1800);
    this.renderList();
    this._loadVideos();
  }

  _bind() {
    const { el } = this;

    let searchTimer = 0;
    el.search.addEventListener('input', () => {
      this.query = el.search.value;
      clearTimeout(searchTimer);
      searchTimer = setTimeout(() => this.renderList(), 120);
    });

    for (const tab of el.tabs) {
      tab.addEventListener('click', () => {
        this.tab = tab.dataset.tab;
        for (const t of el.tabs) t.classList.toggle('is-active', t === tab);
        this.renderList();
      });
    }

    el.country.addEventListener('change', () => {
      this.filters.country = el.country.value;
      this.renderList();
    });
    el.activity.addEventListener('change', () => {
      this.filters.activity = el.activity.value;
      this.renderList();
    });
    el.region?.addEventListener('change', () => {
      this.filters.region = el.region.value;
      this.renderList();
    });
    el.elevation?.addEventListener('change', () => {
      this.filters.elevation = el.elevation.value;
      this.renderList();
    });
    el.timelineWindow?.addEventListener('change', () => {
      this.onTimelineWindow?.(el.timelineWindow.value);
    });
    el.markerEncoding?.addEventListener('change', () => {
      this.encoding = el.markerEncoding.value;
      this._renderLegend();
      this.onEncodingChange?.(this.encoding);
    });
    el.layerMode?.addEventListener('change', () => {
      this.onLayerModeChange?.(el.layerMode.value);
    });
    el.filterReset.addEventListener('click', () => {
      this.query = '';
      el.search.value = '';
      this.filters = { country: '', activity: '', region: '', elevation: '' };
      el.country.value = '';
      el.activity.value = '';
      if (el.region) el.region.value = '';
      if (el.elevation) el.elevation.value = '';
      this.tab = 'featured';
      for (const t of el.tabs) t.classList.toggle('is-active', t.dataset.tab === 'featured');
      this.renderList();
    });

    el.list.addEventListener('click', (e) => {
      const more = e.target.closest('.list-more');
      if (more) {
        more.remove();
        this._appendItems();
        return;
      }
      const item = e.target.closest('.item');
      if (item) this.onSelect(this.list.find((v) => v.id === item.dataset.id));
    });

    el.detail.addEventListener('click', (e) => {
      const viewTab = e.target.closest('[data-detail-tab]');
      if (viewTab) {
        this.setDetailView(viewTab.dataset.detailTab);
        return;
      }
      if (e.target.closest('[data-action="close"]')) {
        this.onClose();
        return;
      }
      if (e.target.closest('[data-action="locate"]')) {
        const v = this.list.find((x) => x.id === this.selectedId);
        if (v) this.onLocate(v);
      }
      if (e.target.closest('[data-action="terrain"]')) {
        const v = this.list.find((x) => x.id === this.selectedId);
        if (v) this.onTerrain?.(v);
      }
      if (e.target.closest('[data-action="archive"]')) {
        this.openArchive(this.selectedId);
        return;
      }
      if (e.target.closest('[data-action="compare"]')) {
        this.openDataModal(this.selectedId);
        return;
      }
      if (e.target.closest('[data-action="copy-link"]')) {
        const btn = e.target.closest('[data-action="copy-link"]');
        this._copyShareLink(btn);
      }
    });

    el.detail.addEventListener(
      'error',
      (e) => {
        if (e.target.tagName === 'IMG') {
          const fig = e.target.closest('.photo');
          if (fig) fig.outerHTML = '<div class="video-placeholder">照片加载失败，可前往 GVP 页面查看。</div>';
        }
        if (e.target.tagName === 'VIDEO') {
          const video = e.target;
          const current = video.getAttribute('src');
          if (!video.dataset.fallbackDone) {
            const legacy = legacyVideoUrl(current);
            if (legacy && legacy !== current) {
              video.dataset.fallbackDone = '1';
              video.src = legacy;
              video.load();
              return;
            }
          }
          const card = video.closest('.video-card');
          if (card) card.outerHTML = '<div class="video-placeholder">视频暂时无法加载，请稍后重试。</div>';
        }
      },
      true
    );

    document.getElementById('btn-sidebar').addEventListener('click', () => {
      el.sidebar.classList.toggle('is-open');
    });

    document.getElementById('btn-video').addEventListener('click', () => this.openVideoModal());
    document.getElementById('video-close').addEventListener('click', () => this.closeVideoModal());
    document.getElementById('toggle-audio').addEventListener('click', (e) => {
      const btn = e.currentTarget;
      this.ambient = this.ambient || createAmbientAudio();
      const on = this.ambient.toggle();
      btn.classList.toggle('is-on', on);
      btn.setAttribute('aria-pressed', String(on));
    });
    document.getElementById('btn-wander').addEventListener('click', () => this.onWander?.());
    document.getElementById('btn-quiz').addEventListener('click', () => this.openQuiz());
    document.getElementById('btn-passport').addEventListener('click', () => this.openPassport());
    document.getElementById('btn-glossary').addEventListener('click', () => this.openGlossary());
    document.getElementById('btn-insights').addEventListener('click', () => this.openDataModal());
    document.getElementById('data-close').addEventListener('click', () => { el.dataModal.hidden = true; });
    document.getElementById('glossary-close').addEventListener('click', () => { el.glossaryModal.hidden = true; });
    document.getElementById('passport-close').addEventListener('click', () => { el.passportModal.hidden = true; });
    document.getElementById('quiz-close').addEventListener('click', () => { el.quizModal.hidden = true; });
    document.getElementById('archive-close').addEventListener('click', () => { el.archiveModal.hidden = true; });
    for (const modal of [el.glossaryModal, el.passportModal, el.quizModal, el.archiveModal]) {
      modal.addEventListener('click', (e) => {
        if (e.target === modal) modal.hidden = true;
      });
    }
    el.passportBody.addEventListener('click', (e) => this._onPassportAction(e));
    el.quizBody.addEventListener('click', (e) => this._onQuizAction(e));
    el.archiveBody.addEventListener('click', (e) => this._onArchiveAction(e));
    el.dailyContent.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-daily-mystery]');
      if (btn) this.openArchive(btn.dataset.dailyMystery);
    });

    el.btnTour?.addEventListener('click', () => this.onTourToggle?.());
    document.getElementById('btn-story-scroll')?.addEventListener('click', () => this.onStoryScrollToggle?.());
    document.getElementById('btn-present')?.addEventListener('click', () => this.onPresentToggle?.());
    document.getElementById('featured-stories')?.addEventListener('click', (e) => {
      const card = e.target.closest('[data-story-index]');
      if (card) this.onStoryChapter?.(Number(card.dataset.storyIndex));
    });
    el.tourPrev?.addEventListener('click', () => this.onTourPrev?.());
    el.tourNext?.addEventListener('click', () => this.onTourNext?.());
    el.tourCard?.addEventListener('click', (e) => {
      if (e.target.closest('[data-tour-close]')) {
        this.onTourClose?.();
        return;
      }
      const dot = e.target.closest('[data-tour-step]');
      if (dot) this.onTourStep?.(Number(dot.dataset.tourStep));
    });
    el.dataModal.addEventListener('click', (e) => {
      if (e.target === el.dataModal) el.dataModal.hidden = true;
    });
    el.dataBody.addEventListener('change', (e) => {
      const side = e.target.dataset.compare;
      if (side !== 'a' && side !== 'b') return;
      this.compareIds[side === 'a' ? 0 : 1] = e.target.value;
      this._renderCompare();
    });
    el.modal.addEventListener('click', (e) => {
      if (e.target === el.modal) this.closeVideoModal();
    });
    el.videoTabs.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-clip]');
      if (btn) this._playClip(this.clips.find((c) => c.id === btn.dataset.clip));
    });
    el.player.addEventListener('error', () => {
      const player = el.player;
      const current = player.getAttribute('src');
      if (!player.dataset.fallbackDone) {
        const legacy = legacyVideoUrl(current);
        if (legacy && legacy !== current) {
          player.dataset.fallbackDone = '1';
          player.src = legacy;
          player.load();
          player.play().catch(() => {});
          return;
        }
      }
      player.hidden = true;
      el.videoEmpty.hidden = false;
      el.videoEmpty.textContent = '视频暂时无法加载，请稍后重试。';
    });

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        const terrainModal = document.getElementById('terrain-modal');
        if (terrainModal && !terrainModal.hidden) this.onTerrainClose?.();
        else if (el.tourCard && !el.tourCard.hidden) this.onTourClose?.();
        else if (!el.archiveModal.hidden) el.archiveModal.hidden = true;
        else if (!el.quizModal.hidden) el.quizModal.hidden = true;
        else if (!el.passportModal.hidden) el.passportModal.hidden = true;
        else if (!el.glossaryModal.hidden) el.glossaryModal.hidden = true;
        else if (!el.dataModal.hidden) el.dataModal.hidden = true;
        else if (!el.modal.hidden) this.closeVideoModal();
        else if (this.detailOpen) this.onClose();
        return;
      }
      const typing = e.target?.closest?.('input, textarea, select, [contenteditable="true"]');
      if (!typing && (e.key === '/' || e.key === '?')) {
        e.preventDefault();
        if (e.key === '?') this.openGlossary();
        else {
          el.dataModal.hidden = true;
          el.glossaryModal.hidden = true;
          el.search.focus();
        }
        return;
      }
      // 弹窗打开时把 Tab 焦点限制在当前弹窗内
      if (e.key === 'Tab') {
        const storyScroll = document.getElementById('story-scroll');
        const terrainModal = document.getElementById('terrain-modal');
        const dialog = !el.modal.hidden
          ? el.modal
          : !el.archiveModal.hidden
            ? el.archiveModal.querySelector('.data-dialog')
            : !el.quizModal.hidden
              ? el.quizModal.querySelector('.data-dialog')
            : !el.passportModal.hidden
              ? el.passportModal.querySelector('.data-dialog')
              : !el.glossaryModal.hidden
                ? el.glossaryModal.querySelector('.data-dialog')
            : !el.dataModal.hidden
              ? el.dataModal.querySelector('.data-dialog')
              : storyScroll && !storyScroll.hidden
              ? storyScroll
              : terrainModal && !terrainModal.hidden
                ? terrainModal.querySelector('.terrain-dialog')
                : null;
        if (!dialog) return;
        const focusables = [...dialog.querySelectorAll(
          'button:not([disabled]), video[controls], a[href], input, select, [tabindex]:not([tabindex="-1"])'
        )].filter((node) => node.offsetParent !== null);
        if (!focusables.length) return;
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    });
  }

  _renderLegend() {
    const meta = this.meta;
    const definitions = meta?.definitions || [
      ['活动强度', '按最近一次喷发年份分区间展示，不是 VEI 或危险等级。'],
      ['VEI', '仅为公开史实明确的事件标注，未标注不代表规模小。']
    ];
    const caveats = meta?.caveats || ['数据不是实时喷发监测；当前活动请查阅 GVP 周报。'];
    const legendItems = this.encoding === 'evidence'
      ? [
          ['有喷发观测记录', '#ff3d2e'], ['喷发年代已测定', '#ff8a1f'],
          ['证据可信', '#ffc83d'], ['证据存疑', '#93a1b5'], ['全新世扰动', '#5b8fff']
        ]
      : this.encoding === 'type'
        ? [
            ['层状火山', '#ff6a3d'], ['盾状火山', '#5b8fff'], ['破火山口', '#ffc83d'],
            ['火山场', '#8ef0c0'], ['其他类型', '#c9a7ff']
          ]
        : ACTIVITY_CLASSES.map((c) => [c.label, c.color]);
    const modeInfo = ENCODING_MODES.find((m) => m.key === this.encoding) || ENCODING_MODES[0];
    this.el.legend.innerHTML = `
      <div class="legend-mode">${esc(modeInfo.label)} · ${esc(modeInfo.hint)}</div>
      <div class="legend-list">
        ${legendItems.map(([label, color]) => `<div class="legend-item"><span class="dot" style="background:${color};color:${color}"></span>${esc(label)}</div>`).join('')}
      </div>
      <details class="legend-note">
        <summary>口径与来源 · ${esc(DATA_TERMS.notRealtime)}</summary>
        <div class="legend-note-body">
          <p>${esc(meta?.source?.note || '数据来源：史密森尼全球火山计划（GVP）公开数据。')}</p>
          <dl>${definitions.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl>
          <p>图层：${LAYER_MODES.map((m) => `${esc(m.label)}（${esc(m.hint)}）`).join('；')}</p>
          <p class="legend-caveat">${esc(DATA_TERMS.caveat)}：${caveats.map((c) => esc(c)).join(' ')}</p>
          <a href="${esc(meta?.source?.url || 'https://volcano.si.edu/')}" target="_blank" rel="noopener noreferrer">${esc(DATA_TERMS.source)}：${esc(meta?.source?.nameZh || 'GVP')} ↗</a>
        </div>
      </details>`;
  }

  /** 在时间轴刻度层叠加著名喷发事件节点 */
  _renderTimelineEvents() {
    const host = this.el.timelineEvents;
    const range = document.getElementById('timeline-range');
    if (!host || !range) return;
    const min = Number(range.min);
    const max = Number(range.max);
    host.innerHTML = TIMELINE_EVENTS.map((event, index) => {
      const left = ((event.year - min) / Math.max(1, max - min)) * 100;
      return `
        <button
          class="timeline-event"
          type="button"
          style="left:${Math.max(0, Math.min(100, left))}%"
          data-timeline-event="${index}"
          title="${esc(event.yearLabel)} · ${esc(event.label)}"
          aria-label="${esc(event.yearLabel)} ${esc(event.label)}"
        ><span></span></button>`;
    }).join('');
    host.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-timeline-event]');
      if (!btn) return;
      const event = TIMELINE_EVENTS[Number(btn.dataset.timelineEvent)];
      if (event) this.onTimelineEvent?.(event);
    });
  }

  /** 生成滚动叙事章节内容；图片复用详情数据，不新增请求 */
  renderScrollStory(chapters, details = {}) {
    const host = document.querySelector('#story-scroll [data-story-content]');
    if (!host) return;
    this._storyChapters = chapters;
    host.innerHTML = chapters.map((chapter, index) => {
      const d = details[chapter.volcanoId];
      const photo = d?.p
        ? `<img src="${esc(d.p)}" alt="${esc(chapter.title)}" loading="lazy" referrerpolicy="no-referrer" onerror="this.style.display='none'" />`
        : '<div class="story-chapter-placeholder" aria-hidden="true"></div>';
      return `
        <section class="story-chapter ${index === 0 ? 'is-active' : ''}" data-story-chapter data-story-index="${index}">
          <div class="story-chapter-media">
            ${photo}
            <span class="story-chapter-year">${esc(chapter.yearLabel)}</span>
          </div>
          <div class="story-chapter-body">
            <p class="story-chapter-kicker">${esc(chapter.kicker || `第 ${index + 1} 章`)}</p>
            <h3>${esc(chapter.title)}</h3>
            <p class="story-chapter-subtitle">${esc(chapter.subtitle)}</p>
            <p class="story-chapter-lead">${esc(chapter.narrative)}</p>
            <ul>${chapter.events.map((e) => `<li><b>${esc(e.year)}</b><span>${esc(e.label)}</span></li>`).join('')}</ul>
            <p class="story-chapter-source">资料来源：${esc(chapter.source)}</p>
          </div>
        </section>`;
    }).join('');
  }

  /** 详情数据到位后，把故事章节的占位图替换为对应火山的实拍图 */
  updateScrollStoryDetails(details) {
    if (!details || !this._storyChapters?.length) return;
    const host = document.querySelector('#story-scroll [data-story-content]');
    if (!host) return;
    host.querySelectorAll('[data-story-chapter]').forEach((section, index) => {
      const chapter = this._storyChapters[index];
      const photo = details[chapter?.volcanoId]?.p;
      if (!photo) return;
      const media = section.querySelector('.story-chapter-media');
      const placeholder = media?.querySelector('.story-chapter-placeholder');
      if (!placeholder) return;
      const img = document.createElement('img');
      img.src = photo;
      img.alt = chapter.title;
      img.loading = 'lazy';
      img.referrerPolicy = 'no-referrer';
      img.onerror = () => img.remove();
      placeholder.replaceWith(img);
    });
  }

  /** 精选故事卡与每日聚焦：按本地日期稳定选择，不制造实时喷发含义 */
  renderFeaturedStories(chapters) {
    const host = document.getElementById('featured-stories');
    if (!host || !chapters.length) return;
    const now = new Date();
    const key = `${now.getFullYear()}-${now.getMonth() + 1}-${now.getDate()}`;
    let hash = 0;
    for (const ch of key) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
    const dailyIndex = hash % chapters.length;
    const card = (chapter, index, label) => `
      <button class="featured-story ${label === '今日聚焦' ? 'is-daily' : ''}" type="button" data-story-index="${index}" title="${esc(chapter.shareSummary || chapter.title)}">
        <span>${esc(label)}</span>
        <b>${esc(chapter.title)}</b>
        <small>${esc(chapter.yearLabel)} · ${esc(chapter.subtitle)}</small>
      </button>`;
    const daily = chapters[dailyIndex];
    const rest = chapters.filter((_, i) => i !== dailyIndex).slice(0, 3);
    host.innerHTML = card(daily, dailyIndex, '今日聚焦') + rest.map((chapter) => {
      const index = chapters.indexOf(chapter);
      return card(chapter, index, '精选');
    }).join('');
  }

  /** 设置统计文字，数字带滚动入场动画 */
  setStats(text) {
    const el = this.el.stats;
    // 拆出数字与文字，逐帧插值让数字滚动到目标值
    const parts = String(text).split(/(\d+)/);
    const numbers = parts.filter((p) => /^\d+$/.test(p)).map(Number);
    if (!numbers.length || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      el.textContent = text;
      return;
    }
    const start = performance.now();
    const dur = 1100;
    const ease = (t) => 1 - Math.pow(1 - t, 3);
    const frame = (now) => {
      const t = Math.min((now - start) / dur, 1);
      const e = ease(t);
      let idx = 0;
      el.innerHTML = parts.map((p) => {
        if (/^\d+$/.test(p)) {
          const target = numbers[idx++];
          return `<b class="stat-num">${Math.round(target * e)}</b>`;
        }
        return p;
      }).join('');
      if (t < 1) requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  }

  setAutoRotate(on) {
    this.el.rotate.classList.toggle('is-on', on);
    this.el.rotate.setAttribute('aria-pressed', String(on));
  }

  /** 切换详情面板的概览 / 故事视图 */
  setDetailView(view) {
    const target = view === 'story' ? 'story' : 'overview';
    this.detailView = target;
    for (const tab of this.el.detail.querySelectorAll('[data-detail-tab]')) {
      const active = tab.dataset.detailTab === target;
      tab.classList.toggle('is-active', active);
      tab.setAttribute('aria-selected', String(active));
    }
    for (const pane of this.el.detail.querySelectorAll('[data-detail-view]')) {
      pane.hidden = pane.dataset.detailView !== target;
    }
    this.onLayoutChange?.();
  }

  setTourButtonActive(active) {
    if (!this.el.btnTour) return;
    this.el.btnTour.classList.toggle('is-on', Boolean(active));
    this.el.btnTour.setAttribute('aria-pressed', String(Boolean(active)));
  }

  /* ---------- 列表 ---------- */

  /** 生成当前列表筛选谓词，同时供图层过滤复用 */
  _filterPredicate() {
    const q = this.query.trim().toLowerCase();
    const { country, activity, region, elevation } = this.filters;
    return (v) => {
      // 搜索优先于标签页（保持原有语义），筛选条件与两者叠加
      if (q) {
        if (!v._s.includes(q)) return false;
      } else if (this.tab === 'featured' && !v.ft) {
        return false;
      } else if (this.tab === 'recent' && !(v.y !== null && v.y >= 2000)) {
        return false;
      }
      if (country && v.c !== country) return false;
      if (activity && activityClass(v.y).key !== activity) return false;
      if (region && v.r !== region) return false;
      if (elevation && elevationBand(v.el)?.key !== elevation) return false;
      return true;
    };
  }

  renderList() {
    const predicate = this._filterPredicate();
    this.filtered = this.list.filter(predicate);
    this.onFilterChange?.(predicate);
    this.rendered = 0;
    this.el.list.innerHTML = '';
    this.el.list.scrollTop = 0;
    this._appendItems();
  }

  _appendItems() {
    const { list } = this.el;
    const slice = this.filtered.slice(this.rendered, this.rendered + PAGE_SIZE);
    const frag = document.createDocumentFragment();
    for (const v of slice) {
      const cls = activityClass(v.y);
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'item';
      btn.dataset.id = v.id;
      btn.setAttribute('role', 'listitem');
      btn.innerHTML = `
        <span class="dot" style="background:${cls.color};color:${cls.color}"></span>
        <span class="item-main">
          <span class="item-name">${esc(v.zh || v.n)}${v.zh ? `<small>${esc(v.n)}</small>` : ''}</span>
          <span class="item-sub">${esc(tCountry(v.c))} · 最近喷发 ${esc(formatYear(v.y))}</span>
        </span>`;
      if (v.id === this.selectedId) btn.classList.add('is-active');
      frag.appendChild(btn);
    }
    this.rendered += slice.length;
    list.appendChild(frag);

    if (this.rendered < this.filtered.length) {
      const more = document.createElement('button');
      more.type = 'button';
      more.className = 'list-more';
      more.textContent = `加载更多（还有 ${this.filtered.length - this.rendered} 座）`;
      list.appendChild(more);
    } else if (this.filtered.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'list-empty';
      empty.textContent = '没有找到匹配的火山';
      list.appendChild(empty);
    }
  }

  _highlightSelected(scroll) {
    for (const item of this.el.list.querySelectorAll('.item')) {
      const active = item.dataset.id === this.selectedId;
      item.classList.toggle('is-active', active);
      if (active && scroll) item.scrollIntoView({ block: 'nearest' });
    }
  }

  /* ---------- 详情面板 ---------- */

  select(v, { scroll = true } = {}) {
    this.selectedId = v ? v.id : null;
    this.currentV = v || null;
    if (v) {
      this.passport = addVisited(this.passport, v.id);
      const result = markBadges(this.passport, this.list);
      this.passport = result.passport;
      savePassport(this.passport);
      if (result.fresh.length) this.showToast(`解锁徽章：${result.fresh.map((b) => b.name).join('、')}`);
    }
    this._highlightSelected(scroll);
    this.el.sidebar.classList.remove('is-open');

    if (!v) {
      this.detailOpen = false;
      document.body.classList.remove('detail-open');
      this.el.detail.classList.remove('is-open');
      this.el.detail.setAttribute('aria-hidden', 'true');
      this.el.label.hidden = true;
      return;
    }

    const token = ++this.renderToken;
    this.detailOpen = true;
    document.body.classList.add('detail-open');
    this.detailView = 'overview';
    this.el.detail.innerHTML = this._detailHtml(v);
    this._renderSimilar(v);
    this.el.detail.classList.add('is-open');
    this.el.detail.setAttribute('aria-hidden', 'false');
    this.el.detail.querySelector('.detail-body').scrollTop = 0;
    this.el.label.innerHTML = `${esc(v.zh || v.n)}${v.zh ? `<small>${esc(v.n)}</small>` : ''}`;
    this.onLayoutChange?.();

    this.loadDetails()
      .then((details) => {
        this.details = details;
        const d = details[v.id];
        if (token !== this.renderToken) return;
        this._fillDetail(v, d);
      })
      .catch((err) => {
        console.warn('详情数据加载失败：', err);
      });
  }

  _detailHtml(v) {
    const cls = activityClass(v.y);
    const osm = `https://www.openstreetmap.org/?mlat=${v.la}&mlon=${v.lo}#map=11/${v.la}/${v.lo}`;
    const gmaps = `https://www.google.com/maps/search/?api=1&query=${v.la},${v.lo}`;
    const amap = amapUrl(v.la, v.lo, v.zh || v.n);
    const gvp = `https://volcano.si.edu/volcano.cfm?vn=${v.id}`;
    const facts = [
      ['海拔', formatElevation(v.el)],
      ['最近喷发', formatYear(v.y)],
      ['火山类型', tType(v.t)],
      ['经纬度', formatCoords(v.la, v.lo)],
      ['构造背景', translateTectonic(v.ts), true],
      ['主要岩石', tRock(v.rock)],
      ['地貌类型', tLandform(v.lf)],
      ['活动证据', tEvidence(v.ev)],
      ['所属火山区', `${tRegion(v.r)}${v.sr ? ` · ${tSubregion(v.sr)}` : ''}`, true]
    ];

    return `
      <header class="detail-head">
        <div>
          <p class="detail-kicker">${esc(tCountry(v.c))} · ${esc(tRegion(v.r))}</p>
          <h2>${esc(v.zh || v.n)}</h2>
          ${v.zh ? `<p class="detail-en">${esc(v.n)}</p>` : ''}
          <span class="detail-score" title="探索价值分：综合喷发年代、证据、海拔与类型稀有度">探索价值 ${activityScore(v)}</span>
        </div>
        <button class="icon-btn" type="button" data-action="close" aria-label="关闭详情">×</button>
      </header>
      <div class="detail-body">
        <div class="detail-tabs" role="tablist" aria-label="详情视图">
          <button class="detail-tab is-active" type="button" data-detail-tab="overview" role="tab" aria-selected="true">概览</button>
          <button class="detail-tab" type="button" data-detail-tab="story" role="tab" aria-selected="false">火山故事</button>
        </div>
        <div class="detail-view" data-detail-view="overview">
          <div data-slot="photo"></div>
          <div class="actions">
            <button class="btn btn-primary" type="button" data-action="locate">定位到此处</button>
            <button class="btn btn-terrain" type="button" data-action="terrain">看 3D 地形</button>
            <button class="btn btn-ghost" type="button" data-action="archive">深度档案</button>
            <button class="btn btn-ghost" type="button" data-action="compare">对比</button>
            <button class="btn btn-ghost" type="button" data-action="copy-link">复制链接</button>
            <a class="btn btn-ghost" href="${amap}" target="_blank" rel="noopener noreferrer">高德地图</a>
            <a class="btn btn-ghost" href="${osm}" target="_blank" rel="noopener noreferrer">OpenStreetMap</a>
            <a class="btn btn-ghost" href="${gmaps}" target="_blank" rel="noopener noreferrer">Google 地图</a>
            <a class="btn btn-ghost" href="${gvp}" target="_blank" rel="noopener noreferrer">GVP 页面</a>
          </div>
          ${this._chinaLinksHtml(v)}
          <dl class="facts">
            ${facts
              .map(([k, val, wide]) => `<div${wide ? ' class="wide"' : ''}><dt>${k}</dt><dd>${esc(val)}</dd></div>`)
              .join('')}
          </dl>
          <div data-slot="intro"></div>
          <div data-slot="media"></div>
          <div data-slot="similar"></div>
          <div data-slot="summary"></div>
          <p class="note">
            数据来源：史密森尼全球火山计划（GVP）全新世火山数据库。标记颜色表示最近一次喷发的时间：<span style="color:${cls.color}">${cls.label}</span>。
          </p>
        </div>
        <div class="detail-view" data-detail-view="story" hidden>
          <div data-slot="story"></div>
        </div>
      </div>`;
  }

  /** 打开数据洞察弹窗（首次打开时生成图表） */
  openDataModal(focusId) {
    const el = this.el;
    if (focusId) {
      this.compareIds[0] = focusId;
      if (this.compareIds[1] === focusId) {
        this.compareIds[1] = this.list.find((v) => v.id !== focusId)?.id;
      }
    }
    if (!el.dataBody.dataset.ready) {
      el.dataBody.innerHTML = this._buildDataCharts();
      el.dataBody.dataset.ready = '1';
    }
    this._renderCompare();
    this.loadDetails()
      .then((details) => {
        this.details = details;
        if (!el.dataModal.hidden) this._renderCompare();
      })
      .catch(() => {});
    el.dataModal.hidden = false;
    document.getElementById('data-close').focus();
  }

  /** 知识词典与快捷键：首次打开时生成，之后直接复用 */
  openGlossary() {
    const el = this.el;
    if (!el.glossaryBody.dataset.ready) {
      el.glossaryBody.innerHTML = `
        <section class="data-card data-card-wide">
          <h3>数据术语 <small>读懂地图上的每一个标记</small></h3>
          <div class="glossary-grid">
            ${GLOSSARY.map((item) => `
              <article class="glossary-item">
                <h4>${esc(item.term)}</h4>
                <span class="glossary-en">${esc(item.en)}</span>
                <p>${esc(item.text)}</p>
              </article>`).join('')}
          </div>
        </section>
        <section class="data-card data-card-wide">
          <h3>键盘快捷键</h3>
          <div class="shortcut-list">
            ${SHORTCUTS.map(([key, label]) => `
              <div class="shortcut-row"><kbd>${esc(key)}</kbd><span>${esc(label)}</span></div>`).join('')}
          </div>
        </section>`;
      el.glossaryBody.dataset.ready = '1';
    }
    el.glossaryModal.hidden = false;
    document.getElementById('glossary-close').focus();
  }

  _renderSimilar(v) {
    const slot = this.el.detail.querySelector('[data-slot="similar"]');
    if (!slot) return;
    const similar = similarVolcanoes(v, this.list, 4);
    if (!similar.length) return;
    slot.innerHTML = `
      <section class="block similar-block">
        <h3>相似火山</h3>
        <div class="similar-list">
          ${similar.map((s) => `
            <button class="similar-item" type="button" data-similar="${esc(s.id)}">
              <span class="similar-dot" style="background:${activityClass(s.y).color}"></span>
              <span><b>${esc(s.zh || s.n)}</b><small>${esc(tCountry(s.c))} · ${esc(tType(s.t))}</small></span>
            </button>`).join('')}
        </div>
      </section>`;
    slot.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-similar]');
      if (!btn) return;
      const target = this.list.find((x) => x.id === btn.dataset.similar);
      if (target) this.onSelect?.(target);
    });
  }

  /** 每日一谜与冷知识：内容模块在首屏之后按需加载 */
  async renderDaily() {
    const host = this.el.dailyContent;
    if (!host) return;
    try {
      const [triviaMod, narrativeMod] = await Promise.all([
        import('./trivia.js'),
        import('./narrative.js')
      ]);
      const fact = triviaMod.getDailyTrivia();
      const mystery = narrativeMod.getDailyMystery();
      host.innerHTML = `
        <div class="daily-card">
          <span class="daily-tag">冷知识 · ${esc(fact?.category || '火山')}</span>
          <p>${esc(fact?.text || '')}</p>
        </div>
        <button class="daily-card daily-mystery" type="button" data-daily-mystery="${esc(mystery?.volcanoId || '')}">
          <span class="daily-tag">每日一谜</span>
          <b>${esc(mystery?.question || '今天的谜题')}</b>
          <small>翻开档案 →</small>
        </button>`;
    } catch (err) {
      console.warn(err);
    }
  }

  /** 深度档案：叙事数据在点击后才加载，首屏不背这部分体积 */
  async openArchive(volcanoId, { mysteryId } = {}) {
    const el = this.el;
    el.archiveModal.hidden = false;
    el.archiveBody.innerHTML = '<div class="video-placeholder">正在翻开档案…</div>';
    document.getElementById('archive-close').focus();
    try {
      const mod = await import('./narrative.js');
      const archive = mod.getArchive(volcanoId);
      const mystery = mysteryId ? mod.MYSTERIES.find((m) => m.id === mysteryId) : null;
      if (!archive && !mystery) {
        el.archiveBody.innerHTML = '<div class="video-placeholder">这座火山暂无深度档案，换一座试试。</div>';
        return;
      }
      document.getElementById('archive-title').textContent = archive?.title || '未解之谜';
      document.getElementById('archive-sub').textContent = archive
        ? `${archive.hook} · 非实时历史资料`
        : '非实时历史资料';
      const volcano = this.list.find((v) => v.id === (archive?.volcanoId || mystery?.volcanoId));
      el.archiveBody.innerHTML = `
        ${volcano ? `
          <div class="archive-lead">
            <button class="btn btn-ghost" type="button" data-archive-locate>在地图上查看 ${esc(volcano.zh || volcano.n)}</button>
            <p>${esc(archive?.lead || '')}</p>
          </div>` : ''}
        ${(archive?.chapters || []).map((c, i) => `
          <details class="archive-chapter" ${i === 0 ? 'open' : ''}>
            <summary><span>${esc(c.time)}</span><b>${esc(c.title)}</b></summary>
            <p>${esc(c.body)}</p>
            <p class="archive-insight">${esc(c.insight)}</p>
          </details>`).join('')}
        ${archive?.monologue ? `
          <section class="block"><h3>如果火山会说话</h3><p class="monologue">${esc(archive.monologue)}</p></section>` : ''}
        <section class="block">
          <h3>未解之谜</h3>
          <p>${esc(mystery?.body || archive?.mystery || '暂无相关谜题。')}</p>
        </section>
        <p class="note">资料来源：${esc(archive?.source || 'GVP 与公开地质资料')}。内容为历史与地质科普，不代表实时活动状态。</p>`;
    } catch (err) {
      console.warn(err);
      el.archiveBody.innerHTML = '<div class="video-placeholder">档案加载失败，请稍后重试。</div>';
    }
  }

  _onArchiveAction(e) {
    if (e.target.closest('[data-archive-locate]')) {
      this.el.archiveModal.hidden = true;
      if (this.currentV) this.onSelect?.(this.currentV);
    }
  }

  showToast(message) {
    const el = this.el.toast;
    el.innerHTML = message;
    el.hidden = false;
    clearTimeout(this._toastTimer);
    this._toastTimer = setTimeout(() => { el.hidden = true; }, 4200);
  }

  openPassport() {
    this._renderPassport();
    this.el.passportModal.hidden = false;
    document.getElementById('passport-close').focus();
  }

  _renderPassport() {
    const stats = passportStats(this.passport, this.list);
    const badges = evaluateBadges(this.passport, this.list);
    const oldest = Number.isFinite(stats.oldest) ? stats.oldest : '—';
    this.el.passportBody.innerHTML = `
      <section class="passport-hero">
        <div class="passport-level"><span>${stats.level}</span></div>
        <div>
          <h3>等级 ${stats.level} · 火山探索者</h3>
          <p>已探索 ${stats.count} 座火山，跨越 ${stats.regions} 个火山区、${stats.countries} 个国家/地区。每 5 座提升一级，继续发现新的火山吧。</p>
        </div>
      </section>
      <div class="passport-stats">
        <div class="passport-stat"><b>${stats.count}</b><span>已探索火山</span></div>
        <div class="passport-stat"><b>${stats.countries}</b><span>国家 / 地区</span></div>
        <div class="passport-stat"><b>${stats.highest ? Math.round(stats.highest) + ' m' : '—'}</b><span>最高海拔</span></div>
        <div class="passport-stat"><b>${oldest}</b><span>最早喷发年份</span></div>
      </div>
      <section class="data-card data-card-wide">
        <h3>成就徽章 <small>${badges.filter((b) => b.unlocked).length} / ${badges.length} 已解锁</small></h3>
        <div class="badge-grid">
          ${badges.map((b) => `
            <article class="badge ${b.unlocked ? '' : 'is-locked'}">
              <div class="badge-head"><span class="badge-icon">${b.unlocked ? '✦' : '◇'}</span><b>${esc(b.name)}</b></div>
              <p>${esc(b.desc)}</p>
              <div class="badge-track"><i style="width:${Math.round(b.current / b.target * 100)}%"></i></div>
              <small>${b.current} / ${b.target}${b.unlocked ? ' · 已解锁' : ''}</small>
            </article>`).join('')}
        </div>
      </section>
      <div class="passport-actions">
        <button class="btn btn-primary" type="button" data-passport-wander>随机发现一座火山</button>
        <button class="btn btn-ghost" type="button" data-passport-quiz>开始侦探挑战</button>
        <button class="btn btn-ghost" type="button" data-passport-reset>重置进度</button>
      </div>`;
  }

  _onPassportAction(e) {
    if (e.target.closest('[data-passport-wander]')) {
      this.el.passportModal.hidden = true;
      this.onWander?.();
      return;
    }
    if (e.target.closest('[data-passport-quiz]')) {
      this.el.passportModal.hidden = true;
      this.openQuiz();
      return;
    }
    if (e.target.closest('[data-passport-reset]')) {
      if (!window.confirm('确定清空探索记录与徽章吗？')) return;
      this.passport = emptyPassport();
      savePassport(this.passport);
      this._renderPassport();
      this.showToast('火山护照已重置');
    }
  }

  openQuiz() {
    this.quiz = { questions: buildQuiz(this.list, { count: 5 }), index: 0, correct: 0, answered: false };
    this.el.quizModal.hidden = false;
    this._renderQuiz();
    document.getElementById('quiz-close').focus();
  }

  _renderQuiz() {
    const q = this.quiz;
    if (!q) return;
    const host = this.el.quizBody;
    if (q.index >= q.questions.length) {
      const passed = q.correct >= 4;
      host.innerHTML = `
        <div class="quiz-score">
          <b>${q.correct} / ${q.questions.length}</b>
          <p>${passed ? '出色的侦探！已解锁“火山侦探”徽章。' : '再来一次，答对 4 题就能解锁徽章。'}</p>
          <p>历史最佳：${this.passport.quizBest || 0} 题</p>
        </div>
        <div class="quiz-feedback-actions">
          <button class="btn btn-primary" type="button" data-quiz-restart>再玩一次</button>
          <button class="btn btn-ghost" type="button" data-quiz-passport>查看护照</button>
        </div>`;
      return;
    }
    const current = q.questions[q.index];
    host.innerHTML = `
      <div class="quiz-progress">
        <i><b style="width:${Math.round(q.index / q.questions.length * 100)}%"></b></i>
        <span>第 ${q.index + 1} / ${q.questions.length} 题 · 答对 ${q.correct}</span>
      </div>
      <div class="quiz-clues">
        ${current.clues.map(([k, v]) => `<div class="quiz-clue"><span>${esc(k)}</span><b>${esc(v)}</b></div>`).join('')}
      </div>
      <div class="quiz-options">
        ${current.options.map((o) => `<button class="quiz-option" type="button" data-quiz-option="${esc(o.id)}">${esc(o.name)}</button>`).join('')}
      </div>
      <div class="quiz-feedback" id="quiz-feedback" hidden></div>`;
  }

  _answerQuiz(id) {
    const q = this.quiz;
    if (!q || q.answered) return;
    q.answered = true;
    const question = q.questions[q.index];
    const correct = String(id) === String(question.answer);
    if (correct) q.correct += 1;
    for (const btn of this.el.quizBody.querySelectorAll('[data-quiz-option]')) {
      btn.disabled = true;
      if (String(btn.dataset.quizOption) === String(question.answer)) btn.classList.add('is-correct');
      else if (String(btn.dataset.quizOption) === String(id)) btn.classList.add('is-wrong');
    }
    const target = this.list.find((v) => v.id === question.answer);
    const feedback = this.el.quizBody.querySelector('#quiz-feedback');
    feedback.hidden = false;
    feedback.innerHTML = `
      ${correct ? '答对了！' : '差一点！'}这是 <b>${esc(target?.zh || target?.n || '未知火山')}</b>。
      ${target ? `位于${esc(tCountry(target.c))}，${esc(tType(target.t))}，海拔 ${esc(formatElevation(target.el))}。` : ''}
      <div class="quiz-feedback-actions">
        <button class="btn btn-ghost" type="button" data-quiz-locate>在地图上查看</button>
        <button class="btn btn-primary" type="button" data-quiz-next>${q.index >= q.questions.length - 1 ? '查看成绩' : '下一题'}</button>
      </div>`;
  }

  _onQuizAction(e) {
    const option = e.target.closest('[data-quiz-option]');
    if (option) { this._answerQuiz(option.dataset.quizOption); return; }
    if (e.target.closest('[data-quiz-next]')) {
      this.quiz.index += 1;
      this.quiz.answered = false;
      if (this.quiz.index >= this.quiz.questions.length) this._finishQuiz();
      else this._renderQuiz();
      return;
    }
    if (e.target.closest('[data-quiz-restart]')) { this.openQuiz(); return; }
    if (e.target.closest('[data-quiz-passport]')) {
      this.el.quizModal.hidden = true;
      this.openPassport();
      return;
    }
    if (e.target.closest('[data-quiz-locate]')) {
      const q = this.quiz.questions[this.quiz.index];
      const target = this.list.find((v) => v.id === q.answer);
      this.el.quizModal.hidden = true;
      if (target) this.onSelect?.(target);
    }
  }

  _finishQuiz() {
    if (this.quiz.correct > (this.passport.quizBest || 0)) {
      this.passport = { ...this.passport, quizBest: this.quiz.correct };
      const result = markBadges(this.passport, this.list);
      this.passport = result.passport;
      savePassport(this.passport);
      if (result.fresh.length) this.showToast(`解锁徽章：${result.fresh.map((b) => b.name).join('、')}`);
    }
    this._renderQuiz();
  }

  /** 生成统计图表 HTML：年代分布 / 类型占比 / 地区分布 */
  _buildDataCharts() {
    const list = this.list;
    const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

    // 1) 年代分布（近现代 1800+）
    const decades = {};
    list.forEach((v) => {
      if (typeof v.y !== 'number' || v.y < 1800) return;
      const d = Math.floor(v.y / 10) * 10;
      decades[d] = (decades[d] || 0) + 1;
    });
    const decEntries = Object.entries(decades).map(([y, n]) => [Number(y), n]).sort((a, b) => a[0] - b[0]);
    const decMax = Math.max(1, ...decEntries.map((e) => e[1]));

    // 2) 类型占比（合并归一）
    const typeRaw = {};
    list.forEach((v) => {
      let t = v.t || '未知';
      if (/^Stratovolcano/.test(t)) t = '成层火山';
      else if (/^Shield/.test(t)) t = '盾状火山';
      else if (/^Caldera/.test(t)) t = '破火山口';
      else if (/^Complex|^Compound/.test(t)) t = '复合火山';
      else if (/volcanic field/i.test(t)) t = '火山区';
      else if (/Lava dome/.test(t)) t = '熔岩穹丘';
      else if (/Cone|cone/.test(t)) t = '火山锥';
      else if (/Fissure|Crater|Maar/.test(t)) t = '裂隙/火口';
      else if (t === '未知' || t === 'null') t = '其他/不明';
      else t = '其他';
      typeRaw[t] = (typeRaw[t] || 0) + 1;
    });
    const typeEntries = Object.entries(typeRaw).sort((a, b) => b[1] - a[1]);
    const typeTotal = list.length;
    const palette = ['#ff6a3d', '#ffb37a', '#ff8f5e', '#5b8fff', '#8fc0ff', '#c9a24b', '#7f8a9c', '#9aa8bd'];

    // 环形图
    let acc = 0;
    const R = 54, C = 2 * Math.PI * R;
    const donutSegments = typeEntries.map(([, n], i) => {
      const frac = n / typeTotal;
      const dash = `${frac * C} ${C - frac * C}`;
      const offset = -acc * C;
      acc += frac;
      return `<circle cx="70" cy="70" r="${R}" fill="none" stroke="${palette[i % palette.length]}" stroke-width="16" stroke-dasharray="${dash}" stroke-dashoffset="${offset}" transform="rotate(-90 70 70)"><title>${n} 座</title></circle>`;
    }).join('');

    // 3) 地区分布 Top 6
    const regionRaw = {};
    list.forEach((v) => { if (v.r) regionRaw[v.r] = (regionRaw[v.r] || 0) + 1; });
    const regionEntries = Object.entries(regionRaw).sort((a, b) => b[1] - a[1]).slice(0, 6);
    const regionShort = (s) => {
      const zh = tRegion(s);
      return zh.replace(/火山地区?$/i, '').replace(/火山群$/, '');
    };
    const regionMax = Math.max(1, ...regionEntries.map((e) => e[1]));

    // 4) 活动强度分布：沿用现有最近喷发年份分级，不臆造 VEI
    const activityEntries = ACTIVITY_CLASSES.map((c) => ({
      ...c,
      n: list.filter((v) => activityClass(v.y).key === c.key).length
    }));
    const activityMax = Math.max(1, ...activityEntries.map((e) => e.n));

    // 5) 著名喷发事件：只对公开史实明确的事件展示 VEI
    const eventEntries = TIMELINE_EVENTS.map((event) => {
      const story = getVolcanoStory(event.volcanoId);
      const matched = story?.events?.find((item) => item.year === event.year);
      const volcano = list.find((v) => v.id === event.volcanoId);
      return {
        ...event,
        volcanoName: volcano ? (volcano.zh || volcano.n) : event.volcanoId,
        vei: matched?.vei ?? null
      };
    }).sort((a, b) => a.year - b.year);

    const compareOptions = (selected) => list
      .slice()
      .sort((a, b) => Number(Boolean(b.ft)) - Number(Boolean(a.ft)) || (b.y ?? -99999) - (a.y ?? -99999))
      .map((v) => `<option value="${esc(v.id)}"${v.id === selected ? ' selected' : ''}>${esc(v.zh || v.n)}</option>`)
      .join('');

    return `
      <div class="data-grid">
        <section class="data-card data-card-wide">
          <h3>近现代喷发活动 <small>1800 年至今，按十年统计</small></h3>
          <div class="bar-chart">
            ${decEntries.map(([y, n]) => `
              <div class="bar-item" title="${y}s：${n} 座">
                <div class="bar-track"><div class="bar-fill" style="height:${Math.max(4, (n / decMax) * 100)}%"></div></div>
                <span class="bar-label">${String(y).slice(2)}</span>
              </div>`).join('')}
          </div>
        </section>
        <section class="data-card">
          <h3>火山类型占比</h3>
          <div class="donut-wrap">
            <svg viewBox="0 0 140 140" class="donut" aria-label="火山类型占比环形图">
              ${donutSegments}
              <text x="70" y="66" text-anchor="middle" class="donut-num">${typeTotal}</text>
              <text x="70" y="84" text-anchor="middle" class="donut-cap">座火山</text>
            </svg>
            <ul class="donut-legend">
              ${typeEntries.map(([t, n], i) => `<li><i style="background:${palette[i % palette.length]}"></i><span>${esc(t)}</span><b>${n}</b></li>`).join('')}
            </ul>
          </div>
        </section>
        <section class="data-card">
          <h3>主要火山分布区</h3>
          <div class="region-chart">
            ${regionEntries.map(([r, n]) => `
              <div class="region-row">
                <span class="region-name" title="${esc(r)}">${esc(regionShort(r))}</span>
                <div class="region-track"><div class="region-fill" style="width:${(n / regionMax) * 100}%"></div></div>
                <b>${n}</b>
              </div>`).join('')}
          </div>
        </section>
        <section class="data-card">
          <h3>活动强度分布 <small>按最近一次喷发年份</small></h3>
          <div class="region-chart">
            ${activityEntries.map((c) => `
              <div class="region-row">
                <span class="region-name">${esc(c.label)}</span>
                <div class="region-track"><div class="region-fill" style="width:${(c.n / activityMax) * 100}%;background:${c.color}"></div></div>
                <b>${c.n}</b>
              </div>`).join('')}
          </div>
        </section>
        <section class="data-card data-card-wide">
          <h3>著名喷发事件 <small>仅标注公开史实明确的事件</small></h3>
          <div class="event-scale-list">
            ${eventEntries.map((e) => `
              <div class="event-scale-row">
                <span class="event-scale-year">${esc(e.yearLabel || formatYear(e.year))}</span>
                <div class="event-scale-main">
                  <b>${esc(e.volcanoName)}</b>
                  <span>${esc(e.label)}</span>
                </div>
                ${e.vei ? `<em>${esc(tVei(e.vei))}</em>` : '<em class="is-muted">未分级</em>'}
              </div>`).join('')}
          </div>
          <p class="note">未列出 VEI 的事件表示现有资料未给出明确等级，不代表规模较小。</p>
        </section>
        <section class="data-card data-card-wide">
          <h3>火山对比 <small>复用现有详情数据，无额外请求</small></h3>
          <div class="compare-controls">
            <label>火山 A <select data-compare="a">${compareOptions(this.compareIds[0])}</select></label>
            <span class="compare-vs">VS</span>
            <label>火山 B <select data-compare="b">${compareOptions(this.compareIds[1])}</select></label>
          </div>
          <div data-slot="compare-result"></div>
        </section>
        <section class="data-card data-card-wide data-source-card">
          <h3>口径与来源 <small>${esc(DATA_TERMS.notRealtime)}</small></h3>
          <p>${esc(this.meta?.source?.note || '数据来源：史密森尼全球火山计划（GVP）公开数据。')}</p>
          <div class="source-grid">
            <div><h4>时间窗口</h4><ul>${TIME_WINDOWS.map((w) => `<li><b>${esc(w.label)}</b> · ${esc(w.hint)}</li>`).join('')}</ul></div>
            <div><h4>字段口径</h4><ul>${(this.meta?.definitions || []).map(([k, v]) => `<li><b>${esc(k)}</b> · ${esc(v)}</li>`).join('')}</ul></div>
          </div>
          <p class="note">${esc(DATA_TERMS.caveat)}：${(this.meta?.caveats || []).map((c) => esc(c)).join(' ')}</p>
          <a class="source-link" href="${esc(this.meta?.source?.url || 'https://volcano.si.edu/')}" target="_blank" rel="noopener noreferrer">前往 GVP 官方数据 ↗</a>
        </section>
      </div>`;
  }

  _renderCompare() {
    const host = this.el.dataBody.querySelector('[data-slot="compare-result"]');
    if (!host) return;
    const pair = this.compareIds.map((id) => this.list.find((v) => v.id === id)).filter(Boolean);
    if (pair.length < 2) {
      host.innerHTML = '<div class="video-placeholder">暂无可对比的火山。</div>';
      return;
    }
    const card = (v) => {
      const d = this.details?.[v.id];
      const cls = activityClass(v.y);
      const rows = [
        ['国家 / 地区', `${tCountry(v.c)} · ${tRegion(v.r)}`],
        ['火山类型', tType(v.t)],
        ['海拔', formatElevation(v.el)],
        ['最近喷发', formatYear(v.y)],
        ['活动强度', cls.label],
        ['构造背景', translateTectonic(v.ts) || '暂无数据'],
        ['活动证据', tEvidence(v.ev)]
      ];
      return `
        <article class="compare-card">
          ${d?.p ? `<img src="${esc(d.p)}" alt="${esc(v.zh || v.n)}" loading="lazy" referrerpolicy="no-referrer" onerror="this.style.display='none'" />` : ''}
          <h4>${esc(v.zh || v.n)}${v.zh ? `<small>${esc(v.n)}</small>` : ''}</h4>
          <dl>
            ${rows.map(([k, val]) => `<div><dt>${k}</dt><dd>${esc(val || '暂无数据')}</dd></div>`).join('')}
            <div><dt>可解析喷发次数</dt><dd>${
              d?.eruptionCount != null
                ? esc(`${d.eruptionCountQualified ? '约 ' : ''}${d.eruptionCount} 次（GVP 摘要）`)
                : '暂无数据'
            }</dd></div>
          </dl>
        </article>`;
    };
    const distance = Math.round(haversineKm(pair[0].la, pair[0].lo, pair[1].la, pair[1].lo));
    host.innerHTML = `
      <div class="compare-distance">两座火山直线距离约 <b>${distance.toLocaleString('zh-CN')}</b> 公里 <small>球面大圆距离，仅供尺度参考</small></div>
      <div class="compare-grid">${pair.map(card).join('')}</div>`;
  }

  /** 复制当前火山深链到剪贴板，带降级方案与按钮反馈 */
  async _copyShareLink(btn) {
    const url = location.href;
    let ok = false;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(url);
        ok = true;
      }
    } catch { /* 降级到 execCommand */ }
    if (!ok) {
      try {
        const ta = document.createElement('textarea');
        ta.value = url;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        ok = document.execCommand('copy');
        ta.remove();
      } catch { ok = false; }
    }
    const original = btn.textContent;
    btn.textContent = ok ? '已复制 ✓' : '复制失败';
    btn.classList.toggle('is-copied', ok);
    clearTimeout(this._copyTimer);
    this._copyTimer = setTimeout(() => {
      btn.textContent = original;
      btn.classList.remove('is-copied');
    }, 1600);
  }

  /** 生成国内平台搜索、卫星图与精选直链区块 */
  _chinaLinksHtml(v) {
    const groups = [
      { title: '图片 / 视频 / 百科', links: platformLinks(v) },
      { title: '卫星影像', links: satelliteLinks(v) },
      { title: '精选资料', links: curatedLinks(v) }
    ].filter((g) => g.links.length);

    return `
      <section class="block china-links">
        <h3>在国内查看更多</h3>
        ${groups.map((g) => `
          <div class="link-group">
            <p class="link-group-title">${esc(g.title)}</p>
            <div class="link-row">
              ${g.links.map((l) => `<a class="link-chip" href="${esc(l.url)}" target="_blank" rel="noopener noreferrer">${esc(l.label)}</a>`).join('')}
            </div>
          </div>`).join('')}
      </section>`;
  }

  _fillDetail(v, d) {
    const body = this.el.detail.querySelector('.detail-body');
    if (!body) return;

    const photoSlot = body.querySelector('[data-slot="photo"]');
    if (d?.p) {
      const credit = (d.pcr || '').replace(/^Photo by\s+/i, '').trim();
      photoSlot.innerHTML = `
        <section class="block">
          <h3>实拍照片</h3>
          <figure class="photo">
            <img src="${esc(d.p)}" alt="${esc(v.zh || v.n)}" loading="lazy" referrerpolicy="no-referrer" />
            ${credit ? `<figcaption><span>摄影：${esc(credit)}</span></figcaption>` : ''}
          </figure>
          <p class="note">照片来源：史密森尼全球火山计划（GVP）。</p>
        </section>`;
    } else {
      photoSlot.innerHTML = '<div class="video-placeholder">暂无本火山的实拍照片。</div>';
    }

    const intro = d?.d || d?.o;
    if (intro) {
      const tags = (d?.tg || []).map((t) => `<span class="tag">${esc(t)}</span>`).join('');
      body.querySelector('[data-slot="intro"]').innerHTML = `
        <section class="block">
          <h3>简介</h3>
          <p>${esc(intro)}</p>
          ${tags ? `<div class="tags">${tags}</div>` : ''}
        </section>`;
    }

    const storySlot = body.querySelector('[data-slot="story"]');
    if (storySlot) storySlot.innerHTML = this._storyHtml(v, d);

    if (d?.s || d?.hs) {
      body.querySelector('[data-slot="summary"]').innerHTML = `
        <section class="block">
          <h3>地质摘要</h3>
          <details class="summary-toggle">
            <summary>查看英文原文（来自史密森尼全球火山计划 GVP）</summary>
            <p class="summary" data-role="summary-text">${d?.s ? esc(d.s) : '展开后加载…'}</p>
          </details>
        </section>`;
      const toggle = body.querySelector('.summary-toggle');
      toggle.addEventListener('toggle', () => {
        if (toggle.open && !d?.s) this._ensureSummary(v.id, toggle.querySelector('[data-role="summary-text"]'));
      });
    }

    this._refreshMedia();
  }

  /** 火山故事：以现有中文简介、标签与精选史实生成事件卡片 */
  _storyHtml(v, d) {
    const story = getVolcanoStory(v.id);
    const intro = d?.d || d?.o || story?.narrative || '';
    const tags = [...new Set([...(d?.tg || []), ...(story?.tags || [])])];
    const events = [...(story?.events || [])].sort((a, b) => b.year - a.year);
    const cards = events.length
      ? events.map((event) => `
          <article class="story-event">
            <div class="story-year">${esc(formatYear(event.year))}</div>
            <div class="story-event-body">
              <h4>${esc(event.label)}</h4>
              ${event.vei ? `<span class="story-vei">VEI ${esc(event.vei)}</span>` : ''}
              <p>${esc(event.summary)}</p>
              <small>来源：${esc(event.source || 'GVP 与公开资料')}</small>
            </div>
          </article>`).join('')
      : '<div class="video-placeholder">暂无可考据的结构化事件；可先看简介与 GVP 地质摘要。</div>';

    return `
      <section class="block story-intro">
        <h3>${story ? '火山故事' : '资料速览'}</h3>
        <p>${esc(intro || '暂无可展示的火山故事。')}</p>
        ${tags.length ? `<div class="tags">${tags.map((t) => `<span class="tag">${esc(t)}</span>`).join('')}</div>` : ''}
        ${
          d?.eruptionCount != null
            ? `<p class="note">GVP 英文摘要中明确写到“${esc(d.eruptionCountPhrase)}”，因此展示为 ${esc(d.eruptionCount)} 次；未做推断。</p>`
            : ''
        }
      </section>
      <section class="block">
        <h3>关键喷发事件</h3>
        <div class="story-events">${cards}</div>
        <p class="note">事件仅采用 GVP 现有资料与公开史实；未核实的 VEI、伤亡与喷发次数不会在此展示。</p>
      </section>`;
  }

  async _ensureSummary(id, target) {
    if (!this.loadSummaries) {
      target.textContent = '暂无英文摘要';
      return;
    }
    if (!this.summaries) {
      target.textContent = '正在加载英文摘要…';
      const token = this.renderToken;
      try {
        this.summaries = await this.loadSummaries();
      } catch (err) {
        console.warn(err);
        target.textContent = '英文摘要加载失败';
        return;
      }
      if (token !== this.renderToken || !target.isConnected) return;
    }
    target.textContent = this.summaries[id]?.s || '暂无英文摘要';
  }

  /* ---------- 故事导览 ---------- */

  renderTour(chapter, index, total) {
    const { el } = this;
    if (!chapter || !el.tourCard) return this.hideTour();
    el.tourCard.hidden = false;
    el.tourKicker.textContent = `CHAPTER ${String(index + 1).padStart(2, '0')} / ${String(total).padStart(2, '0')}`;
    el.tourYear.textContent = chapter.yearLabel || formatYear(chapter.year);
    el.tourTitle.textContent = chapter.title;
    el.tourSubtitle.textContent = chapter.subtitle || '';
    el.tourNarrative.textContent = chapter.narrative || '';
    el.tourEvents.innerHTML = (chapter.events || [])
      .map((event) => `
        <li><span>${esc(formatYear(event.year))}</span>${esc(event.label)}</li>`)
      .join('');
    el.tourDots.innerHTML = Array.from({ length: total }, (_, i) => `
      <button
        class="tour-dot${i === index ? ' is-active' : ''}"
        type="button"
        data-tour-step="${i}"
        aria-label="跳到第 ${i + 1} 章"
      ></button>`).join('');
    el.tourPrev.disabled = index === 0;
    el.tourNext.textContent = index === total - 1 ? '完成导览' : '下一章';
    el.tourNext.dataset.final = index === total - 1 ? '1' : '0';
  }

  hideTour() {
    if (this.el.tourCard) this.el.tourCard.hidden = true;
    this.setTourButtonActive(false);
  }

  /* ---------- 影像 ---------- */

  /** 只返回属于本火山自身的实拍视频，不使用其他火山的影像 */
  clipsFor(v) {
    if (!v) return [];
    return this.clips.filter((c) => Array.isArray(c.volcanoIds) && c.volcanoIds.includes(v.id));
  }

  _refreshMedia() {
    if (!this.detailOpen || !this.currentV) return;
    const slot = this.el.detail.querySelector('[data-slot="media"]');
    if (slot) slot.innerHTML = this._mediaHtml(this.currentV);
  }

  _mediaHtml(v) {
    const clips = this.clipsFor(v);
    if (!clips.length) return '';
    return `
      <section class="block">
        <h3>本火山实拍视频</h3>
        ${clips.map((clip) => this._videoHtml(clip)).join('')}
      </section>`;
  }

  /* ---------- 视频 ---------- */

  async _loadVideos() {
    try {
      const res = await fetch(`${BASE}videos/manifest.json`);
      if (!res.ok) throw new Error(String(res.status));
      const data = await res.json();
      this.clips = (data.clips || []).map((c) => ({
        ...c,
        url: resolveMediaUrl(c.src, 'videos/'),
        posterUrl: resolveMediaUrl(c.poster, 'videos/')
      }));
    } catch {
      this.clips = [];
    }
    this._renderVideoTabs();
    this._refreshMedia();
  }

  _videoHtml(clip) {
    const license = clip.licenseUrl
      ? `<a href="${esc(clip.licenseUrl)}" target="_blank" rel="noopener noreferrer">${esc(clip.license)}</a>`
      : esc(clip.license);
    return `
      <div class="video-card">
        <video src="${esc(clip.url)}" ${clip.posterUrl ? `poster="${esc(clip.posterUrl)}"` : ''} controls playsinline preload="metadata"></video>
        <div class="video-info">${esc(clip.title)}</div>
      </div>
      ${clip.desc ? `<p class="note">${esc(clip.desc)}</p>` : ''}
      <p class="note">来源：${esc(clip.credit || '未知')}（${license}）${
        clip.source ? ` · <a href="${esc(clip.source)}" target="_blank" rel="noopener noreferrer">维基共享资源</a>` : ''
      }</p>`;
  }

  _renderVideoTabs() {
    this.el.videoTabs.innerHTML = this.clips
      .map((c) => `<button class="chip" type="button" data-clip="${esc(c.id)}">${esc(c.title)}</button>`)
      .join('');
  }

  openVideoModal(clip) {
    this._returnFocus = document.activeElement;
    this.el.modal.hidden = false;
    this._playClip(clip || this.currentClip || this.clips[0] || null);
    document.getElementById('video-close').focus();
  }

  closeVideoModal() {
    this.el.player.pause();
    this.el.modal.hidden = true;
    if (this._returnFocus && typeof this._returnFocus.focus === 'function') {
      this._returnFocus.focus();
    }
    this._returnFocus = null;
  }

  _playClip(clip) {
    const { player, videoEmpty, videoTitle, videoDesc, videoCredit, videoTabs } = this.el;
    this.currentClip = clip;
    for (const btn of videoTabs.querySelectorAll('[data-clip]')) {
      btn.classList.toggle('is-on', Boolean(clip && btn.dataset.clip === clip.id));
    }
    if (!clip) {
      player.pause();
      player.hidden = true;
      player.removeAttribute('src');
      videoEmpty.hidden = false;
      videoEmpty.textContent = '暂无视频。可在 manifest.json 中登记公开可访问的视频地址。';
      videoTitle.textContent = '';
      videoDesc.textContent = '';
      videoCredit.textContent = '';
      return;
    }
    videoEmpty.hidden = true;
    player.hidden = false;
    if (player.getAttribute('src') !== clip.url) {
      delete player.dataset.fallbackDone;
      player.src = clip.url;
      player.load();
    }
    if (clip.posterUrl) player.poster = clip.posterUrl;
    else player.removeAttribute('poster');
    player.play().catch(() => {});
    videoTitle.textContent = clip.title || '';
    videoDesc.textContent = clip.desc || '';
    const license = clip.licenseUrl
      ? `<a href="${esc(clip.licenseUrl)}" target="_blank" rel="noopener noreferrer">${esc(clip.license)}</a>`
      : esc(clip.license);
    videoCredit.innerHTML = [
      clip.credit ? `来源：${esc(clip.credit)}` : '',
      clip.license ? `许可：${license}` : '',
      clip.source ? `<a href="${esc(clip.source)}" target="_blank" rel="noopener noreferrer">在维基共享资源查看</a>` : ''
    ]
      .filter(Boolean)
      .join(' · ');
  }

  /* ---------- 悬浮提示与标签 ---------- */

  showTooltip(v, x, y) {
    const t = this.el.tooltip;
    if (this._tooltipId !== v.id) {
      this._tooltipId = v.id;
      t.innerHTML = `${esc(v.zh || v.n)}${v.zh ? `<small>${esc(v.n)}</small>` : ''}<small>${esc(tCountry(v.c))}</small>`;
    }
    t.style.left = `${x}px`;
    t.style.top = `${y}px`;
    t.hidden = false;
  }

  hideTooltip() {
    this.el.tooltip.hidden = true;
    this._tooltipId = null;
  }

  updateLabel(pos, visible) {
    const l = this.el.label;
    if (!visible) {
      l.hidden = true;
      return;
    }
    l.hidden = false;
    l.style.left = `${pos.x}px`;
    l.style.top = `${pos.y}px`;
  }
}
