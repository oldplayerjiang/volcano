import {
  ACTIVITY_CLASSES,
  DATA_TERMS,
  ENCODING_MODES,
  LAYER_MODES,
  TIME_WINDOWS,
  activityClass,
  elevationBand,
  formatCoords,
  formatActivityYear,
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
import { activityScore, similarVolcanoes } from './metrics.js';
import { platformLinks, satelliteLinks, curatedLinks } from './links.js';
import { TIMELINE_EVENTS, getVolcanoStory } from './stories.js';
import { VEI_SPECS, getWindBelt, buildTectonicSvg } from './geophysics.js';
import { magmaFingerprint, petrogenesisGroups } from './petrology.js';
import { buildThemes } from './themes.js';
import { LavaRunGame } from './game.js';
import { CommandGame } from './commandGame.js';
import { SeismicMonitor, deriveSeismicProfile } from './seismic.js';

const BASE = import.meta.env.BASE_URL;
const PAGE_SIZE = 80;
const FAV_STORAGE_KEY = 'volcano-globe-favorites';
const ARCHIVE_IDS = new Set([
  '211020', '273083', '264040', '262000', '321050', '243040',
  '283030', '305060', '332010', '211060', '372020', '223030'
]);

const isAbsoluteUrl = (value) => /^https?:\/\//i.test(value || '');
const resolveMediaUrl = (value, dir = 'videos/') =>
  value ? (isAbsoluteUrl(value) ? value : `${BASE}${dir}${value}`) : null;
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
  // 与 upload:media 的 COS_MEDIA_PREFIX 默认前缀保持一致
  return `${BASE}media/videos/${name}`;
};

const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

function shortTectonicTag(ts) {
  if (!ts) return '';
  if (/Subduction/i.test(ts)) return '俯冲带';
  if (/Rift/i.test(ts)) return '裂谷带';
  if (/Intraplate/i.test(ts)) return '板内热点';
  return '';
}

function compassBearingZh(lat1, lon1, lat2, lon2) {
  const toRad = (d) => (d * Math.PI) / 180;
  const dLon = toRad(lon2 - lon1);
  const y = Math.sin(dLon) * Math.cos(toRad(lat2));
  const x =
    Math.cos(toRad(lat1)) * Math.sin(toRad(lat2)) -
    Math.sin(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.cos(dLon);
  const brng = ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
  const dirs = ['正北', '东北', '正东', '东南', '正南', '西南', '正西', '西北'];
  return dirs[Math.round(brng / 45) % 8];
}

export class UI {
  constructor({
    list,
    loadDetails,
    onSelect,
    onClose,
    onLocate,
    onLayoutChange,
    loadSummaries,
    onWander,
    onAudioToggle,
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
    getNearestPlate,
    ensurePlates,
    onSimulateEruption,
    onStopSimulation,
    getSimulationState,
    onRadarArcs,
    onCompareArc,
    getCommands,
    getAudio,
    onGameEvent,
    onChronicleAction,
    onThemeSelect,
    onHighlightGroup,
    onModel,
    onCutawayFocus,
    getCutawayActive,
    onChainAddEruption,
    onOpenClimateSandbox,
    meta
  }) {
    this.list = list;
    this.onSelect = onSelect;
    this.onClose = onClose;
    this.onLocate = onLocate;
    this.onLayoutChange = onLayoutChange;
    this.onWander = onWander || null;
    this.onAudioToggle = onAudioToggle || null;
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
    this.getNearestPlate = getNearestPlate || (() => null);
    this.ensurePlates = ensurePlates || (() => Promise.resolve());
    this.onSimulateEruption = onSimulateEruption || null;
    this.onStopSimulation = onStopSimulation || null;
    this.getSimulationState = getSimulationState || (() => ({ active: false, vei: 6, volcanoId: null }));
    this.onRadarArcs = onRadarArcs || null;
    this.onCompareArc = onCompareArc || null;
    this.getCommands = getCommands || (() => []);
    this.getAudio = getAudio || (() => null);
    this.onGameEvent = onGameEvent || null;
    this.onChronicleAction = onChronicleAction || (() => {});
    this.onThemeSelect = onThemeSelect || null;
    this.onHighlightGroup = onHighlightGroup || null;
    this.onModel = onModel || null;
    this.onCutawayFocus = onCutawayFocus || null;
    this.getCutawayActive = getCutawayActive || (() => false);
    this.onChainAddEruption = onChainAddEruption || null;
    this.onOpenClimateSandbox = onOpenClimateSandbox || null;
    this.seismic = new SeismicMonitor({
      onAcousticPulse: (regime, amp) => this.getAudio()?.playSeismicPulse?.(regime, amp)
    });
    this.meta = meta || null;
    this.loadSummaries = loadSummaries || null;
    this.loadDetails = loadDetails || (() => Promise.resolve({}));
    this.passport = loadPassport();
    this.quiz = null;
    this.details = null;
    this._storyChapters = [];
    this.summaries = null;

    this.tab = 'featured';
    this.detailView = 'overview';
    this.simVei = 6;
    this.radarLinksOn = true;
    this.query = '';
    this.filters = { country: '', activity: '', region: '', elevation: '' };
    this.encoding = 'activity';
    this.favorites = this._loadFavorites();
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
    this.cmdItems = [];
    this.cmdIndex = 0;

    for (const v of list) {
      v._s = [v.n, v.zh, v.py, v.c, tCountry(v.c), v.r, tRegion(v.r), v.sr, tSubregion(v.sr), v.id]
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
      telemetryVisible: document.getElementById('telemetry-visible'),
      passportLvlBadge: document.getElementById('passport-lvl-badge'),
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
      archiveModal: document.getElementById('archive-modal'),
      archiveBody: document.getElementById('archive-body'),
      dailyContent: document.getElementById('daily-content'),
      toast: document.getElementById('toast'),
      cmdModal: document.getElementById('cmd-modal'),
      cmdInput: document.getElementById('cmd-input'),
      cmdResults: document.getElementById('cmd-results'),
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
      timelineWindow: document.getElementById('timeline-window'),
      gameModal: document.getElementById('game-modal'),
      gameCanvas: document.getElementById('game-canvas'),
      gameStage: document.getElementById('game-stage'),
      gameOverlay: document.getElementById('game-overlay'),
      gameKicker: document.getElementById('game-overlay-kicker'),
      gameOverlayTitle: document.getElementById('game-overlay-title'),
      gameOverlayDesc: document.getElementById('game-overlay-desc'),
      gameStart: document.getElementById('game-start'),
      chronicleModal: document.getElementById('chronicle-modal'),
      chronicleTimeline: document.getElementById('chronicle-timeline'),
      chronicleYear: document.getElementById('chronicle-year'),
      chronicleKind: document.getElementById('chronicle-kind'),
      chronicleTitle: document.getElementById('chronicle-title'),
      chronicleSub: document.getElementById('chronicle-sub'),
      chronicleNarrative: document.getElementById('chronicle-narrative'),
      chronicleVolcano: document.getElementById('chronicle-volcano'),
      chronicleVei: document.getElementById('chronicle-vei'),
      chronicleCaption: document.getElementById('chronicle-caption'),
      chronicleProgressBar: document.getElementById('chronicle-progress-bar'),
      chronicleCounter: document.getElementById('chronicle-counter'),
      chroniclePlay: document.getElementById('chronicle-play')
    };

    this.game = new LavaRunGame({
      canvas: this.el.gameCanvas,
      hud: {
        lives: document.getElementById('game-lives'),
        score: document.getElementById('game-score'),
        combo: document.getElementById('game-combo'),
        best: document.getElementById('game-best')
      },
      overlay: {
        root: this.el.gameOverlay,
        kicker: this.el.gameKicker,
        title: this.el.gameOverlayTitle,
        desc: this.el.gameOverlayDesc,
        start: this.el.gameStart
      },
      getAudio: () => this.getAudio?.(),
      reducedMotion: typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches,
      onEvent: (ev) => this._onGameEvent(ev, 'run')
    });
    this.gameMode = 'command';
    this.commandGame = new CommandGame({
      canvas: document.getElementById('cmd-canvas'),
      hud: {
        phase: document.getElementById('cmd-phase'),
        alert: document.getElementById('cmd-alert'),
        saved: document.getElementById('cmd-saved'),
        budget: document.getElementById('cmd-budget'),
        science: document.getElementById('cmd-science'),
        score: document.getElementById('cmd-score'),
        best: document.getElementById('cmd-best')
      },
      overlay: {
        root: this.el.gameOverlay,
        kicker: this.el.gameKicker,
        title: this.el.gameOverlayTitle,
        desc: this.el.gameOverlayDesc,
        start: this.el.gameStart
      },
      getAudio: () => this.getAudio?.(),
      onEvent: (ev) => this._onGameEvent(ev, 'command')
    });
    this.el.detail.inert = true; // 初始详情面板离屏
    this._syncSidebarInert();
    window.addEventListener('resize', () => this._syncSidebarInert());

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
        '<option value="">全部火山区</option>' +
        regions.map(([r, zh]) => `<option value="${esc(r)}">${esc(zh)}</option>`).join('');
    }

    this._bind();
    this._syncPassportBadge();
    this._renderLegend();
    this._renderTimelineEvents();
    setTimeout(() => this.renderDaily(), 1500);
    this.renderList();
    this._loadVideos();
  }

  _syncPassportBadge() {
    if (!this.el.passportLvlBadge) return;
    const stats = passportStats(this.passport, this.list);
    this.el.passportLvlBadge.textContent = `Lv.${stats.level}`;
  }

  _loadFavorites() {
    try {
      const raw = JSON.parse(localStorage.getItem(FAV_STORAGE_KEY) || '[]');
      return new Set(Array.isArray(raw) ? raw.map(String) : []);
    } catch {
      return new Set();
    }
  }

  _saveFavorites() {
    try {
      localStorage.setItem(FAV_STORAGE_KEY, JSON.stringify([...this.favorites]));
    } catch { /* 忽略隐私模式限制 */ }
  }

  toggleFavorite(id) {
    if (!id) return false;
    if (this.favorites.has(id)) this.favorites.delete(id);
    else this.favorites.add(id);
    this._saveFavorites();
    if (this.tab === 'favorites') this.renderList();
    return this.favorites.has(id);
  }

  setVisibleTelemetry(count) {
    if (!this.el.telemetryVisible) return;
    this.el.telemetryVisible.textContent = `${count} / ${this.list.length}`;
  }

  _bind() {
    const { el } = this;

    let searchTimer = 0;
    el.search.addEventListener('input', () => {
      this.query = el.search.value;
      clearTimeout(searchTimer);
      searchTimer = setTimeout(() => this.renderList(), 120);
    });

    const activateTab = (tab) => {
      this.tab = tab.dataset.tab;
      for (const t of el.tabs) {
        const on = t === tab;
        t.classList.toggle('is-active', on);
        t.setAttribute('aria-selected', on ? 'true' : 'false');
        t.tabIndex = on ? 0 : -1;
      }
      this.renderList();
    };
    for (const tab of el.tabs) {
      tab.addEventListener('click', () => activateTab(tab));
      tab.addEventListener('keydown', (e) => {
        const i = el.tabs.indexOf(tab);
        let next = -1;
        if (e.key === 'ArrowRight') next = (i + 1) % el.tabs.length;
        else if (e.key === 'ArrowLeft') next = (i - 1 + el.tabs.length) % el.tabs.length;
        else if (e.key === 'Home') next = 0;
        else if (e.key === 'End') next = el.tabs.length - 1;
        if (next >= 0) {
          e.preventDefault();
          activateTab(el.tabs[next]);
          el.tabs[next].focus();
        }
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
      const petroBtn = e.target.closest('[data-petro-highlight]');
      if (petroBtn) {
        this.onHighlightGroup?.(petroBtn.dataset.petroHighlight);
        return;
      }
      if (e.target.closest('[data-action="close"]')) {
        this.onClose();
        return;
      }
      if (e.target.closest('[data-action="locate"]')) {
        const v = this.list.find((x) => x.id === this.selectedId);
        if (v) this.onLocate(v);
        return;
      }
      if (e.target.closest('[data-action="terrain"]')) {
        const v = this.list.find((x) => x.id === this.selectedId);
        if (v) this.onTerrain?.(v);
        return;
      }
      if (e.target.closest('[data-action="model"]')) {
        const v = this.list.find((x) => x.id === this.selectedId);
        if (v) this.onModel?.(v);
        return;
      }
      if (e.target.closest('[data-action="cutaway-focus"]')) {
        const v = this.list.find((x) => x.id === this.selectedId);
        if (v) {
          this.onCutawayFocus?.(v);
          if (this.detailView !== 'geophysics') this.setDetailView('geophysics');
          else this._renderGeophysicsPane(v);
        }
        return;
      }
      if (e.target.closest('[data-action="seismic-sonar"]')) {
        const btn = e.target.closest('[data-action="seismic-sonar"]');
        const on = this.seismic.setSonar(!this.seismic.sonarEnabled);
        btn.classList.toggle('is-on', on);
        btn.setAttribute('aria-pressed', String(on));
        btn.textContent = on ? '◉ 声纳监听中' : '◉ 声纳监听';
        return;
      }
      if (e.target.closest('[data-action="seismic-pulse"]')) {
        this.seismic.injectPulse();
        return;
      }
      if (e.target.closest('[data-action="sim-chain-add"]')) {
        if (this.currentV) {
          this.onChainAddEruption?.(this.currentV, this.simVei);
          this._renderGeophysicsPane(this.currentV);
        }
        return;
      }
      if (e.target.closest('[data-action="open-climate-hud"]')) {
        this.onOpenClimateSandbox?.(this.currentV, this.simVei);
        return;
      }
      if (e.target.closest('[data-action="archive"]')) {
        this.openArchive(this.selectedId);
        return;
      }
      if (e.target.closest('[data-action="compare"]')) {
        this.openDataModal(this.selectedId);
        return;
      }
      if (e.target.closest('[data-action="favorite"]')) {
        const btn = e.target.closest('[data-action="favorite"]');
        const fav = this.toggleFavorite(this.selectedId);
        btn.classList.toggle('is-fav', fav);
        btn.textContent = fav ? '★ 已星标' : '☆ 星标';
        return;
      }
      if (e.target.closest('[data-action="copy-link"]')) {
        const btn = e.target.closest('[data-action="copy-link"]');
        this._copyShareLink(btn);
        return;
      }
      const veiBtn = e.target.closest('[data-sim-vei]');
      if (veiBtn) {
        this.simVei = Number(veiBtn.dataset.simVei) || 6;
        if (this.currentV) {
          this._renderGeophysicsPane(this.currentV);
          const simState = this.getSimulationState();
          if (simState.active && simState.volcanoId === this.currentV.id) {
            this.onSimulateEruption?.(this.currentV, this.simVei);
            this._renderGeophysicsPane(this.currentV);
          }
        }
        return;
      }
      if (e.target.closest('[data-action="sim-start"]')) {
        if (this.currentV) {
          this.onSimulateEruption?.(this.currentV, this.simVei);
          this._renderGeophysicsPane(this.currentV);
        }
        return;
      }
      if (e.target.closest('[data-action="sim-stop"]')) {
        this.onStopSimulation?.();
        if (this.currentV) this._renderGeophysicsPane(this.currentV);
        return;
      }
      if (e.target.closest('[data-action="toggle-radar-arcs"]')) {
        this.radarLinksOn = !this.radarLinksOn;
        if (this.currentV) {
          this._syncRadarArcs(this.currentV);
          this._renderGeophysicsPane(this.currentV);
        }
        return;
      }
      const neighborBtn = e.target.closest('[data-neighbor-id]');
      if (neighborBtn) {
        const target = this.list.find((x) => x.id === neighborBtn.dataset.neighborId);
        if (target) this.onSelect(target);
      }
    });

    el.detail.addEventListener(
      'error',
      (e) => {
        if (e.target.tagName === 'IMG') {
          const fig = e.target.closest('.photo');
          if (fig) fig.outerHTML = '<div class="video-placeholder">照片加载失败，可前往 GVP 档案页查看。</div>';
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

    document.getElementById('btn-sidebar')?.addEventListener('click', () => {
      el.sidebar.classList.toggle('is-open');
      this._syncSidebarInert();
    });

    // 点击外部自动收起底栏光学参数浮层
    document.addEventListener('pointerdown', (e) => {
      const pop = document.getElementById('studio-popover');
      if (pop?.open && !pop.contains(e.target)) pop.open = false;
    });

    document.getElementById('btn-cmd')?.addEventListener('click', () => this.openCommandPalette());
    el.cmdModal?.addEventListener('click', (e) => {
      if (e.target === el.cmdModal) this.closeCommandPalette();
    });
    el.cmdInput?.addEventListener('input', () => {
      this.cmdIndex = 0;
      this._renderCommandResults();
    });
    el.cmdInput?.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        if (this.cmdItems.length) {
          this.cmdIndex = (this.cmdIndex + 1) % this.cmdItems.length;
          this._syncCommandHighlight();
        }
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        if (this.cmdItems.length) {
          this.cmdIndex = (this.cmdIndex - 1 + this.cmdItems.length) % this.cmdItems.length;
          this._syncCommandHighlight();
        }
      } else if (e.key === 'Enter') {
        e.preventDefault();
        this._executeCommandItem(this.cmdItems[this.cmdIndex]);
      } else if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        this.closeCommandPalette();
      }
    });
    el.cmdResults?.addEventListener('click', (e) => {
      const row = e.target.closest('[data-cmd-idx]');
      if (row) this._executeCommandItem(this.cmdItems[Number(row.dataset.cmdIdx)]);
    });

    document.getElementById('btn-video').addEventListener('click', () => this.openVideoModal());
    document.getElementById('video-close').addEventListener('click', () => this.closeVideoModal());
    document.getElementById('toggle-audio')?.addEventListener('click', () => this.onAudioToggle?.());
    document.getElementById('btn-wander')?.addEventListener('click', () => this.onWander?.());
    document.getElementById('btn-quiz')?.addEventListener('click', () => this.openQuiz());
    document.getElementById('btn-game')?.addEventListener('click', () => this.openGame());
    document.getElementById('game-close')?.addEventListener('click', () => this.closeGame());
    document.querySelectorAll('[data-game-mode]').forEach((btn) => {
      btn.addEventListener('click', () => this._setGameMode(btn.dataset.gameMode));
    });
    document.querySelectorAll('[data-tool]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.commandGame?.setTool(btn.dataset.tool);
        document.querySelectorAll('[data-tool]').forEach((b) => b.classList.toggle('is-active', b === btn));
      });
    });
    document.getElementById('cmd-pause')?.addEventListener('click', () => this.commandGame?.togglePause());
    document.getElementById('cmd-speed')?.addEventListener('click', (e) => {
      this.commandGame?.toggleSpeed();
      e.currentTarget.textContent = (this.commandGame?.state.speed || 1) + '× 速度';
    });
    document.getElementById('btn-chronicle')?.addEventListener('click', () => this.onChronicleAction({ type: 'open' }));
    document.getElementById('chronicle-close')?.addEventListener('click', () => this.onChronicleAction({ type: 'close' }));
    document.getElementById('chronicle-prev')?.addEventListener('click', () => this.onChronicleAction({ type: 'prev' }));
    document.getElementById('chronicle-next')?.addEventListener('click', () => this.onChronicleAction({ type: 'next' }));
    document.getElementById('chronicle-play')?.addEventListener('click', () => this.onChronicleAction({ type: 'toggle' }));
    this.el.chronicleTimeline?.addEventListener('click', (e) => {
      const node = e.target.closest('[data-chronicle-index]');
      if (node) this.onChronicleAction({ type: 'seek', index: Number(node.dataset.chronicleIndex) });
    });
    document.querySelectorAll('[data-speed]').forEach((btn) => {
      btn.addEventListener('click', () => this.onChronicleAction({ type: 'speed', speed: Number(btn.dataset.speed) }));
    });
    this.el.gameStart?.addEventListener('click', () => this._activeGame()?.start());
    this.el.gameOverlay?.addEventListener('click', (e) => { if (e.target === this.el.gameOverlay) this.game?.start(); });
    document.getElementById('btn-passport')?.addEventListener('click', () => this.openPassport());
    document.getElementById('btn-report')?.addEventListener('click', async () => {
      try {
        const { renderReport, downloadReport } = await import('./report.js');
        const canvas = renderReport(this.passport, this.list);
        if (canvas && downloadReport(canvas)) {
          this.showToast('火脉观测报告已生成 · 图片已开始下载');
        } else {
          this.showToast('报告生成失败，请稍后重试');
        }
      } catch {
        this.showToast('报告生成失败，请稍后重试');
      }
    });
    document.getElementById('btn-glossary')?.addEventListener('click', () => this.openGlossary());
    document.getElementById('btn-insights').addEventListener('click', () => this.openDataModal());
    document.getElementById('data-close').addEventListener('click', () => this._closeModal(el.dataModal));
    document.getElementById('glossary-close')?.addEventListener('click', () => this._closeModal(el.glossaryModal));
    document.getElementById('passport-close')?.addEventListener('click', () => this._closeModal(el.passportModal));
    document.getElementById('quiz-close')?.addEventListener('click', () => this._closeModal(el.quizModal));
    document.getElementById('archive-close')?.addEventListener('click', () => this._closeModal(el.archiveModal));

    el.glossaryModal?.addEventListener('click', (e) => {
      if (e.target === el.glossaryModal) this._closeModal(el.glossaryModal);
    });
    el.passportModal?.addEventListener('click', (e) => {
      if (e.target === el.passportModal) this._closeModal(el.passportModal);
    });
    el.quizModal?.addEventListener('click', (e) => {
      if (e.target === el.quizModal) this._closeModal(el.quizModal);
    });
    el.archiveModal?.addEventListener('click', (e) => {
      if (e.target === el.archiveModal) this._closeModal(el.archiveModal);
    });

    el.passportBody?.addEventListener('click', (e) => this._onPassportAction(e));
    el.quizBody?.addEventListener('click', (e) => this._onQuizAction(e));
    el.archiveBody?.addEventListener('click', (e) => this._onArchiveAction(e));
    el.dailyContent?.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-daily-mystery]');
      if (!btn) return;
      const vid = btn.dataset.dailyMystery;
      const v = this.list.find((item) => item.id === vid);
      if (v) this.onSelect?.(v);
      this.openArchive(vid, { mysteryId: btn.dataset.mysteryId });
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
      if (e.target === el.dataModal) this._closeModal(el.dataModal);
    });
    el.dataBody.addEventListener('change', (e) => {
      const side = e.target.dataset.compare;
      if (side !== 'a' && side !== 'b') return;
      this.compareIds[side === 'a' ? 0 : 1] = e.target.value;
      this._renderCompare();
    });
    el.dataBody.addEventListener('click', (e) => {
      const themeCard = e.target.closest('[data-theme-id]');
      if (themeCard) {
        const ids = (themeCard.dataset.themeIds || '').split(',').filter(Boolean);
        this.onThemeSelect?.(ids, themeCard.dataset.themeId);
        return;
      }
      const scatterPt = e.target.closest('[data-jump-volcano]');
      if (scatterPt) {
        const v = this.list.find((item) => item.id === scatterPt.dataset.jumpVolcano);
        if (v) {
          this._closeModal(el.dataModal);
          this.onSelect(v);
        }
        return;
      }
      if (e.target.closest('[data-action="compare-globe-arc"]')) {
        const a = this.list.find((v) => v.id === this.compareIds[0]);
        const b = this.list.find((v) => v.id === this.compareIds[1]);
        if (a && b && a.id !== b.id) {
          this._closeModal(el.dataModal);
          this.onCompareArc?.(a, b);
        }
      }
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
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        if (el.cmdModal && !el.cmdModal.hidden) this.closeCommandPalette();
        else this.openCommandPalette();
        return;
      }
      if (e.key === 'Escape') {
        const terrainModal = document.getElementById('terrain-modal');
        if (el.cmdModal && !el.cmdModal.hidden) this.closeCommandPalette();
        else if (el.gameModal && !el.gameModal.hidden) this.closeGame();
        else if (el.chronicleModal && !el.chronicleModal.hidden) this.onChronicleAction({ type: 'close' });
        else if (terrainModal && !terrainModal.hidden) this.onTerrainClose?.();
        else if (el.tourCard && !el.tourCard.hidden) this.onTourClose?.();
        else if (el.archiveModal && !el.archiveModal.hidden) this._closeModal(el.archiveModal);
        else if (el.quizModal && !el.quizModal.hidden) this._closeModal(el.quizModal);
        else if (el.passportModal && !el.passportModal.hidden) this._closeModal(el.passportModal);
        else if (el.glossaryModal && !el.glossaryModal.hidden) this._closeModal(el.glossaryModal);
        else if (!el.dataModal.hidden) this._closeModal(el.dataModal);
        else if (!el.modal.hidden) this.closeVideoModal();
        else if (this.detailOpen) this.onClose();
        return;
      }
      const typing = e.target?.closest?.('input, textarea, select, [contenteditable="true"]');
      if (!typing && (e.key === '/' || e.key === '?') && el.cmdModal?.hidden) {
        e.preventDefault();
        if (e.key === '?') {
          this.openGlossary();
        } else {
          document.body.classList.remove('drawer-collapsed');
          this.onLayoutChange?.();
          if (!el.dataModal.hidden) this._closeModal(el.dataModal);
          if (el.glossaryModal && !el.glossaryModal.hidden) this._closeModal(el.glossaryModal);
          el.search.focus();
        }
        return;
      }
      if (e.key === 'Tab') {
        const storyScroll = document.getElementById('story-scroll');
        const terrainModal = document.getElementById('terrain-modal');
        const dialog = el.cmdModal && !el.cmdModal.hidden
          ? el.cmdModal.querySelector('.cmd-dialog')
          : el.gameModal && !el.gameModal.hidden
            ? el.gameModal.querySelector('.game-dialog')
            : el.chronicleModal && !el.chronicleModal.hidden
              ? el.chronicleModal.querySelector('.chronicle-dialog')
              : !el.modal.hidden
            ? el.modal
            : el.archiveModal && !el.archiveModal.hidden
              ? el.archiveModal.querySelector('.data-dialog')
              : el.quizModal && !el.quizModal.hidden
                ? el.quizModal.querySelector('.data-dialog')
                : el.passportModal && !el.passportModal.hidden
                  ? el.passportModal.querySelector('.data-dialog')
                  : el.glossaryModal && !el.glossaryModal.hidden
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
        const active = document.activeElement;
        if (!dialog.contains(active)) {
          // 焦点通过点击背景或读屏虚拟光标跑到弹窗外，立即拉回
          e.preventDefault();
          (e.shiftKey ? last : first).focus();
        } else if (e.shiftKey && active === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && active === last) {
          e.preventDefault();
          first.focus();
        }
      }
    });
  }

  /** 打开弹窗前记录触发元素，供关闭时恢复焦点 */
  _trackModalFocus(el) {
    if (!el) return;
    if (!this._modalFocusStack) this._modalFocusStack = new WeakMap();
    const active = document.activeElement;
    if (active && active !== document.body) this._modalFocusStack.set(el, active);
  }

  /** 关闭弹窗并把焦点恢复到打开它的元素 */
  _closeModal(el) {
    if (!el) return;
    el.hidden = true;
    const prev = this._modalFocusStack?.get(el);
    if (prev && prev.isConnected) prev.focus();
    this._modalFocusStack?.delete(el);
  }

  /** 窄屏下侧栏收起时设为 inert，避免 Tab 跳进离屏控件 */
  _syncSidebarInert() {
    const el = this.el?.sidebar;
    if (!el) return;
    const narrow = window.innerWidth <= 900;
    el.inert = narrow && !el.classList.contains('is-open');
  }

  /* ---------- 全局命令面板 (Ctrl+K) ---------- */

  openCommandPalette() {
    const { el } = this;
    if (!el.cmdModal) return;
    this._cmdPrevFocus = document.activeElement;
    el.cmdModal.hidden = false;
    el.cmdInput.value = '';
    this.cmdIndex = 0;
    this._renderCommandResults();
    el.cmdInput.setAttribute('aria-expanded', 'true');
    el.cmdInput.focus();
  }

  closeCommandPalette() {
    const { el } = this;
    if (!el.cmdModal || el.cmdModal.hidden) return;
    el.cmdModal.hidden = true;
    el.cmdInput.setAttribute('aria-expanded', 'false');
    this._cmdPrevFocus?.focus?.();
  }

  _renderCommandResults() {
    const { el } = this;
    if (!el.cmdResults) return;
    const q = el.cmdInput.value.trim().toLowerCase();
    const commands = this.getCommands();

    const matchedCmds = commands
      .filter((c) => !q || c.label.toLowerCase().includes(q) || (c.keywords || '').toLowerCase().includes(q))
      .slice(0, q ? 5 : 8)
      .map((c) => ({ type: 'cmd', ...c }));

    const matchedVolcanoes = (q
      ? this.list.filter((v) => v._s.includes(q))
      : this.list.filter((v) => v.ft)
    )
      .slice(0, 14)
      .map((v) => ({ type: 'volcano', volcano: v }));

    this.cmdItems = [...matchedCmds, ...matchedVolcanoes];
    this.cmdIndex = Math.min(this.cmdIndex, Math.max(0, this.cmdItems.length - 1));

    if (!this.cmdItems.length) {
      el.cmdResults.innerHTML = '<div class="cmd-empty">未找到匹配的观测指令或火山</div>';
      return;
    }

    el.cmdResults.innerHTML = this.cmdItems
      .map((item, idx) => {
        if (item.type === 'cmd') {
          return `
            <button type="button" id="cmd-opt-${idx}" class="cmd-item ${idx === this.cmdIndex ? 'is-selected' : ''}" data-cmd-idx="${idx}" role="option" aria-selected="${idx === this.cmdIndex ? 'true' : 'false'}">
              <span class="cmd-badge">指令</span>
              <span class="cmd-main">
                <b>${esc(item.label)}</b>
                <small>${esc(item.desc || '')}</small>
              </span>
              ${item.shortcut ? `<kbd>${esc(item.shortcut)}</kbd>` : ''}
            </button>`;
        }
        const v = item.volcano;
        const cls = activityClass(v.y);
        return `
          <button type="button" id="cmd-opt-${idx}" class="cmd-item ${idx === this.cmdIndex ? 'is-selected' : ''}" data-cmd-idx="${idx}" role="option" aria-selected="${idx === this.cmdIndex ? 'true' : 'false'}">
            <span class="dot" style="background:${cls.color};color:${cls.color}"></span>
            <span class="cmd-main">
              <b>${esc(v.zh || v.n)} <small>${esc(v.n)}</small></b>
              <small>${esc(tCountry(v.c))} · ${esc(tType(v.t))} · ${esc(formatElevation(v.el))} · 最近 ${esc(formatActivityYear(v))}</small>
            </span>
            <span class="cmd-id">#${esc(v.id)}</span>
          </button>`;
      })
      .join('');
    this._syncCommandHighlight();
  }

  _syncCommandHighlight() {
    const rows = this.el.cmdResults?.querySelectorAll('[data-cmd-idx]') || [];
    rows.forEach((r, i) => {
      const on = i === this.cmdIndex;
      r.classList.toggle('is-selected', on);
      r.setAttribute('aria-selected', on ? 'true' : 'false');
      if (on) r.scrollIntoView({ block: 'nearest' });
    });
    if (this.el.cmdInput) {
      this.el.cmdInput.setAttribute('aria-activedescendant', rows[this.cmdIndex]?.id || '');
    }
  }

  _executeCommandItem(item) {
    if (!item) return;
    this.closeCommandPalette();
    if (item.type === 'cmd') item.run?.();
    else if (item.type === 'volcano') this.onSelect(item.volcano);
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
          ['证据可信', '#ffc83d'], ['证据存疑', '#93a1b5'], ['全新世扰动', '#3ce4ff']
        ]
      : this.encoding === 'type'
        ? [
            ['层状火山', '#ff5a28'], ['盾状火山', '#4da6ff'], ['破火山口', '#f5b971'],
            ['火山场', '#7ef2c2'], ['其他类型', '#c9a7ff']
          ]
        : ACTIVITY_CLASSES.map((c) => [c.label, c.color]);
    const modeInfo = ENCODING_MODES.find((m) => m.key === this.encoding) || ENCODING_MODES[0];
    this.el.legend.innerHTML = `
      <div class="legend-mode">${esc(modeInfo.label)} · ${esc(modeInfo.hint)}</div>
      <div class="legend-list">
        ${legendItems.map(([label, color]) => `<div class="legend-item"><span class="dot" style="background:${color};color:${color}"></span>${esc(label)}</div>`).join('')}
      </div>
      <details class="legend-note">
        <summary>数据口径 · ${esc(DATA_TERMS.notRealtime)}</summary>
        <div class="legend-note-body">
          <p>${esc(meta?.source?.note || '数据来源：史密森尼全球火山计划（GVP）公开数据。')}</p>
          <dl>${definitions.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl>
          <p>图层：${LAYER_MODES.map((m) => `${esc(m.label)}（${esc(m.hint)}）`).join('；')}</p>
          <p class="legend-caveat">${esc(DATA_TERMS.caveat)}：${caveats.map((c) => esc(c)).join(' ')}</p>
          <a href="${esc(meta?.source?.url || 'https://volcano.si.edu/')}" target="_blank" rel="noopener noreferrer">${esc(DATA_TERMS.source)}：${esc(meta?.source?.nameZh || 'GVP')} ↗</a>
        </div>
      </details>`;
  }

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
        <button class="daily-card daily-mystery" type="button" data-daily-mystery="${esc(mystery?.volcanoId || '')}" data-mystery-id="${esc(mystery?.id || '')}">
          <span class="daily-tag">每日一谜</span>
          <b>${esc(mystery?.question || '今天的谜题')}</b>
          <small>翻开深度档案 →</small>
        </button>`;
    } catch (err) {
      console.warn(err);
    }
  }

  setStats(text) {
    const el = this.el.stats;
    if (!el) return;
    el.textContent = text;
  }

  setAutoRotate(on) {
    if (!this.el.rotate) return;
    this.el.rotate.classList.toggle('is-on', on);
    this.el.rotate.setAttribute('aria-pressed', String(on));
  }

  setDetailView(view) {
    const target = view === 'story' ? 'story' : view === 'geophysics' ? 'geophysics' : view === 'petrology' ? 'petrology' : 'overview';
    this.detailView = target;
    for (const tab of this.el.detail.querySelectorAll('[data-detail-tab]')) {
      const active = tab.dataset.detailTab === target;
      tab.classList.toggle('is-active', active);
      tab.setAttribute('aria-selected', String(active));
    }
    for (const pane of this.el.detail.querySelectorAll('[data-detail-view]')) {
      pane.hidden = pane.dataset.detailView !== target;
    }
    if (target !== 'geophysics') this.seismic.stopLoop();
    if (target === 'petrology' && this.currentV) this._renderPetrologyPane(this.currentV);
    if (target === 'geophysics' && this.currentV) {
      const v = this.currentV;
      this._renderGeophysicsPane(v);
      this._syncRadarArcs(v);
      if (!this.getNearestPlate(v.la, v.lo)) {
        this.ensurePlates().then(() => {
          if (this.currentV?.id === v.id) {
            this._renderGeophysicsPane(v);
            this._syncRadarArcs(v);
          }
        });
      }
    }
    this.onLayoutChange?.();
  }

  setTourButtonActive(active) {
    if (!this.el.btnTour) return;
    this.el.btnTour.classList.toggle('is-on', Boolean(active));
    this.el.btnTour.setAttribute('aria-pressed', String(Boolean(active)));
  }

  showToast(message) {
    const el = this.el.toast;
    if (!el) return;
    // 先移除 hidden 让 live region 进入可访问树，再于下一帧写入内容，读屏器才会播报
    el.hidden = false;
    requestAnimationFrame(() => { el.innerHTML = message; });
    clearTimeout(this._toastTimer);
    this._toastTimer = setTimeout(() => { el.hidden = true; }, 4200);
  }

  /* ---------- 火山列表（带高程比例微柱条与构造标签） ---------- */

  _filterPredicate() {
    const q = this.query.trim().toLowerCase();
    const { country, activity, region, elevation } = this.filters;
    return (v) => {
      if (q) {
        if (!v._s.includes(q)) return false;
      } else if (this.tab === 'featured' && !v.ft) {
        return false;
      } else if (this.tab === 'recent' && !(v.y !== null && v.y >= 2000)) {
        return false;
      } else if (this.tab === 'favorites' && !this.favorites.has(v.id)) {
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
      const isFav = this.favorites.has(v.id);
      const isSub = typeof v.el === 'number' && v.el < 0;
      const elevPct = typeof v.el === 'number'
        ? Math.max(8, Math.min(100, Math.round((Math.abs(v.el) / (isSub ? 5000 : 6879)) * 100)))
        : 0;
      const elevLabel = typeof v.el === 'number' ? `${v.el} m` : '—';
      const tecTag = shortTectonicTag(v.ts);

      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'item';
      btn.dataset.id = v.id;
      btn.innerHTML = `
        <span class="dot" style="background:${cls.color};color:${cls.color}"></span>
        <span class="item-main">
          <span class="item-row-top">
            <span class="item-name">${esc(v.zh || v.n)}${String(v.id) === '221080' ? '<em class="item-specimen">写实标本</em>' : ''}${v.zh ? `<small>${esc(v.n)}</small>` : ''}</span>
            <span class="item-elev ${isSub ? 'is-sub' : ''}">${isFav ? '<em class="item-fav">★</em> ' : ''}${esc(elevLabel)}</span>
          </span>
          <span class="item-row-bot">
            <span class="item-sub">${esc(tCountry(v.c))}${tecTag ? ` · <i>${esc(tecTag)}</i>` : ''} · ${esc(formatYear(v.y))}</span>
            <span class="elev-spark" aria-hidden="true"><b class="${isSub ? 'is-sub' : ''}" style="width:${elevPct}%"></b></span>
          </span>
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
      more.textContent = `展开更多（剩余 ${this.filtered.length - this.rendered} 座）`;
      list.appendChild(more);
    } else if (this.filtered.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'list-empty';
      empty.textContent = this.tab === 'favorites'
        ? '尚未添加星标火山 · 可在任意火山详情页点击“☆ 星标”收藏'
        : '当前筛选条件下无匹配火山';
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

  /* ---------- 邻近火山雷达计算 ---------- */

  _computeNeighbors(v, maxKm = 650, limit = 5) {
    const scored = [];
    for (let i = 0; i < this.list.length; i++) {
      const item = this.list[i];
      if (item.id === v.id) continue;
      const km = haversineKm(v.la, v.lo, item.la, item.lo);
      if (km <= maxKm) scored.push({ volcano: item, km });
    }
    scored.sort((a, b) => a.km - b.km);
    return scored.slice(0, limit);
  }

  _syncRadarArcs(v) {
    if (!v || !this.radarLinksOn) {
      this.onRadarArcs?.([]);
      return;
    }
    const neighbors = this._computeNeighbors(v, 650, 4);
    const plate = this.getNearestPlate(v.la, v.lo);
    const arcs = neighbors.map((n) => ({
      from: [v.la, v.lo],
      to: [n.volcano.la, n.volcano.lo],
      color: '#3ce4ff',
      lift: Math.min(0.06, 0.012 + (n.km / 6371) * 0.14)
    }));
    if (plate && plate.distanceKm > 15 && plate.distanceKm < 1400) {
      arcs.push({
        from: [v.la, v.lo],
        to: [plate.lat, plate.lon],
        color: plate.subduction ? '#ff5a28' : '#f5b971',
        dashed: true,
        lift: 0.018
      });
    }
    this.onRadarArcs?.(arcs);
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
      this._syncPassportBadge();
      if (result.fresh.length) this.showToast(`点亮探索徽章 · <b>${result.fresh.map((b) => esc(b.name)).join('、')}</b>`);
    }
    this._highlightSelected(scroll);
    this.el.sidebar.classList.remove('is-open');
    this._syncSidebarInert();

    if (!v) {
      this.seismic.stopLoop();
      this.detailOpen = false;
      document.body.classList.remove('detail-open');
      this.el.detail.classList.remove('is-open');
      this.el.detail.setAttribute('aria-hidden', 'true');
      this.el.detail.inert = true;
      this.el.label.hidden = true;
      this.onRadarArcs?.([]);
      return;
    }

    const story = getVolcanoStory(v.id);
    const knownVei = story?.events?.find((ev) => ev.vei)?.vei;
    if (knownVei && VEI_SPECS[knownVei]) this.simVei = knownVei;

    const token = ++this.renderToken;
    this.detailOpen = true;
    document.body.classList.add('detail-open');
    this.detailView = 'overview';
    this.el.detail.innerHTML = this._detailHtml(v);
    this._renderSimilar(v);
      this.el.detail.classList.add('is-open');
      this.el.detail.setAttribute('aria-hidden', 'false');
      this.el.detail.inert = false;
      this.el.detail.querySelector('.detail-body').scrollTop = 0;
    this.el.label.innerHTML = `${esc(v.zh || v.n)}${v.zh ? `<small>${esc(v.n)}</small>` : ''}`;
    this._syncRadarArcs(v);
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
    const isFav = this.favorites.has(v.id);
    const hasArchive = ARCHIVE_IDS.has(v.id);
    const score = activityScore(v);
    const circumference = 2 * Math.PI * 17;
    const dashOffset = circumference * (1 - score / 100);
    const plate = this.getNearestPlate(v.la, v.lo);
    const osm = `https://www.openstreetmap.org/?mlat=${v.la}&mlon=${v.lo}#map=11/${v.la}/${v.lo}`;
    const gmaps = `https://www.google.com/maps/search/?api=1&query=${v.la},${v.lo}`;
    const amap = amapUrl(v.la, v.lo, v.zh || v.n);
    const gvp = `https://volcano.si.edu/volcano.cfm?vn=${v.id}`;
    const facts = [
      ['峰顶高程', formatElevation(v.el)],
      ['最近活动', formatActivityYear(v)],
      ['地貌类型', tType(v.t)],
      ['地理坐标', formatCoords(v.la, v.lo)],
      ['构造环境', translateTectonic(v.ts), true],
      ...(plate
        ? [[
            '板块边界测距',
            `约 ${plate.distanceKm} km · ${plate.subduction ? '俯冲消亡海沟' : '洋中脊/转换边界'}${plate.platePair ? ` (${plate.platePair})` : ''}`,
            true
          ]]
        : []),
      ['主导岩性', tRock(v.rock)],
      ['山体形态', tLandform(v.lf)],
      ['证据等级', tEvidence(v.ev)],
      ['GVP 档案号', `#${v.id}`],
      ['所属火山带', `${tRegion(v.r)}${v.sr ? ` · ${tSubregion(v.sr)}` : ''}`, true]
    ];

    return `
      <header class="detail-head">
        <div class="detail-title-group">
          <p class="detail-kicker">${esc(tCountry(v.c))} · ${esc(tRegion(v.r))}</p>
          <h2>${esc(v.zh || v.n)}</h2>
          ${v.zh ? `<p class="detail-en">${esc(v.n)}</p>` : ''}
        </div>
        <div class="detail-head-right">
          <div class="score-gauge" title="探索价值指数 ${score}/100：综合喷发年代、观测证据、海拔与地貌稀有度">
            <svg viewBox="0 0 40 40" width="40" height="40" aria-hidden="true">
              <circle cx="20" cy="20" r="17" fill="none" stroke="rgba(255,255,255,0.08)" stroke-width="2.6" />
              <circle cx="20" cy="20" r="17" fill="none" stroke="var(--gold)" stroke-width="2.6"
                      stroke-dasharray="${circumference.toFixed(1)}" stroke-dashoffset="${dashOffset.toFixed(1)}"
                      stroke-linecap="round" transform="rotate(-90 20 20)" />
            </svg>
            <span>${score}</span>
          </div>
          <button class="icon-btn" type="button" data-action="close" aria-label="关闭详情">×</button>
        </div>
      </header>
      <div class="detail-body">
        <div class="detail-tabs" role="tablist" aria-label="详情视图">
          <button class="detail-tab is-active" type="button" data-detail-tab="overview" role="tab" aria-selected="true">档案概览</button>
          <button class="detail-tab" type="button" data-detail-tab="geophysics" role="tab" aria-selected="false">深部构造与推演</button>
          <button class="detail-tab" type="button" data-detail-tab="petrology" role="tab" aria-selected="false">岩浆工厂</button>
          <button class="detail-tab" type="button" data-detail-tab="story" role="tab" aria-selected="false">历史事件</button>
        </div>
        <div class="detail-view" data-detail-view="overview">
          <div data-slot="photo"></div>
          <div class="actions-primary">
            <button class="btn btn-primary" type="button" data-action="locate">轨道飞抵</button>
            <button class="btn btn-terrain" type="button" data-action="terrain">3D 真实地形</button>
            <button class="btn btn-ghost" type="button" data-action="model">◈ 3D 火山体</button>
            <button class="btn ${hasArchive ? 'btn-gold' : 'btn-ghost'}" type="button" data-action="archive">${hasArchive ? '✦ 深度档案' : '深度档案'}</button>
          </div>
          <div class="actions-secondary">
            <button class="mini-action mini-action-cut" type="button" data-action="cutaway-focus" title="沿本火山经线剖开三维地球，直视地核与深部岩浆通道">◐ 地核根系</button>
            <button class="mini-action ${isFav ? 'is-fav' : ''}" type="button" data-action="favorite">${isFav ? '★ 已星标' : '☆ 星标'}</button>
            <button class="mini-action" type="button" data-action="compare">双山对比</button>
            <button class="mini-action" type="button" data-action="copy-link">分享深链</button>
            <a class="mini-action" href="${amap}" target="_blank" rel="noopener noreferrer">高德</a>
            <a class="mini-action" href="${osm}" target="_blank" rel="noopener noreferrer">OSM</a>
            <a class="mini-action" href="${gmaps}" target="_blank" rel="noopener noreferrer">Google</a>
            <a class="mini-action" href="${gvp}" target="_blank" rel="noopener noreferrer">GVP ↗</a>
          </div>
          <dl class="facts">
            ${facts
              .map(([k, val, wide]) => `<div${wide ? ' class="wide"' : ''}><dt>${k}</dt><dd>${esc(val)}</dd></div>`)
              .join('')}
          </dl>
          <div data-slot="intro"></div>
          <div data-slot="media"></div>
          <div data-slot="similar"></div>
          ${this._chinaLinksHtml(v)}
          <div data-slot="summary"></div>
          <p class="note">
            数据源：史密森尼全球火山计划（GVP）全新世火山目录。当前活动纪元分级：<span style="color:${cls.color}">${cls.label}</span>。
          </p>
        </div>
        <div class="detail-view" data-detail-view="geophysics" hidden>
          <div data-slot="geophysics"></div>
        </div>
        <div class="detail-view" data-detail-view="petrology" hidden>
          <div data-slot="petrology"></div>
        </div>
        <div class="detail-view" data-detail-view="story" hidden>
          <div data-slot="story"></div>
        </div>
      </div>`;
  }

  _renderSimilar(v) {
    const slot = this.el.detail.querySelector('[data-slot="similar"]');
    if (!slot) return;
    const similar = similarVolcanoes(v, this.list, 4);
    if (!similar.length) return;
    slot.innerHTML = `
      <section class="block similar-block">
        <h3>特征相似火山</h3>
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

  /** 岩浆工厂：构造×地壳×岩石的成因推理卡（教学推断） */
  _renderPetrologyPane(v) {
    const host = this.el.detail.querySelector('[data-slot="petrology"]');
    if (!host || !v) return;
    const fp = magmaFingerprint(v);
    const groups = petrogenesisGroups(this.list);
    const group = groups.find((g) => g.setting === fp.setting && g.crust.key === fp.crust.key);
    const sio2Pct = Math.round(((fp.inferredSio2 - 42) / 36) * 100);
    const escHtml = esc;
    host.innerHTML = `
      <section class="block petro-card">
        <div class="sim-lab-head">
          <div>
            <span class="sim-badge">MAGMA FACTORY · 岩浆工厂</span>
            <h3>从板块到熔岩：${escHtml(fp.settingLabel)}的成因链</h3>
          </div>
          <span class="sim-tag-caveat">教学成因推断</span>
        </div>
        <p class="sim-desc">${escHtml(fp.process)}。${escHtml(fp.crust.note)}。</p>
        <div class="petro-chain">
          <div class="petro-step"><span>构造背景</span><b>${escHtml(fp.settingLabel)}</b></div>
          <div class="petro-arrow">→</div>
          <div class="petro-step"><span>地壳厚度</span><b>${escHtml(fp.crust.label)}</b></div>
          <div class="petro-arrow">→</div>
          <div class="petro-step"><span>岩浆路径</span><b>${escHtml(fp.path)}</b></div>
          <div class="petro-arrow">→</div>
          <div class="petro-step"><span>主要岩石</span><b>${escHtml(fp.rock)}</b></div>
          <div class="petro-arrow">→</div>
          <div class="petro-step"><span>喷发风格</span><b>${escHtml(fp.style)}</b></div>
        </div>
        <div class="petro-metrics">
          <div><span>二氧化硅倾向</span><b>${escHtml(fp.silica)}</b></div>
          <div><span>黏度</span><b>${escHtml(fp.viscosity)}</b></div>
          <div><span>含气量</span><b>${escHtml(fp.gas)}</b></div>
          <div><span>典型地貌</span><b>${escHtml(fp.landform)}</b></div>
        </div>
        <div class="petro-sio2">
          <div class="petro-sio2-head"><span>推定 SiO₂ 含量（教学模型）</span><b>≈ ${fp.inferredSio2}%</b></div>
          <div class="petro-sio2-track"><span style="width:${sio2Pct}%"></span></div>
          <div class="petro-sio2-scale"><span>基性 · 低黏</span><span>中性</span><span>酸性 · 高黏</span></div>
        </div>
        ${group ? `<div class="petro-group">
          <div class="petro-group-head"><span>同成因组合</span><b>${group.count} 座火山</b></div>
          <p>主要岩石：${group.topRocks.map((r) => escHtml(r.name) + '（' + r.n + '）').join('、')}</p>
          <button class="btn btn-ghost" type="button" data-petro-highlight="${escHtml(group.key)}">在地球上高亮这组火山</button>
        </div>` : ''}
        <p class="petro-disclaimer">${escHtml(fp.disclaimer)}；实际喷发行为须以监测机构数据为准。</p>
      </section>`;
  }

  _renderGeophysicsPane(v) {
    const host = this.el.detail.querySelector('[data-slot="geophysics"]');
    if (!host || !v) return;
    const plate = this.getNearestPlate(v.la, v.lo);
    const svgHtml = buildTectonicSvg(v, plate);
    const spec = VEI_SPECS[this.simVei] || VEI_SPECS[6];
    const wind = getWindBelt(v.la);
    const simState = this.getSimulationState();
    const isThisSimulating = simState.active && simState.volcanoId === v.id;
    const cutawayOn = Boolean(this.getCutawayActive?.());
    const seis = deriveSeismicProfile(v);
    const sonarOn = this.seismic.sonarEnabled;
    const neighbors = this._computeNeighbors(v, 650, 5);

    host.innerHTML = `
      <div class="cutaway-inline-bar">
        <div>
          <strong>三维行星地核与深部通道解剖</strong>
          <small>沿 ${esc(v.zh || v.n)} 经线切开地球，透视俯冲板片或地幔热柱</small>
        </div>
        <button type="button" class="btn ${cutawayOn ? 'btn-gold' : 'btn-primary'}" data-action="cutaway-focus">
          ${cutawayOn ? '◐ 已对齐剖面' : '◐ 剖开三维地球'}
        </button>
      </div>

      <section class="block seismic-card">
        <div class="seismic-head">
          <div>
            <span class="sim-badge">VOLCANIC SEISMOGRAPH · 火脉地震声纳台</span>
            <h3>${esc(seis.regimeZh)}</h3>
          </div>
          <span class="sim-tag-caveat">教学合成信号</span>
        </div>
        <canvas class="seismic-canvas" id="detail-seismic-canvas" aria-label="火山速度波形与16频段实时频谱"></canvas>
        <div class="seismic-meta">
          <span>台站 <b>${esc(seis.stationCode)}</b></span>
          <span>主频 <b>${seis.dominantHz} Hz</b></span>
          <span>约化位移 D<sub>R</sub> <b>${seis.reducedDispCm2} cm²</b></span>
          <span>SiO₂ <b>~${seis.inferredSio2}%</b></span>
        </div>
        <p class="seismic-desc">${esc(seis.desc)}</p>
        <div class="seismic-actions">
          <button type="button" class="btn btn-ghost ${sonarOn ? 'is-on' : ''}" data-action="seismic-sonar" aria-pressed="${sonarOn}">
            ${sonarOn ? '◉ 声纳监听中' : '◉ 声纳监听'}
          </button>
          <button type="button" class="btn btn-ghost" data-action="seismic-pulse">⚡ 激发深部脉动</button>
        </div>
      </section>

      ${svgHtml}

      <section class="block sim-lab-card">
        <div class="sim-lab-head">
          <div>
            <span class="sim-badge">3D PLANETARY &amp; CLIMATE SIMULATOR</span>
            <h3>兰姆冲击波与「火山严冬」气候沙盒</h3>
          </div>
          <span class="sim-tag-caveat">教学物理推演 · 非实时预测</span>
        </div>
        <p class="sim-desc">在三维地球推演不同 VEI 爆发时的<strong>兰姆大气压力波</strong>、<strong>跨风带灰羽</strong>，或将该火山<strong>叠加注入 60 个月全球火山严冬气候沙盒</strong>（支持最多 5 座火山连锁并发）。</p>

        <div class="vei-selector" role="group" aria-label="选择推演 VEI 等级">
          ${[4, 5, 6, 7, 8].map((lvl) => `
            <button type="button" class="vei-btn ${this.simVei === lvl ? 'is-on' : ''}" data-sim-vei="${lvl}">
              <b>VEI ${lvl}</b>
            </button>`).join('')}
        </div>

        <dl class="sim-metrics">
          <div class="wide"><dt>爆发量级</dt><dd>${esc(spec.name)}</dd></div>
          <div><dt>喷出物总体积</dt><dd>${esc(spec.ejecta)}</dd></div>
          <div><dt>羽流穿透高度</dt><dd>${esc(spec.plumeKm)}</dd></div>
          <div class="wide"><dt>所在纬度行星风带</dt><dd>${esc(wind.name)}（${esc(wind.desc)}）</dd></div>
          <div class="wide"><dt>三级测地线影响圈</dt><dd><span class="ring-dot r1"></span>${spec.radiiKm[0]} km 核心高危 · <span class="ring-dot r2"></span>${spec.radiiKm[1]} km 厚灰沉降 · <span class="ring-dot r3"></span>${spec.radiiKm[2]} km 航空灰云</dd></div>
          <div class="wide"><dt>全球气候响应量级</dt><dd>${esc(spec.cooling)}</dd></div>
          <div class="wide"><dt>同量级历史参照</dt><dd>${esc(spec.analog)}</dd></div>
        </dl>

        <div class="sim-actions sim-actions-stack">
          <div class="sim-actions-row">
            <button type="button" class="btn btn-primary" data-action="sim-start">
              ${isThisSimulating ? '重新激发单源冲击波' : `启动 VEI ${this.simVei} 球面推演`}
            </button>
            <button type="button" class="btn btn-cyan" data-action="sim-chain-add" title="将当前火山加入多火山连锁气候降温沙盒">
              ❄ 叠加至火山严冬沙盒
            </button>
          </div>
          ${
            simState.active
              ? `<button type="button" class="btn btn-ghost" data-action="sim-stop">终止当前推演并恢复大气</button>`
              : `<button type="button" class="btn btn-ghost" data-action="open-climate-hud">打开 1815「无夏之年」与多火山气候控制台 →</button>`
          }
        </div>
      </section>

      <section class="block radar-card">
        <div class="radar-head">
          <h3>邻近火山群球面雷达 <small>650 km 半径</small></h3>
          <button type="button" class="radar-arc-toggle ${this.radarLinksOn ? 'is-on' : ''}" data-action="toggle-radar-arcs">
            ${this.radarLinksOn ? '测地飞线: 开' : '测地飞线: 关'}
          </button>
        </div>
        ${
          neighbors.length
            ? `<div class="neighbor-list">
                ${neighbors.map(({ volcano: nv, km }) => {
                  const nCls = activityClass(nv.y);
                  const dir = compassBearingZh(v.la, v.lo, nv.la, nv.lo);
                  return `
                    <button type="button" class="neighbor-item" data-neighbor-id="${esc(nv.id)}">
                      <span class="dot" style="background:${nCls.color};color:${nCls.color}"></span>
                      <span class="neighbor-main">
                        <b>${esc(nv.zh || nv.n)}</b>
                        <small>${esc(tType(nv.t))} · ${esc(formatElevation(nv.el))}</small>
                      </span>
                      <span class="neighbor-dist">${Math.round(km)} km · ${dir}</span>
                    </button>`;
                }).join('')}
              </div>`
            : '<div class="video-placeholder">半径 650 km 内无其他全新世火山（典型孤立大洋热点火山）。</div>'
        }
      </section>`;

    const seisCanvas = host.querySelector('#detail-seismic-canvas');
    if (seisCanvas) this.seismic.attach(seisCanvas, v);
  }

  /* ---------- 知识词典、深度档案、火山护照、侦探挑战 ---------- */

  openGlossary() {
    const el = this.el;
    if (!el.glossaryModal) return;
    if (!el.glossaryBody.dataset.ready) {
      el.glossaryBody.innerHTML = `
        <section class="data-card data-card-wide">
          <h3>行星火山学术语 <small>读懂地图上的每一项科学指标</small></h3>
          <div class="glossary-grid">
            ${GLOSSARY.map((item) => `
              <article class="glossary-item">
                <h4>${esc(item.term)}</h4>
                <span class="glossary-en">${esc(item.en)}</span>
                <p>${esc(item.text)}</p>
              </article>`).join('')}
          </div>
        </section>
        <section class="data-card data-card-wide" style="margin-top:14px">
          <h3>空间操作快捷键</h3>
          <div class="shortcut-list">
            ${SHORTCUTS.map(([key, label]) => `
              <div class="shortcut-row"><kbd>${esc(key)}</kbd><span>${esc(label)}</span></div>`).join('')}
          </div>
        </section>`;
      el.glossaryBody.dataset.ready = '1';
    }
    this._trackModalFocus(el.glossaryModal);
    el.glossaryModal.hidden = false;
    document.getElementById('glossary-close')?.focus();
  }

  async openArchive(volcanoId, { mysteryId } = {}) {
    const el = this.el;
    if (!el.archiveModal) return;
    this._trackModalFocus(el.archiveModal);
    el.archiveModal.hidden = false;
    el.archiveBody.innerHTML = '<div class="video-placeholder">正在调阅历史深度档案…</div>';
    document.getElementById('archive-close')?.focus();
    try {
      const mod = await import('./narrative.js');
      const archive = mod.getArchive(volcanoId);
      const mystery = mysteryId ? mod.MYSTERIES.find((m) => m.id === mysteryId) : null;
      if (!archive && !mystery) {
        el.archiveBody.innerHTML = '<div class="video-placeholder">这座火山暂未收录多章长文档案；推荐前往维苏威、皮纳图博、基拉韦厄、尼拉贡戈、斯特龙博利、富士山、喀拉喀托、圣托里尼、尔塔阿雷、克柳切夫斯科伊、埃里伯斯或比亚里卡体验完整人文独白档案。</div>';
        return;
      }
      document.getElementById('archive-title').textContent = archive?.title || mystery?.title || '未解之谜';
      document.getElementById('archive-sub').textContent = archive
        ? `${archive.hook} · 非实时历史资料`
        : '非实时历史资料';
      const targetId = archive?.volcanoId || mystery?.volcanoId;
      const volcano = this.list.find((v) => v.id === targetId);
      this._archiveTarget = volcano || null;
      el.archiveBody.innerHTML = `
        ${volcano ? `
          <div class="archive-lead">
            <button class="btn btn-ghost" type="button" data-archive-locate>在三维地球定位 ${esc(volcano.zh || volcano.n)}</button>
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
          <h3>科学未解之谜</h3>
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
      this._closeModal(this.el.archiveModal);
      const target = this._archiveTarget || this.currentV;
      if (target) this.onSelect?.(target);
    }
  }

  openPassport() {
    if (!this.el.passportModal) return;
    this._renderPassport();
    this._trackModalFocus(this.el.passportModal);
    this.el.passportModal.hidden = false;
    document.getElementById('passport-close')?.focus();
  }

  _renderPassport() {
    const stats = passportStats(this.passport, this.list);
    const badges = evaluateBadges(this.passport, this.list);
    const oldest = Number.isFinite(stats.oldest) ? stats.oldest : '—';
    this.el.passportBody.innerHTML = `
      <section class="passport-hero">
        <div class="passport-level"><span>${stats.level}</span></div>
        <div>
          <h3>等级 ${stats.level} · 行星火山探索官</h3>
          <p>已实地勘测 ${stats.count} 座火山，足迹跨越 ${stats.regions} 个火山带、${stats.countries} 个国家与地区。每探索 5 座火山晋升一级。</p>
        </div>
      </section>
      <div class="passport-stats">
        <div class="passport-stat"><b>${stats.count}</b><span>已勘测火山</span></div>
        <div class="passport-stat"><b>${stats.countries}</b><span>国家 / 地区</span></div>
        <div class="passport-stat"><b>${stats.highest ? Math.round(stats.highest) + ' m' : '—'}</b><span>登顶最高海拔</span></div>
        <div class="passport-stat"><b>${oldest}</b><span>最古老喷发纪年</span></div>
      </div>
      <section class="data-card data-card-wide" style="margin-top:14px">
        <h3>探索成就徽章 <small>${badges.filter((b) => b.unlocked).length} / ${badges.length} 已点亮</small></h3>
        <div class="badge-grid">
          ${badges.map((b) => `
            <article class="badge ${b.unlocked ? '' : 'is-locked'}">
              <div class="badge-head"><span class="badge-icon">${b.unlocked ? '✦' : '◇'}</span><b>${esc(b.name)}</b></div>
              <p>${esc(b.desc)}</p>
              <div class="badge-track"><i style="width:${Math.round((b.current / b.target) * 100)}%"></i></div>
              <small>${b.current} / ${b.target}${b.unlocked ? ' · 已点亮' : ''}</small>
            </article>`).join('')}
        </div>
      </section>
      <div class="passport-actions">
        <button class="btn btn-primary" type="button" data-passport-wander>✦ 随机奇遇新火山</button>
        <button class="btn btn-ghost" type="button" data-passport-quiz>火山侦探挑战</button>
        <button class="btn btn-ghost" type="button" data-passport-reset>重置足迹</button>
      </div>`;
  }

  _onPassportAction(e) {
    if (e.target.closest('[data-passport-wander]')) {
      this._closeModal(this.el.passportModal);
      this.onWander?.();
      return;
    }
    if (e.target.closest('[data-passport-quiz]')) {
      this._closeModal(this.el.passportModal);
      this.openQuiz();
      return;
    }
    if (e.target.closest('[data-passport-reset]')) {
      if (!window.confirm('确定清空探索足迹与成就徽章吗？')) return;
      this.passport = emptyPassport();
      savePassport(this.passport);
      this._syncPassportBadge();
      this._renderPassport();
      this.showToast('火山探索护照已重置');
    }
  }

  /* ---------- 行星编年史 · 时间机器 ---------- */

  openChronicle(events) {
    const el = this.el;
    if (!el.chronicleModal) return;
    if (el.cmdModal && !el.cmdModal.hidden) this.closeCommandPalette();
    if (el.gameModal && !el.gameModal.hidden) this.closeGame();
    this._trackModalFocus(el.chronicleModal);
    el.chronicleModal.hidden = false;
    this._chronicleEvents = events || [];
    // 初始渲染第一个事件的内容，避免详情卡空白；不启动播放
    if (events && events.length) this.renderChronicleEvent(events[0], 0);
    else this.renderChronicleTimeline([], -1);
    this.el.chroniclePlay?.focus();
  }

  closeChronicle() {
    const el = this.el;
    if (!el.chronicleModal || el.chronicleModal.hidden) return;
    this._closeModal(el.chronicleModal);
  }

  renderChronicleTimeline(events, activeIndex) {
    const el = this.el.chronicleTimeline;
    if (!el) return;
    this._chronicleEvents = events;
    el.innerHTML = events.map((ev, i) => {
      const on = i === activeIndex;
      const done = i < activeIndex;
      return "<button type=\"button\" class=\"chronicle-node" + (on ? " is-active" : "") + (done ? " is-done" : "") + "\" data-chronicle-index=\"" + i + "\" role=\"tab\" aria-selected=\"" + (on ? "true" : "false") + "\" title=\"" + this._escAttr(ev.title) + "\"><span class=\"chronicle-node-year\">" + this._escAttr(ev.yearLabel) + "</span><span class=\"chronicle-node-dot\"></span></button>";
    }).join("");
    const active = el.querySelector(".is-active");
    if (active) active.scrollIntoView({ block: "nearest", inline: "center", behavior: "smooth" });
  }

  _escAttr(s) { return String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;" })[c]); }

  renderChronicleEvent(evt, index) {
    const el = this.el;
    if (!evt) return;
    if (el.chronicleYear) el.chronicleYear.textContent = evt.yearLabel || String(evt.year);
    if (el.chronicleKind) el.chronicleKind.textContent = evt.kind === "live" ? "当代观测" : "历史时刻";
    if (el.chronicleTitle) el.chronicleTitle.textContent = evt.title || "";
    if (el.chronicleSub) el.chronicleSub.textContent = evt.subtitle || "";
    if (el.chronicleNarrative) el.chronicleNarrative.textContent = evt.narrative || "";
    const v = (this._chronicleEvents && this.list.find((x) => x.id === evt.volcanoId));
    if (el.chronicleVolcano) el.chronicleVolcano.textContent = v ? (v.zh || v.n) : "—";
    if (el.chronicleVei) el.chronicleVei.textContent = evt.vei ? "VEI " + evt.vei : "";
    if (el.chronicleCaption) el.chronicleCaption.textContent = evt.kind === "live" ? "正在观测 · " + (evt.yearLabel || "当代") : "时间定位 · " + (evt.yearLabel || evt.year);
    if (el.chronicleCounter) el.chronicleCounter.textContent = (index + 1) + " / " + (this._chronicleEvents?.length || 1);
    this.renderChronicleTimeline(this._chronicleEvents || [], index);
  }

  updateChronicleProgress(progress, playing) {
    if (this.el.chronicleProgressBar) this.el.chronicleProgressBar.style.width = Math.round(Math.max(0, Math.min(1, progress)) * 100) + "%";
    if (this.el.chroniclePlay) {
      this.el.chroniclePlay.textContent = playing ? "❚❚" : "▶";
      this.el.chroniclePlay.setAttribute("aria-label", playing ? "暂停编年史" : "播放编年史");
    }
  }

  updateChronicleSpeed(speed) {
    document.querySelectorAll("[data-speed]").forEach((btn) => {
      btn.classList.toggle("is-active", Number(btn.dataset.speed) === Number(speed));
    });
  }

  /* ---------- 火脉观测站 · 双模式互动实验室 ---------- */

  _activeGame() {
    return this.gameMode === 'command' ? this.commandGame : this.game;
  }

  _setGameMode(mode) {
    if (mode !== 'command' && mode !== 'run') return;
    this.gameMode = mode;
    const isCmd = mode === 'command';
    this.game?.deactivate();
    this.commandGame?.deactivate();
    document.querySelectorAll('[data-game-mode]').forEach((b) => {
      const on = b.dataset.gameMode === mode;
      b.classList.toggle('is-active', on);
      b.setAttribute('aria-selected', String(on));
    });
    document.getElementById('cmd-hud')?.toggleAttribute('hidden', !isCmd);
    document.getElementById('cmd-bar')?.toggleAttribute('hidden', !isCmd);
    document.getElementById('cmd-canvas')?.toggleAttribute('hidden', !isCmd);
    document.getElementById('game-hud')?.toggleAttribute('hidden', isCmd);
    document.getElementById('game-canvas')?.toggleAttribute('hidden', isCmd);
    const badge = document.getElementById('game-badge');
    const heading = document.getElementById('game-heading');
    const intro = document.getElementById('game-intro');
    const hint = document.getElementById('game-overlay-hint');
    const note = document.getElementById('game-tabs-note');
    if (note) note.textContent = isCmd
      ? '1 / 2 / 3 切换工具 · 点击地图执行 · 空格暂停 · F 加速'
      : '← → / A D 移动 · Shift 冲刺 · 接住补给 · 空格开始';
    if (isCmd) {
      if (badge) badge.textContent = 'ERUPTION COMMAND · 火山应急指挥推演';
      if (heading) heading.textContent = '火脉急报 · 观测站互动实验室';
      if (intro) intro.textContent = '从微震预警到熔岩漫流，在等高线地形图上调度疏散、导流屏障与测震网';
      if (hint) hint.textContent = '1 / 2 / 3 切换工具 · 点击地图执行 · 空格暂停 · F 加速';
      this.commandGame?._showOverlay('ready');
    } else {
      if (badge) badge.textContent = 'LAVA RUN · 熔岩逃生街机';
      if (heading) heading.textContent = '熔岩逃生 · 观测站互动实验室';
      if (intro) intro.textContent = '预警落点、Shift 冲刺闪避弹道火山弹，收集样本、电池与热盾';
      if (hint) hint.textContent = '空格 / 回车开始 · ← → 或 A D 移动 · Shift 冲刺 · 也可按住画面拖动';
      this.game?._showOverlay('ready');
    }
    const active = isCmd ? this.commandGame : this.game;
    if (!this.el.gameModal?.hidden) active?.activate();
    this.el.gameStart?.focus({ preventScroll: true });
    if (this.el.gameModal) {
      this.el.gameModal.scrollTop = 0;
      const dlg = this.el.gameModal.querySelector('.game-dialog');
      if (dlg) dlg.scrollTop = 0;
    }
  }

  openGame(mode) {
    const el = this.el;
    if (!el.gameModal) return;
    // 与其它弹窗互斥，避免输入/焦点冲突
    if (el.cmdModal && !el.cmdModal.hidden) this.closeCommandPalette();
    if (el.glossaryModal && !el.glossaryModal.hidden) this._closeModal(el.glossaryModal);
    if (el.dataModal && !el.dataModal.hidden) this._closeModal(el.dataModal);
    if (el.quizModal && !el.quizModal.hidden) this._closeModal(el.quizModal);
    this._trackModalFocus(el.gameModal);
    el.gameModal.hidden = false;
    this._setGameMode(mode || this.gameMode || 'command');
  }

  closeGame() {
    const el = this.el;
    if (!el.gameModal || el.gameModal.hidden) return;
    this.game?.deactivate();
    this.commandGame?.deactivate();
    this._closeModal(el.gameModal);
  }

  _onGameEvent(ev, source = 'run') {
    const inst = source === 'command' ? this.commandGame : this.game;
    if (ev.type === 'playing') {
      inst?._hideOverlay();
    } else if (ev.type === 'over') {
      inst?._showOverlay('over', ev);
    } else if (ev.type === 'tool' && source === 'command') {
      document.querySelectorAll('[data-tool]').forEach((b) => b.classList.toggle('is-active', b.dataset.tool === ev.tool));
    }
    if (source === 'command') {
      const sp = document.getElementById('cmd-speed');
      if (sp) sp.textContent = (this.commandGame?.state.speed || 1) + '× 速度';
    }
    this.onGameEvent?.(ev);
  }

  openQuiz() {
    if (!this.el.quizModal) return;
    this.quiz = { questions: buildQuiz(this.list, { count: 5 }), index: 0, correct: 0, answered: false };
    this._trackModalFocus(this.el.quizModal);
    this.el.quizModal.hidden = false;
    this._renderQuiz();
    document.getElementById('quiz-close')?.focus();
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
          <p>${passed ? '卓越的地质直觉！已点亮“火山侦探”徽章。' : '再接再厉，单轮答对 4 题即可点亮侦探徽章。'}</p>
          <p>历史最高纪录：${this.passport.quizBest || 0} 题</p>
        </div>
        <div class="quiz-feedback-actions" style="justify-content:center">
          <button class="btn btn-primary" type="button" data-quiz-restart>再挑战一轮</button>
          <button class="btn btn-ghost" type="button" data-quiz-passport>查看护照</button>
        </div>`;
      return;
    }
    const current = q.questions[q.index];
    host.innerHTML = `
      <div class="quiz-progress">
        <i><b style="width:${Math.round((q.index / q.questions.length) * 100)}%"></b></i>
        <span>第 ${q.index + 1} / ${q.questions.length} 题 · 命中 ${q.correct}</span>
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
      ${correct ? '精准命中！' : '遗憾偏离！'}目标为 <b>${esc(target?.zh || target?.n || '未知火山')}</b>。
      ${target ? `位于${esc(tCountry(target.c))}，属${esc(tType(target.t))}，高程 ${esc(formatElevation(target.el))}。` : ''}
      <div class="quiz-feedback-actions">
        <button class="btn btn-ghost" type="button" data-quiz-locate>飞往该火山</button>
        <button class="btn btn-primary" type="button" data-quiz-next>${q.index >= q.questions.length - 1 ? '结算成绩' : '下一题'}</button>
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
      this._closeModal(this.el.quizModal);
      this.openPassport();
      return;
    }
    if (e.target.closest('[data-quiz-locate]')) {
      const q = this.quiz.questions[this.quiz.index];
      const target = this.list.find((v) => v.id === q.answer);
      this._closeModal(this.el.quizModal);
      if (target) this.onSelect?.(target);
    }
  }

  _finishQuiz() {
    if (this.quiz.correct > (this.passport.quizBest || 0)) {
      this.passport = { ...this.passport, quizBest: this.quiz.correct };
      const result = markBadges(this.passport, this.list);
      this.passport = result.passport;
      savePassport(this.passport);
      this._syncPassportBadge();
      if (result.fresh.length) this.showToast(`点亮探索徽章 · <b>${result.fresh.map((b) => esc(b.name)).join('、')}</b>`);
    }
    this._renderQuiz();
  }

  /* ---------- 科学实验室与数据洞察弹窗（含比例尺天际线） ---------- */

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
    } else if (focusId) {
      const selA = el.dataBody.querySelector('[data-compare="a"]');
      const selB = el.dataBody.querySelector('[data-compare="b"]');
      if (selA) selA.value = this.compareIds[0];
      if (selB) selB.value = this.compareIds[1];
    }
    // 每次打开动态更新真实比例尺天际线（将当前选中的火山动态插入天际线对比）
    const skylineSlot = el.dataBody.querySelector('[data-slot="skyline"]');
    if (skylineSlot) {
      import('./skyline.js').then(({ buildScaleSkylineSvg }) => {
        if (skylineSlot.isConnected) skylineSlot.innerHTML = buildScaleSkylineSvg(this.currentV);
      }).catch(() => {});
    }

    this._renderCompare();
    this.loadDetails()
      .then((details) => {
        this.details = details;
        this._renderThemes();
        if (!el.dataModal.hidden) this._renderCompare();
      })
      .catch(() => {});
    if (el.dataModal.hidden) this._trackModalFocus(el.dataModal);
    el.dataModal.hidden = false;
    document.getElementById('data-close').focus();
  }

  /** 主题星群卡片：按气质策展的火山集合 */
  _renderThemes() {
    const slot = this.el.dataBody?.querySelector('[data-slot="themes"]');
    if (!slot) return;
    const themes = buildThemes(this.list, this.details);
    slot.innerHTML = themes.map((t) => `
      <button type="button" class="theme-card" data-theme-id="${esc(t.id)}" data-theme-ids="${t.volcanoIds.join(',')}">
        <span class="theme-sub">${esc(t.subtitle)}</span>
        <b>${esc(t.name)}</b>
        <span class="theme-desc">${esc(t.desc)}</span>
        <span class="theme-count">${t.count} 座火山 →</span>
      </button>`).join('');
  }

  _buildDataCharts() {
    const list = this.list;

    const decades = {};
    list.forEach((v) => {
      if (typeof v.y !== 'number' || v.y < 1800) return;
      const d = Math.floor(v.y / 10) * 10;
      decades[d] = (decades[d] || 0) + 1;
    });
    const decEntries = Object.entries(decades).map(([y, n]) => [Number(y), n]).sort((a, b) => a[0] - b[0]);
    const decMax = Math.max(1, ...decEntries.map((e) => e[1]));

    const W = 760, H = 230, padL = 52, padR = 18, padT = 16, padB = 28;
    const plotW = W - padL - padR;
    const plotH = H - padT - padB;
    const minEl = -5500, maxEl = 7000;
    const xOfLat = (lat) => padL + ((lat + 85) / 170) * plotW;
    const yOfEl = (el) => padT + (1 - (Math.max(minEl, Math.min(maxEl, el)) - minEl) / (maxEl - minEl)) * plotH;
    const seaY = yOfEl(0);
    const eqX = xOfLat(0);

    const scatterDots = list
      .filter((v) => typeof v.el === 'number' && typeof v.la === 'number')
      .map((v) => {
        const cls = activityClass(v.y);
        const cx = xOfLat(v.la).toFixed(1);
        const cy = yOfEl(v.el).toFixed(1);
        const r = v.ft ? 3.4 : 2.1;
        return `<circle cx="${cx}" cy="${cy}" r="${r}" fill="${cls.color}" fill-opacity="${v.ft ? '0.92' : '0.58'}" class="scatter-pt" data-jump-volcano="${esc(v.id)}"><title>${esc(v.zh || v.n)}（纬度 ${v.la.toFixed(1)}°，海拔 ${v.el} m）· 点击飞越</title></circle>`;
      })
      .join('');

    const tecRows = [
      { key: 'Subduction', label: '俯冲消亡带' },
      { key: 'Rift', label: '裂谷扩张带' },
      { key: 'Intraplate', label: '板内热点' }
    ];
    const rockCols = [
      { label: '安山/玄武安山岩', test: /Andesite/i },
      { label: '玄武/苦橄玄武岩', test: /^Basalt/i },
      { label: '英安/流纹岩(高硅)', test: /Dacite|Rhyolite/i },
      { label: '粗面/响岩/碱性岩', test: /Trachy|Phonolite|Foidite/i }
    ];
    const matrixCounts = tecRows.map((row) =>
      rockCols.map((col) =>
        list.filter((v) => (v.ts || '').includes(row.key) && col.test.test(v.rock || '')).length
      )
    );
    const matrixMax = Math.max(1, ...matrixCounts.flat());

    const typeRaw = {};
    list.forEach((v) => {
      let t = v.t || '未知';
      if (/^Stratovolcano/.test(t)) t = '成层火山';
      else if (/^Shield/.test(t)) t = '盾状火山';
      else if (/^Caldera/.test(t)) t = '破火山口';
      else if (/^Complex|^Compound/.test(t)) t = '复合火山';
      else if (/volcanic field/i.test(t)) t = '火山场';
      else if (/Lava dome/.test(t)) t = '熔岩穹丘';
      else if (/Cone|cone/.test(t)) t = '火山锥';
      else if (/Fissure|Crater|Maar/.test(t)) t = '裂隙/火口';
      else if (t === '未知' || t === 'null') t = '其他/不明';
      else t = '其他';
      typeRaw[t] = (typeRaw[t] || 0) + 1;
    });
    const typeEntries = Object.entries(typeRaw).sort((a, b) => b[1] - a[1]);
    const typeTotal = list.length;
    const palette = ['#ff5a28', '#f5b971', '#ff8f5e', '#3ce4ff', '#5b8fff', '#c9a24b', '#7f8a9c', '#9aa8bd'];

    let acc = 0;
    const R = 54, C = 2 * Math.PI * R;
    const donutSegments = typeEntries.map(([, n], i) => {
      const frac = n / typeTotal;
      const dash = `${frac * C} ${C - frac * C}`;
      const offset = -acc * C;
      acc += frac;
      return `<circle cx="70" cy="70" r="${R}" fill="none" stroke="${palette[i % palette.length]}" stroke-width="16" stroke-dasharray="${dash}" stroke-dashoffset="${offset}" transform="rotate(-90 70 70)"><title>${n} 座</title></circle>`;
    }).join('');

    const regionRaw = {};
    list.forEach((v) => { if (v.r) regionRaw[v.r] = (regionRaw[v.r] || 0) + 1; });
    const regionEntries = Object.entries(regionRaw).sort((a, b) => b[1] - a[1]).slice(0, 6);
    const regionShort = (s) => tRegion(s).replace(/火山地区?$/i, '').replace(/火山群$/, '');
    const regionMax = Math.max(1, ...regionEntries.map((e) => e[1]));

    const activityEntries = ACTIVITY_CLASSES.map((c) => ({
      ...c,
      n: list.filter((v) => activityClass(v.y).key === c.key).length
    }));
    const activityMax = Math.max(1, ...activityEntries.map((e) => e.n));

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

    const submarineCount = list.filter((v) => typeof v.el === 'number' && v.el < 0).length;
    const highest = list.reduce((best, v) => (typeof v.el === 'number' && v.el > (best?.el ?? -Infinity) ? v : best), null);

    return `
      <div class="kpi-strip">
        <div class="kpi-box"><span>全新世火山总数</span><b>${list.length}</b><small>Smithsonian GVP 目录</small></div>
        <div class="kpi-box"><span>21 世纪以来活跃</span><b>${list.filter((v) => v.y >= 2000).length}</b><small>占全球 ${((list.filter((v) => v.y >= 2000).length / list.length) * 100).toFixed(1)}%</small></div>
        <div class="kpi-box"><span>深海/水下火山</span><b>${submarineCount}</b><small>洋中脊与岛弧海山</small></div>
        <div class="kpi-box"><span>行星最高火山锥</span><b>${highest ? `${highest.el} m` : '—'}</b><small>${esc(highest ? (highest.zh || highest.n) : '')}</small></div>
      </div>

      <div class="data-grid">
        <section class="data-card data-card-wide">
          <h3>行星火山 × 人类地标 真实比例尺天际线 <small>虚线轮廓表示水下海底火山基座 · 点击任意山体剪影可直接飞越</small></h3>
          <div data-slot="skyline"></div>
        </section>

        <section class="data-card data-card-wide">
          <h3>全球 1,209 座火山「纬度 × 高程」分布图谱 <small>点击任意光点直接飞越 · 蓝线为海平面 (0 m)</small></h3>
          <svg viewBox="0 0 ${W} ${H}" class="scatter-svg" aria-label="全球火山纬度与海拔分布散点图">
            <rect x="${padL}" y="${seaY}" width="${plotW}" height="${H - padB - seaY}" fill="rgba(42, 130, 210, 0.08)" />
            <line x1="${padL}" y1="${seaY}" x2="${W - padR}" y2="${seaY}" stroke="#3ce4ff" stroke-width="1" stroke-dasharray="4,3" />
            <line x1="${eqX}" y1="${padT}" x2="${eqX}" y2="${H - padB}" stroke="rgba(255,255,255,0.14)" stroke-width="1" stroke-dasharray="3,3" />
            ${[6000, 3000, 0, -3000].map((el) => {
              const y = yOfEl(el);
              return `<line x1="${padL}" y1="${y}" x2="${W - padR}" y2="${y}" stroke="rgba(255,255,255,0.06)" />
                      <text x="${padL - 6}" y="${y + 3}" fill="#8ea0b8" font-size="9.5" text-anchor="end">${el}m</text>`;
            }).join('')}
            ${[-60, -30, 0, 30, 60].map((lat) => {
              const x = xOfLat(lat);
              const lbl = lat === 0 ? '赤道 0°' : lat > 0 ? `${lat}°N` : `${Math.abs(lat)}°S`;
              return `<text x="${x}" y="${H - 8}" fill="#8ea0b8" font-size="9.5" text-anchor="middle">${lbl}</text>`;
            }).join('')}
            ${scatterDots}
          </svg>
        </section>

        <section class="data-card data-card-wide">
          <h3>板块构造环境 × 主导岩石地球化学矩阵 <small>定量揭示俯冲带富集高黏度安山/英安质爆炸火山、裂谷与热点富集玄武质溢流火山</small></h3>
          <div class="matrix-wrap">
            <table class="geo-matrix">
              <thead>
                <tr>
                  <th>构造背景 \\ 岩浆岩性</th>
                  ${rockCols.map((c) => `<th>${esc(c.label)}</th>`).join('')}
                </tr>
              </thead>
              <tbody>
                ${tecRows.map((row, rIdx) => `
                  <tr>
                    <th>${esc(row.label)}</th>
                    ${matrixCounts[rIdx].map((val) => {
                      const ratio = val / matrixMax;
                      const bg = `rgba(255, 90, 40, ${(0.05 + ratio * 0.52).toFixed(2)})`;
                      return `<td style="background:${bg}"><b>${val}</b><span>座</span></td>`;
                    }).join('')}
                  </tr>`).join('')}
              </tbody>
            </table>
          </div>
        </section>

        <section class="data-card data-card-wide">
          <div class="compare-head-row">
            <h3>跨洋双火山遥测与大圆飞线对比 <small>在三维地球上连接任意两座火山并测量球面弧距</small></h3>
            <button type="button" class="btn btn-primary" data-action="compare-globe-arc">在 3D 地球绘制跨洋飞线</button>
          </div>
          <div class="compare-controls">
            <label>火山 A <select data-compare="a">${compareOptions(this.compareIds[0])}</select></label>
            <span class="compare-vs">VS</span>
            <label>火山 B <select data-compare="b">${compareOptions(this.compareIds[1])}</select></label>
          </div>
          <div data-slot="compare-result"></div>
        </section>

        <section class="data-card data-card-wide">
          <h3>主题星群 <small>按火山气质策展，一键在地球上点亮同类火山</small></h3>
          <div class="theme-grid" data-slot="themes"></div>
        </section>

        <section class="data-card data-card-wide">
          <h3>近现代喷发活动节律 <small>1800 年至今，按十年统计（含现代观测能力提升效应）</small></h3>
          <div class="bar-chart">
            ${decEntries.map(([y, n]) => `
              <div class="bar-item" title="${y}s：${n} 座">
                <div class="bar-track"><div class="bar-fill" style="height:${Math.max(4, (n / decMax) * 100)}%"></div></div>
                <span class="bar-label">${String(y).slice(2)}</span>
              </div>`).join('')}
          </div>
        </section>

        <section class="data-card">
          <h3>全球火山地貌谱系</h3>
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
          <h3>核心火山带与活动纪元</h3>
          <div class="region-chart">
            ${regionEntries.map(([r, n]) => `
              <div class="region-row">
                <span class="region-name" title="${esc(r)}">${esc(regionShort(r))}</span>
                <div class="region-track"><div class="region-fill" style="width:${(n / regionMax) * 100}%"></div></div>
                <b>${n}</b>
              </div>`).join('')}
          </div>
          <h3 style="margin-top:18px">最近喷发纪元分布</h3>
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
          <h3>文明纪事里程碑喷发 <small>仅标注公开史实明确给出 VEI 等级的历史事件</small></h3>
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
        </section>

        <section class="data-card data-card-wide data-source-card">
          <h3>数据口径与科学严谨性声明 <small>${esc(DATA_TERMS.notRealtime)}</small></h3>
          <p>${esc(this.meta?.source?.note || '数据来源：史密森尼全球火山计划（GVP）公开数据。')}</p>
          <div class="source-grid">
            <div><h4>时间观察窗口</h4><ul>${TIME_WINDOWS.map((w) => `<li><b>${esc(w.label)}</b> · ${esc(w.hint)}</li>`).join('')}</ul></div>
            <div><h4>核心指标定义</h4><ul>${(this.meta?.definitions || []).map(([k, v]) => `<li><b>${esc(k)}</b> · ${esc(v)}</li>`).join('')}</ul></div>
          </div>
          <p class="note">${esc(DATA_TERMS.caveat)}：${(this.meta?.caveats || []).map((c) => esc(c)).join(' ')}</p>
          <a class="source-link" href="${esc(this.meta?.source?.url || 'https://volcano.si.edu/')}" target="_blank" rel="noopener noreferrer">查阅 Smithsonian GVP 官方数据库 ↗</a>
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
    const distKm = Math.round(haversineKm(pair[0].la, pair[0].lo, pair[1].la, pair[1].lo));
    const elevDiff = (typeof pair[0].el === 'number' && typeof pair[1].el === 'number')
      ? `${Math.abs(pair[0].el - pair[1].el)} 米`
      : '—';
    const card = (v) => {
      const d = this.details?.[v.id];
      const rows = [
        ['国家 / 地区', `${tCountry(v.c)} · ${tRegion(v.r)}`],
        ['火山类型', tType(v.t)],
        ['峰顶高程', formatElevation(v.el)],
        ['最近活动', formatActivityYear(v)],
        ['探索价值指数', `${activityScore(v)} / 100`],
        ['主导岩性', tRock(v.rock)],
        ['构造环境', translateTectonic(v.ts) || '暂无数据'],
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
    host.innerHTML = `
      <div class="compare-summary-bar">
        <span>球面大圆弧距 <b>${distKm.toLocaleString('zh-CN')} km</b></span>
        <span>相对高程差 <b>${elevDiff}</b></span>
      </div>
      <div class="compare-grid">${pair.map(card).join('')}</div>`;
  }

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

  _chinaLinksHtml(v) {
    const groups = [
      { title: '百科与影像检索', links: platformLinks(v) },
      { title: '国内卫星底图', links: satelliteLinks(v) },
      { title: '权威词条直链', links: curatedLinks(v) }
    ].filter((g) => g.links.length);

    return `
      <section class="block china-links">
        <h3>外部资料与卫星图</h3>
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
        <figure class="photo hero-photo">
          <img src="${esc(d.p)}" alt="${esc(v.zh || v.n)}" loading="lazy" referrerpolicy="no-referrer" />
          <figcaption>
            <span>GVP 实地影像${credit ? ` · 摄影 ${esc(credit)}` : ''}</span>
          </figcaption>
        </figure>`;
    } else {
      photoSlot.innerHTML = '';
    }

    const intro = d?.d || d?.o;
    if (intro) {
      const tags = (d?.tg || []).map((t) => `<span class="tag">${esc(t)}</span>`).join('');
      body.querySelector('[data-slot="intro"]').innerHTML = `
        <section class="block">
          <h3>地质志略</h3>
          <p class="editorial-prose">${esc(intro)}</p>
          ${tags ? `<div class="tags">${tags}</div>` : ''}
        </section>`;
    }

    this._renderGeophysicsPane(v);

    const storySlot = body.querySelector('[data-slot="story"]');
    if (storySlot) storySlot.innerHTML = this._storyHtml(v, d);

    if (d?.s || d?.hs) {
      body.querySelector('[data-slot="summary"]').innerHTML = `
        <section class="block">
          <h3>GVP 英文原始地质摘要</h3>
          <details class="summary-toggle">
            <summary>展开 Smithsonian GVP 英文档案原文</summary>
            <p class="summary" data-role="summary-text">${d?.s ? esc(d.s) : '展开后按需加载…'}</p>
          </details>
        </section>`;
      const toggle = body.querySelector('.summary-toggle');
      toggle.addEventListener('toggle', () => {
        if (toggle.open && !d?.s) this._ensureSummary(v.id, toggle.querySelector('[data-role="summary-text"]'));
      });
    }

    this._refreshMedia();
  }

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
              <small>出处：${esc(event.source || 'GVP 与公开资料')}</small>
            </div>
          </article>`).join('')
      : '<div class="video-placeholder">暂无结构化编年事件；可点击“深度档案”阅读长文叙事，或切换至“深部构造与推演”启动三维物理模拟。</div>';

    return `
      <section class="block story-intro">
        <h3>${story ? '历史喷发纪事' : '地质档案速览'}</h3>
        <p class="editorial-prose">${esc(intro || '暂无可展示的火山纪事。')}</p>
        ${tags.length ? `<div class="tags">${tags.map((t) => `<span class="tag">${esc(t)}</span>`).join('')}</div>` : ''}
        ${
          d?.eruptionCount != null
            ? `<p class="note">据 GVP 英文摘要原文“${esc(d.eruptionCountPhrase)}”，可考喷发记录为 ${esc(d.eruptionCount)} 次。</p>`
            : ''
        }
      </section>
      <section class="block">
        <h3>关键编年节点</h3>
        <div class="story-events">${cards}</div>
        <p class="note">注：编年节点严格依据 GVP 目录与公认史实，不对未核实的 VEI 或伤亡做推测。</p>
      </section>`;
  }

  async _ensureSummary(id, target) {
    if (!this.loadSummaries) {
      target.textContent = '暂无英文摘要';
      return;
    }
    if (!this.summaries) {
      target.textContent = '正在调取英文档案…';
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
    el.tourKicker.textContent = `CHRONICLE ${String(index + 1).padStart(2, '0')} / ${String(total).padStart(2, '0')}`;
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
    el.tourNext.textContent = index === total - 1 ? '结束纪事' : '下一章';
    el.tourNext.dataset.final = index === total - 1 ? '1' : '0';
  }

  hideTour() {
    if (this.el.tourCard) this.el.tourCard.hidden = true;
    this.setTourButtonActive(false);
  }

  /* ---------- 影像 ---------- */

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
        <h3>本火山实拍喷发影像</h3>
        ${clips.map((clip) => this._videoHtml(clip)).join('')}
      </section>`;
  }

  async _loadVideos() {
    try {
      const res = await fetch(`${BASE}videos/manifest.json`);
      if (!res.ok) throw new Error(String(res.status));
      const data = await res.json();
      this.clips = (data.clips || []).map((c) => ({
        ...c,
        // src 为 manifest 中的相对路径（如 media/videos/xxx.webm），poster 在 public/videos/posters/ 下
        url: resolveMediaUrl(c.src, ''),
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
      const cls = activityClass(v.y);
      t.innerHTML = `
        <span class="tooltip-dot" style="background:${cls.color}"></span>
        <span><b>${esc(v.zh || v.n)}</b>${v.zh ? `<small>${esc(v.n)}</small>` : ''}<small>· ${esc(tCountry(v.c))} · ${esc(formatElevation(v.el))}</small></span>`;
    }
    if (this._tooltipX !== x) { t.style.setProperty('--x', `${x}px`); this._tooltipX = x; }
    if (this._tooltipY !== y) { t.style.setProperty('--y', `${y}px`); this._tooltipY = y; }
    t.hidden = false;
  }

  hideTooltip() {
    this.el.tooltip.hidden = true;
    this._tooltipId = null;
  }

  updateLabel(pos, visible) {
    const l = this.el.label;
    if (!visible) {
      if (!l.hidden) l.hidden = true;
      return;
    }
    if (l.hidden) l.hidden = false;
    if (this._labelX !== pos.x) { l.style.setProperty('--x', `${pos.x}px`); this._labelX = pos.x; }
    if (this._labelY !== pos.y) { l.style.setProperty('--y', `${pos.y}px`); this._labelY = pos.y; }
  }
}
