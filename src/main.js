import * as THREE from 'three';
import { ScrollStory } from './scrollytelling.js';
import './style.css';
import { Globe, latLonToVector3, vector3ToLatLon } from './globe.js';
import { haversineKm } from './coords.js';
import { VolcanoLayer } from './volcanoLayer.js';
import { UI } from './ui.js';
import { setupTerrain } from './terrain.js';
import { TOUR_CHAPTERS } from './stories.js';
import { EruptionSimulator } from './geophysics.js';
import { createAmbientAudio } from './audio.js';
import { Chronicle, CHRONICLE_EVENTS } from './chronicle.js';
import { petrogenesisGroups } from './petrology.js';
import { tRegion, tType, formatActivityYear } from './i18n.js';
import { openVolcanoModel, closeVolcanoModel, initVolcanoModelControls } from './volcanoModel.js';

const BASE = import.meta.env.BASE_URL;

const canvas = document.getElementById('globe');
const loadingEl = document.getElementById('loading');

let ui = null;
let globeReady = false;
let dataReady = false;
let loadingFallbackTimer = 0;

function hideLoading() {
  if (globeReady && dataReady) {
    loadingEl.classList.add('is-hidden');
    if (loadingFallbackTimer) {
      clearTimeout(loadingFallbackTimer);
      loadingFallbackTimer = 0;
    }
  }
}

function showFatal(message) {
  loadingEl.querySelector('p').textContent = message;
  const ring = loadingEl.querySelector('.loading-ring');
  if (ring) ring.style.display = 'none';
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function fetchJson(path, { timeout = 8000, retries = 1 } = {}) {
  let lastError;
  for (let attempt = 0; attempt <= retries; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeout);
    try {
      const res = await fetch(`${BASE}${path}`, { signal: controller.signal });
      if (!res.ok) throw new Error(`${path} 加载失败（${res.status}）`);
      return await res.json();
    } catch (err) {
      lastError = err.name === 'AbortError'
        ? new Error(`${path} 加载超时`)
        : err;
      if (attempt < retries) await sleep(300);
    } finally {
      clearTimeout(timer);
    }
  }
  throw lastError;
}

const LENS_LABELS = {
  orbit: 'LENS · TRUE ORBIT',
  magma: 'LENS · MAGMA X-RAY',
  relief: 'LENS · TOPO RELIEF'
};

const ambient = createAmbientAudio();

const globe = new Globe(canvas, {
  onReady: () => {
    globeReady = true;
    hideLoading();
  },
  onAutoRotateChange: (on) => ui?.setAutoRotate(on),
  onHighDetailChange: (on) => {
    const btn = document.getElementById('toggle-hd');
    if (!btn) return;
    btn.classList.toggle('is-on', on);
    btn.setAttribute('aria-pressed', String(on));
    try { localStorage.setItem('volcano-globe-hd', on ? '1' : '0'); } catch { /* 存储被禁用时忽略 */ }
  },
  onFlyStart: (angle) => ambient.playFly(angle),
  onLensChange: (lens) => {
    document.querySelectorAll('[data-planet-lens]').forEach((btn) => {
      btn.classList.toggle('is-on', btn.dataset.planetLens === lens);
    });
    const el = document.getElementById('telemetry-lens');
    if (el) el.textContent = LENS_LABELS[lens] || LENS_LABELS.orbit;
  }
});

loadingFallbackTimer = setTimeout(() => {
  globeReady = true;
  hideLoading();
}, 15000);

/** 将顶栏真实高度写入 CSS 变量，避免窄屏下 height:auto 时定位元素被遮挡 */
function syncTopbarHeight() {
  const topbar = document.querySelector('.topbar');
  if (!topbar) return;
  const h = Math.round(topbar.getBoundingClientRect().height);
  if (h > 0) document.documentElement.style.setProperty('--topbar-live-h', `${h}px`);
}

// 顶栏内容可能异步变化（字体/文案），用 ResizeObserver 持续同步真实高度
if (typeof ResizeObserver !== 'undefined') {
  const topbarEl = document.querySelector('.topbar');
  if (topbarEl) {
    const topbarObserver = new ResizeObserver(() => syncTopbarHeight());
    topbarObserver.observe(topbarEl);
  }
}

/** 根据左侧抽屉收起状态与右侧详情面板可见度，动态对齐地球视觉中心 */
function updateLayout(immediate = false) {
  syncTopbarHeight();
  // 影院模式：行星完全居中于全视口，不受侧栏/详情面板宽度影响
  if (document.body.classList.contains('mode-cinema')) {
    globe.setViewShift(0, immediate);
    return;
  }
  const w = window.innerWidth;
  if (w <= 900) {
    globe.setViewShift(0, immediate);
    return;
  }
  const drawerCollapsed = document.body.classList.contains('drawer-collapsed');
  const leftEdge = drawerCollapsed ? 0 : (document.getElementById('sidebar')?.offsetWidth || 336) + 16;
  const detail = document.getElementById('detail');
  const rightEdge = ui && ui.detailOpen ? w - (detail?.offsetWidth || 400) - 16 : w;
  const center = (leftEdge + rightEdge) / 2;
  globe.setViewShift(w / 2 - center, immediate);
}

function formatTelemetryCoords(lat, lon) {
  const ns = lat >= 0 ? 'N' : 'S';
  const ew = lon >= 0 ? 'E' : 'W';
  return `LAT ${Math.abs(lat).toFixed(2)}°${ns} · LON ${Math.abs(lon).toFixed(2)}°${ew}`;
}

async function start() {
  let legacyDetails = null;
  let detailsPromise = null;
  const loadDetails = () => {
    if (!detailsPromise) {
      detailsPromise = fetchJson('data/details-core.json')
        .catch(async (err) => {
          console.warn(err);
          legacyDetails = await fetchJson('data/details.json').catch(() => ({}));
          return legacyDetails;
        })
        .then((details) => {
          ui?.updateScrollStoryDetails(details);
          return details;
        });
    }
    return detailsPromise;
  };

  const [list, meta] = await Promise.all([
    fetchJson('data/volcanoes.json'),
    fetchJson('data/meta.json', { retries: 0 }).catch(() => null)
  ]);

  let summariesCache = null;
  const loadSummaries = async () => {
    if (summariesCache) return summariesCache;
    try {
      summariesCache = await fetchJson('data/details-summary.json');
    } catch (err) {
      console.warn(err);
      summariesCache = legacyDetails || (await fetchJson('data/details.json').catch(() => ({})));
    }
    return summariesCache;
  };

  const layer = new VolcanoLayer(globe, list);
  const simulator = new EruptionSimulator(globe);
  const indexById = new Map(list.map((v, i) => [v.id, i]));
  let tour = null;
  let scrollStory = null;
  let chronicle = null;
  let presenting = false;
  let compareArcActive = false;
  let effects = null;

  const simBanner = document.getElementById('sim-banner');
  const simBannerTitle = document.getElementById('sim-banner-title');
  const simBannerSub = document.getElementById('sim-banner-sub');
  const arcBanner = document.getElementById('arc-banner');
  const arcBannerText = document.getElementById('arc-banner-text');
  const telemetryCoordsEl = document.getElementById('telemetry-coords');
  const telemetryAltEl = document.getElementById('telemetry-alt');

  const hashParams = () => new URLSearchParams(location.hash.replace(/^#/, ''));
  function writeHash(values) {
    const params = hashParams();
    for (const [key, value] of Object.entries(values)) {
      if (value == null || value === '') params.delete(key);
      else params.set(key, String(value));
    }
    const qs = params.toString();
    history.replaceState(null, '', qs ? `#${qs}` : location.pathname + location.search);
  }

  function stopSimulation() {
    simulator.stop();
    if (simBanner) simBanner.hidden = true;
  }

  function startSimulation(volcano, vei = 6) {
    if (!volcano) return;
    simulator.start(volcano, vei);
    ambient.playEruption(vei);
    if (simBanner) {
      simBanner.hidden = false;
      simBannerTitle.textContent = `${volcano.zh || volcano.n} · VEI ${vei} 全球兰姆冲击波与风带推演`;
      simBannerSub.textContent = `${simulator.wind.name} · 影响圈 ${simulator.spec.radiiKm.join(' / ')} km（教学推演 · 非实时预测）`;
    }
    globe.flyTo(volcano.la, volcano.lo, { distance: Math.max(globe.distance, 2.38), duration: 1350 });
    // 通过热点/命令面板启动推演时，同步刷新地物理面板的按钮状态
    if (ui?.currentV && ui.detailView === 'geophysics') ui.setDetailView('geophysics');
  }

  document.getElementById('sim-banner-stop')?.addEventListener('click', () => {
    stopSimulation();
    if (ui?.currentV && ui.detailView === 'geophysics') ui.setDetailView('geophysics');
  });

  function clearCompareArc() {
    compareArcActive = false;
    if (arcBanner) arcBanner.hidden = true;
    globe.clearConnectionArcs();
  }

  document.getElementById('arc-banner-clear')?.addEventListener('click', () => {
    clearCompareArc();
    if (ui?.currentV) ui._syncRadarArcs(ui.currentV);
  });

  function showCompareArc(a, b) {
    // 先清除选中（select 内部会清飞线），再置标志，避免标志被 select(null) 重置
    select(null);
    compareArcActive = true;
    const km = Math.round(haversineKm(a.la, a.lo, b.la, b.lo));
    globe.setConnectionArcs([
      {
        from: [a.la, a.lo],
        to: [b.la, b.lo],
        color: '#f5b971',
        lift: Math.min(0.28, 0.05 + (km / 6371) * 0.14)
      }
    ]);
    if (arcBanner && arcBannerText) {
      arcBannerText.textContent = `${a.zh || a.n} ⟷ ${b.zh || b.n} · 大圆测距 ${km.toLocaleString('zh-CN')} km`;
      arcBanner.hidden = false;
    }
    const va = latLonToVector3(a.la, a.lo, 1);
    const vb = latLonToVector3(b.la, b.lo, 1);
    const mid = va.add(vb);
    if (mid.lengthSq() < 1e-4) mid.set(0, 1, 0);
    const { lat, lon } = vector3ToLatLon(mid);
    const dist = THREE.MathUtils.clamp(1.95 + (km / 12000) * 1.4, 2.0, 3.6);
    globe.flyTo(lat, lon, { distance: dist, duration: 1600 });
  }

  function setPresenting(on) {
    presenting = Boolean(on);
    document.body.classList.toggle('is-presenting', presenting);
    const btn = document.getElementById('btn-present');
    if (btn) {
      btn.classList.toggle('is-on', presenting);
      btn.setAttribute('aria-pressed', String(presenting));
    }
    // 演示模式下隐藏的控件不应进入 Tab 序列或被屏幕阅读器朗读
    document.querySelectorAll('.topbar, .sidebar, .controls, .detail').forEach((el) => {
      el.inert = presenting;
      if (presenting) el.setAttribute('aria-hidden', 'true');
      else el.removeAttribute('aria-hidden');
    });
    // 退出演示时恢复面板的真实离屏状态（由 UI 的打开状态决定，而非一律可聚焦）
    if (!presenting) {
      const detail = document.getElementById('detail');
      if (detail) detail.inert = !ui?.detailOpen;
      ui?._syncSidebarInert?.();
    }
    const exit = document.getElementById('present-exit');
    if (exit) {
      exit.hidden = !presenting;
      if (presenting) exit.focus();
    }
    writeHash({ mode: presenting ? 'present' : null });
    if (presenting && !tour?.active) tour?.start();
  }

  function toggleDesktopDrawer(force) {
    const collapsed = force !== undefined
      ? Boolean(force)
      : !document.body.classList.contains('drawer-collapsed');
    document.body.classList.toggle('drawer-collapsed', collapsed);
    const btn = document.getElementById('btn-drawer-toggle');
    if (btn) {
      btn.classList.toggle('is-collapsed', collapsed);
      btn.setAttribute('aria-expanded', String(!collapsed));
    }
    updateLayout();
  }

  document.getElementById('btn-drawer-toggle')?.addEventListener('click', () => toggleDesktopDrawer());

  // ---------- 影院 / 观测台 双模式 ----------
  let appMode = 'cinema';
  const portraitEl = document.getElementById('portrait-card');
  let portraitVolcano = null;

  function setMode(next) {
    appMode = next === 'observatory' ? 'observatory' : 'cinema';
    document.body.classList.toggle('mode-cinema', appMode === 'cinema');
    document.body.classList.toggle('mode-observatory', appMode === 'observatory');
    const btn = document.getElementById('btn-mode');
    const label = document.getElementById('btn-mode-label');
    if (btn) btn.setAttribute('aria-pressed', String(appMode === 'observatory'));
    if (label) label.textContent = appMode === 'cinema' ? '观测台' : '影院';
    if (appMode === 'cinema' && portraitVolcano) renderPortrait(portraitVolcano);
    updateLayout();
  }

  function renderPortrait(v) {
    portraitVolcano = v || null;
    if (!portraitEl) return;
    if (!v || appMode !== 'cinema') { portraitEl.hidden = true; return; }
    const photo = ui?.details?.[v.id]?.p;
    const media = document.getElementById('portrait-media');
    if (media) media.style.backgroundImage = photo ? `linear-gradient(180deg,transparent 40%,rgba(8,12,22,.9)),url("${photo}")` : '';
    const set = (id, text) => { const el = document.getElementById(id); if (el) el.textContent = text; };
    set('portrait-kicker', (v.r ? (tRegion(v.r) + ' · ') : '') + 'HOLOCENE VOLCANO');
    const featured = String(v.id) === '221080';
    set('portrait-kicker', featured ? 'FEATURED SPECIMEN · 真实 DEM 写实标本' : (v.r ? (tRegion(v.r) + ' · ') : '') + 'HOLOCENE VOLCANO');
    const modelBtn = document.getElementById('portrait-model');
    if (modelBtn) { modelBtn.textContent = featured ? '◈ 打开写实标本' : '◈ 3D 火山体'; modelBtn.classList.toggle('is-featured', featured); }
    portraitEl.classList.toggle('is-featured', featured);
    set('portrait-title', v.zh || v.n || '—');
    set('portrait-en', v.zh ? v.n : '');
    const facts = document.getElementById('portrait-facts');
    if (facts) {
      const elev = typeof v.el === 'number' ? (v.el > 0 ? '+' + v.el : String(v.el)) + ' m' : '—';
      const year = typeof v.y === 'number' && v.y !== 0 ? String(v.y) : '年代不明';
      facts.innerHTML = `<div><span>海拔</span><b>${elev}</b></div><div><span>类型</span><b>${tType(v.t)}</b></div><div><span>最近活动</span><b>${year}</b></div>`;
    }
    portraitEl.hidden = false;
  }

  function openSpecimenDirectly() {
    const v = list.find((x) => String(x.id) === '221080');
    if (!v) return;
    select(v, { distance: 1.7 });
    openVolcanoModel(v);
  }
  document.getElementById('btn-specimen')?.addEventListener('click', openSpecimenDirectly);
  document.getElementById('btn-specimen-chip')?.addEventListener('click', openSpecimenDirectly);

  document.getElementById('btn-mode')?.addEventListener('click', () => {
    setMode(appMode === 'cinema' ? 'observatory' : 'cinema');
  });
  document.getElementById('portrait-open')?.addEventListener('click', () => {
    setMode('observatory');
    if (portraitVolcano) ui.setDetailView('overview');
  });
  document.getElementById('portrait-model')?.addEventListener('click', () => {
    if (portraitVolcano) openVolcanoModel(portraitVolcano);
  });
  document.getElementById('portrait-locate')?.addEventListener('click', () => {
    if (portraitVolcano) select(portraitVolcano, { distance: 1.7 });
  });

  // 叙事轨：把章节入口收敛为一条电影字幕条
  const railActions = {
    tour: () => document.getElementById('btn-tour')?.click(),
    chronicle: () => document.getElementById('btn-chronicle')?.click() || ui.openChronicle(CHRONICLE_EVENTS),
    insights: () => document.getElementById('btn-insights')?.click(),
    video: () => document.getElementById('btn-video')?.click(),
    scroll: () => document.getElementById('btn-story-scroll')?.click(),
    quiz: () => document.getElementById('btn-quiz')?.click(),
    game: () => document.getElementById('btn-game')?.click(),
    specimen: () => openSpecimenDirectly()
  };
  document.querySelectorAll('[data-rail]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const key = btn.dataset.rail;
      if (key === 'tour' || key === 'scroll') {
        document.querySelectorAll('[data-rail]').forEach((b) => b.classList.toggle('is-active', b === btn));
      } else {
        setMode('observatory');
        document.querySelectorAll('[data-rail]').forEach((b) => b.classList.remove('is-active'));
      }
      railActions[key]?.();
    });
  });
  const syncRailActive = () => {
    const active = tour?.active ? 'tour' : scrollStory?.active ? 'scroll' : null;
    document.querySelectorAll('[data-rail]').forEach((b) => b.classList.toggle('is-active', b.dataset.rail === active));
  };

  // 开场幕：深空点火，与行星推近镜头同步
  const curtain = document.getElementById('opening-curtain');
  if (curtain) {
    const finishCurtain = () => curtain.classList.add('is-done');
    curtain.addEventListener('click', finishCurtain);
    if (!location.hash) {
      setTimeout(() => curtain.classList.add('is-lit'), 260);
      setTimeout(finishCurtain, 2600);
    } else {
      finishCurtain();
    }
  }

  initVolcanoModelControls();
  setMode('cinema');

  function select(v, { detailView, distance } = {}) {
    if (compareArcActive) clearCompareArc();
    if (!v) {
      layer.setSelected(-1);
      effects?.setAsh(false);
      ui.select(null);
      renderPortrait(null);
      writeHash({ v: null, story: null });
      updateLayout();
      return;
    }
    if (simulator.active && simulator.volcano?.id !== v.id) {
      stopSimulation();
    }
    ambient.playSelect(v.y != null && v.y >= 2000);
    layer.setSelected(indexById.get(v.id));
    globe.userData.ashOrigin = { lat: v.la, lon: v.lo };
    ui.select(v);
    if (detailView) ui.setDetailView(detailView);
    if (appMode === 'cinema') {
      renderPortrait(v);
      // 详情异步加载后补齐肖像照片
      setTimeout(() => { if (portraitVolcano?.id === v.id) renderPortrait(v); }, 800);
    }
    globe.flyTo(v.la, v.lo, distance ? { distance } : {});
    writeHash({ v: v.id, story: null });
  }

  function wanderVolcano() {
    tour?.exit();
    const pool = list.filter((_, i) => layer.visible[i] && i !== layer.selectedIndex);
    const candidates = pool.filter((v) => v.ft || (v.y != null && v.y >= 1950));
    const source = candidates.length >= 6 ? candidates : pool.length ? pool : list;
    const v = source[Math.floor(Math.random() * source.length)];
    if (!v) return;
    select(v, { distance: 1.76 });
    effects?.burstAt(v.la, v.lo);
    ui?.showToast(`奇遇坐标锁定 · <b>${v.zh || v.n}</b>（${Number.isFinite(v.y) ? v.y + ' 年活动' : '全新世'}）已镌刻至探索护照`);
  }

  function setVisualStyle(style) {
    layer.setVisualStyle(style);
    document.querySelectorAll('[data-visual-style]').forEach((btn) => {
      btn.classList.toggle('is-on', btn.dataset.visualStyle === style);
    });
  }

  const terrain = setupTerrain({
    list,
    container: document.getElementById('terrain-container'),
    status: document.getElementById('terrain-status'),
    closeBtn: document.getElementById('terrain-close'),
    titleEl: document.getElementById('terrain-title'),
    subEl: document.getElementById('terrain-sub'),
    info: document.getElementById('terrain-info'),
    onOpenVolcano(dir) {
      const cur = layer.selectedIndex;
      if (cur < 0) return;
      const next = (cur + (dir === 'next' ? 1 : -1) + list.length) % list.length;
      select(list[next]);
      terrain.open(list[next]);
    }
  });

  const rotateBtn = document.getElementById('toggle-rotate');
  const platesBtn = document.getElementById('toggle-plates');
  const gridBtn = document.getElementById('toggle-grid');
  const resetBtn = document.getElementById('btn-reset');
  const hdBtn = document.getElementById('toggle-hd');
  const audioBtn = document.getElementById('toggle-audio');

  const ensurePlates = async () => {
    try {
      await globe.loadPlates();
      globe.setPlatesVisible(platesBtn.classList.contains('is-on'));
    } catch (err) {
      console.warn(err);
    }
  };

  const setPlatesOn = (on) => {
    platesBtn.classList.toggle('is-on', on);
    platesBtn.setAttribute('aria-pressed', String(on));
    if (on) ensurePlates();
    else globe.setPlatesVisible(false);
  };

  const togglePlates = () => setPlatesOn(!platesBtn.classList.contains('is-on'));

  const toggleGrid = () => {
    if (!gridBtn) return;
    const on = !gridBtn.classList.contains('is-on');
    gridBtn.classList.toggle('is-on', on);
    gridBtn.setAttribute('aria-pressed', String(on));
    globe.setGraticuleVisible(on);
  };

  const toggleAudio = () => {
    const on = ambient.toggle();
    if (audioBtn) {
      audioBtn.classList.toggle('is-on', on);
      audioBtn.setAttribute('aria-pressed', String(on));
    }
    return on;
  };

  /** 五大行星火山奇观一键联合编排（镜头+透镜+三维形态+推演） */
  function triggerHotspot(key) {
    tour?.exit();
    document.querySelectorAll('[data-hotspot]').forEach((b) => {
      b.classList.toggle('is-active', b.dataset.hotspot === key);
    });

    if (key === 'ring-of-fire') {
      stopSimulation();
      select(null);
      globe.setPlanetLens('magma');
      setVisualStyle('spikes');
      setPlatesOn(true);
      globe.flyTo(12, 146, { distance: 3.28, duration: 1700 });
      ui?.showToast('已切换至 <b>黑曜地幔透视 + 3D 海拔岩浆光柱</b> · 俯瞰环太平洋俯冲火环');
    } else if (key === 'tonga-shock') {
      globe.setPlanetLens('orbit');
      setVisualStyle('markers');
      const tonga = list.find((v) => v.id === '243040');
      if (tonga) {
        select(tonga, { detailView: 'geophysics', distance: 2.38 });
        startSimulation(tonga, 5);
      }
    } else if (key === 'vesuvius') {
      stopSimulation();
      globe.setPlanetLens('orbit');
      setVisualStyle('markers');
      const vesuvius = list.find((v) => v.id === '211020');
      if (vesuvius) {
        select(vesuvius, { distance: 1.66 });
        effects?.burstAt(vesuvius.la, vesuvius.lo);
      }
    } else if (key === 'afar-rift') {
      stopSimulation();
      globe.setPlanetLens('magma');
      setVisualStyle('spikes');
      setPlatesOn(true);
      const erta = list.find((v) => v.id === '221080');
      if (erta) select(erta, { detailView: 'geophysics', distance: 1.82 });
    } else if (key === 'changbaishan') {
      stopSimulation();
      globe.setPlanetLens('relief');
      setVisualStyle('markers');
      const cbs = list.find((v) => v.id === '305060');
      if (cbs) {
        select(cbs, { distance: 1.68 });
        effects?.burstAt(cbs.la, cbs.lo);
      }
    }
  }

  document.getElementById('hotspot-bar')?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-hotspot]');
    if (btn) triggerHotspot(btn.dataset.hotspot);
  });

  let highlightKey = null;
  ui = new UI({
    list,
    meta,
    loadDetails,
    loadSummaries,
    onWander: wanderVolcano,
    onAudioToggle: toggleAudio,
    onSelect: (v, opts) => {
      document.querySelectorAll('[data-hotspot]').forEach((b) => b.classList.remove('is-active'));
      select(v, opts);
    },
    onClose: () => select(null),
    onLocate: (v) => globe.flyTo(v.la, v.lo),
    onTerrain: (v) => terrain.open(v),
    onTerrainClose: () => terrain.close(),
    onLayoutChange: () => updateLayout(),
    onTourToggle: () => {
      if (scrollStory?.active) scrollStory.exit();
      return tour?.active ? tour.exit() : tour?.start();
    },
    onStoryScrollToggle: () => {
      if (scrollStory?.active) scrollStory.exit();
      else scrollStory?.start();
    },
    onPresentToggle: () => setPresenting(!presenting),
    onStoryChapter: (index) => {
      if (scrollStory?.active) scrollStory.go(index);
      else tour?.go(index);
    },
    onTourPrev: () => tour?.prev(),
    onTourNext: () => tour?.next(),
    onTourStep: (index) => tour?.go(index),
    onTourClose: () => tour?.exit(),
    onTimelineEvent: (event) => {
      tour?.exit();
      stopTimeline();
      setTimelineYear(event.year);
      const v = list.find((item) => item.id === event.volcanoId);
      if (v) select(v, { detailView: 'story', distance: 1.7 });
    },
    onTimelineWindow: (mode) => {
      tour?.exit();
      stopTimeline();
      layer.setTimeWindow(mode, Number(timelineRange.value));
    },
    onEncodingChange: (mode) => layer.setEncoding(mode),
    onLayerModeChange: (mode) => layer.setLayerMode(mode),
    onFilterChange: (predicate) => layer.setFilter(predicate),
    getNearestPlate: (lat, lon) => globe.findNearestPlate(lat, lon),
    ensurePlates,
    onSimulateEruption: (v, vei) => startSimulation(v, vei),
    onStopSimulation: () => stopSimulation(),
    getSimulationState: () => ({
      active: simulator.active,
      vei: simulator.vei,
      volcanoId: simulator.volcano?.id || null
    }),
    onRadarArcs: (arcs) => {
      if (!compareArcActive) globe.setConnectionArcs(arcs);
    },
    onCompareArc: (a, b) => showCompareArc(a, b),
    getAudio: () => ambient,
    onGameEvent: (ev) => {
      if (ev.type === 'over' && ev.score > 0) {
        const label = ev.grade ? '火脉急报评级 ' + ev.grade : '熔岩逃生结束';
        ui.showToast(label + ' · 得分 <b>' + Math.floor(ev.score) + '</b> · 最高 <b>' + Math.floor(ev.best) + '</b>');
      }
    },
    onModel: (v) => openVolcanoModel(v),
    onThemeSelect: (ids, themeId) => {
      if (!ids || !ids.length) return;
      ui._closeModal(document.getElementById('data-modal'));
      layer.setHighlightIds(ids);
      highlightKey = 'theme:' + themeId;
      const first = list.find((v) => ids.includes(v.id));
      if (first) select(first, { distance: 2.2 });
      ui.showToast('主题星群已点亮 · <b>' + ids.length + '</b> 座火山 · 可在详情「岩浆工厂」或点击其它主题切换');
    },
    onHighlightGroup: (key) => {
      if (highlightKey === key) {
        highlightKey = null;
        layer.setHighlightIds(null);
        ui.showToast('已清除成因高亮');
        return;
      }
      const group = petrogenesisGroups(list).find((g) => g.key === key);
      if (!group) return;
      highlightKey = key;
      layer.setHighlightIds(group.ids);
      ui.showToast('已高亮同成因组合 · <b>' + group.count + '</b> 座火山 · 再次点击清除');
    },
    onChronicleAction: (cmd) => {
      if (!chronicle) return;
      if (cmd.type === 'open') { ui.openChronicle(CHRONICLE_EVENTS); return; }
      if (cmd.type === 'close') {
        chronicle.stop();
        effects?.setAsh(false);
        layer.setHighlightYear(null);
        ui.closeChronicle();
        writeHash({ chronicle: null });
        return;
      }
      if (cmd.type === 'toggle') chronicle.toggle();
      else if (cmd.type === 'prev') chronicle.prev();
      else if (cmd.type === 'next') chronicle.next();
      else if (cmd.type === 'seek') chronicle.go(cmd.index);
      else if (cmd.type === 'speed') chronicle.setSpeed(cmd.speed);
    },
    getCommands: () => [
      {
        label: '切换至「黑曜地幔透视」星球透镜 (Magma X-Ray)',
        desc: '暗黑玄武岩地壳叠加地幔热脉纹理，极致凸显全球火山火环',
        keywords: 'magma lens xray 黑曜 地幔 透视 透镜',
        run: () => globe.setPlanetLens(globe.lens === 'magma' ? 'orbit' : 'magma')
      },
      {
        label: '切换至「全域科考地形」星球透镜 (Topo Relief)',
        desc: '消除背光黑夜与云层遮挡，清晰洞察全球洋中脊与海沟地貌',
        keywords: 'relief topo daylight 地形 科考 极昼',
        run: () => globe.setPlanetLens(globe.lens === 'relief' ? 'orbit' : 'relief')
      },
      {
        label: '一键奇观：环太平洋火环全息透视',
        desc: '自动开启黑曜地幔透镜 + 3D 海拔岩浆光柱 + 流光俯冲带',
        keywords: 'ring of fire hotspot 环太平洋 火环 奇观',
        run: () => triggerHotspot('ring-of-fire')
      },
      {
        label: '切换为 3D 海拔岩浆光柱形态',
        desc: '1209 座火山按真实海拔立体生长，深海火山以电光青标识',
        keywords: '3d spikes elevation 海拔 光柱 立体',
        shortcut: '1/2/3',
        run: () => setVisualStyle(layer.visualStyle === 'spikes' ? 'markers' : 'spikes')
      },
      {
        label: '收起 / 展开左侧目录抽屉（全屏沉浸视野）',
        desc: '隐藏左侧火山目录，让地球居于画布正中',
        keywords: 'drawer sidebar fullscreen 收起 隐藏 全屏 目录',
        shortcut: '[',
        run: () => toggleDesktopDrawer()
      },
      {
        label: '随机奇遇一座特色火山（镌刻至护照）',
        desc: '从可见池中随机飞越并激发火花爆发特效',
        keywords: 'random wander explore 随机 奇遇 发现 护照',
        shortcut: 'R',
        run: () => wanderVolcano()
      },
      {
        label: '启动当前火山 VEI 6 级全球兰姆冲击波推演',
        desc: '在三维地球模拟大气冲击波环与平流层风带火山灰扩散',
        keywords: 'simulate vei eruption shockwave 模拟 推演 冲击波 火山灰',
        run: () => {
          const target = ui.currentV || list.find((v) => v.id === '243040') || list[0];
          select(target, { detailView: 'geophysics', distance: 2.38 });
          startSimulation(target, 6);
        }
      },
      {
        label: '打开科学实验室（火山尺度天际线 & 构造岩石矩阵）',
        desc: '对比人类地标与火山高程比例尺、纬度×海拔图谱与跨洋双山飞线',
        keywords: 'lab skyline data insights 实验室 天际线 数据 洞察 对比',
        run: () => ui.openDataModal()
      },
      {
        label: '开始火山侦探推理挑战',
        desc: '根据构造带、类型、高程与纪元线索完成 5 题挑战',
        keywords: 'quiz detective 侦探 挑战 答题',
        run: () => ui.openQuiz()
      },
      {
        label: '打开火脉观测站互动实验室',
        desc: '应急指挥推演（等高线地形、熔岩流与疏散决策）与熔岩逃生街机双模式',
        keywords: 'game lava run 小游戏 逃生 街机 躲避 指挥 推演 疏散',
        run: () => ui.openGame('command')
      },
      {
        label: '开启行星编年史时间机器',
        desc: '穿越万年喷发现场，自动巡航镜头、透镜、声景与旁白',
        keywords: 'chronicle time machine history 编年史 时间机器 历史 纪录片',
        run: () => ui.openChronicle(CHRONICLE_EVENTS)
      },
      {
        label: '打开我的火山探索护照',
        desc: '查看勘测等级、最高登顶海拔与七枚成就徽章',
        keywords: 'passport badge 护照 徽章 足迹',
        run: () => ui.openPassport()
      },
      {
        label: '开关深空地幔合成声景',
        desc: '纯 Web Audio 合成地热轰鸣、风噪与交互声纳',
        keywords: 'sound audio 声音 音效 声景',
        shortcut: 'M',
        run: () => toggleAudio()
      }
    ]
  });

  layer.onVisibilityChange = (count) => ui.setVisibleTelemetry(count);
  // 筛选导致选中火山被隐藏时，统一关闭详情面板与标签，避免状态不一致
  layer.onSelectionCleared = () => select(null);
  ui.setVisibleTelemetry(layer.visibleCount);

  const recent = list.filter((v) => v.y !== null && v.y >= 2000).length;
  ui.setStats(`共 ${list.length} 座全新世火山 · ${recent} 座自 2000 年以来喷发`);

  // ---------- 指针交互与实时球面经纬遥测 ----------
  let down = null;
  let pointerX = 0;
  let pointerY = 0;
  let pointerPending = false;
  let lastPick = 0;
  canvas.addEventListener('pointerdown', (e) => {
    down = { x: e.clientX, y: e.clientY, t: performance.now() };
    canvas.classList.add('is-dragging');
    ui.hideTooltip();
  });

  canvas.addEventListener('pointermove', (e) => {
    if (e.pointerType === 'touch') return;
    if (e.buttons) {
      layer.setHover(-1);
      ui.hideTooltip();
      pointerPending = false;
      return;
    }
    pointerX = e.clientX;
    pointerY = e.clientY;
    pointerPending = true;
  });

  canvas.addEventListener('pointerleave', () => {
    layer.setHover(-1);
    ui.hideTooltip();
    pointerPending = false;
  });

  canvas.addEventListener('pointerup', (e) => {
    canvas.classList.remove('is-dragging');
    if (!down) return;
    const moved = Math.hypot(e.clientX - down.x, e.clientY - down.y);
    const elapsedClick = performance.now() - down.t;
    down = null;
    if (moved > 6 || elapsedClick > 600) return;
    const idx = layer.pick(e.clientX, e.clientY, e.pointerType === 'touch' ? 24 : 13);
    if (idx >= 0) {
      document.querySelectorAll('[data-hotspot]').forEach((b) => b.classList.remove('is-active'));
      select(list[idx]);
    }
  });

  // ---------- 底部双透镜与光学控制台 ----------
  document.getElementById('lens-switcher')?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-planet-lens]');
    if (btn) globe.setPlanetLens(btn.dataset.planetLens);
  });

  document.getElementById('style-switcher')?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-visual-style]');
    if (btn) setVisualStyle(btn.dataset.visualStyle);
  });

  rotateBtn?.addEventListener('click', () => globe.setAutoRotate(!globe.controls.autoRotate));
  platesBtn?.addEventListener('click', togglePlates);
  gridBtn?.addEventListener('click', toggleGrid);

  const sunRange = document.getElementById('sun-range');
  let sunCruising = false;
  let sunCruiseDeg = Number(sunRange?.value) || 45;
  sunRange?.addEventListener('input', () => {
    if (sunCruising) stopSunCruise();
    sunCruiseDeg = Number(sunRange.value);
    globe.setSunLongitude(sunCruiseDeg);
  });
  sunRange?.addEventListener('dblclick', () => {
    stopSunCruise();
    globe.setSunLongitude(null);
  });
  function stopSunCruise() {
    sunCruising = false;
    const btn = document.getElementById('sun-cruise');
    if (btn) { btn.classList.remove('is-on'); btn.setAttribute('aria-pressed', 'false'); }
  }
  document.getElementById('sun-cruise')?.addEventListener('click', () => {
    sunCruising = !sunCruising;
    if (sunCruising) sunCruiseDeg = Number(sunRange?.value) || 45;
    const btn = document.getElementById('sun-cruise');
    btn.classList.toggle('is-on', sunCruising);
    btn.setAttribute('aria-pressed', String(sunCruising));
  });

  resetBtn?.addEventListener('click', () => {
    tour?.exit();
    stopSimulation();
    stopSunCruise();
    clearCompareArc();
    document.querySelectorAll('[data-hotspot]').forEach((b) => b.classList.remove('is-active'));
    select(null);
    globe.setPlanetLens('orbit');
    setVisualStyle('markers');
    globe.setSunLongitude(null);
    globe.resetView();
    globe.setAutoRotate(true);
  });

  if (hdBtn) {
    if (!globe.canUseHighDetail) {
      hdBtn.disabled = true;
      hdBtn.title = '当前设备不支持 8K 地表贴图';
    }
    hdBtn.addEventListener('click', () => {
      if (hdBtn.disabled) return;
      globe.setHighDetail(!globe.hdEnabled);
    });
  }
  let savedHd = null;
  try { savedHd = localStorage.getItem('volcano-globe-hd'); } catch { /* 存储被禁用时忽略 */ }
  globe.setHighDetail(savedHd === '1');

  const cinemaBtn = document.getElementById('toggle-cinema');
  const syncCinema = () => {
    if (!cinemaBtn) return;
    cinemaBtn.classList.toggle('is-on', globe.postProcessingEnabled);
    cinemaBtn.setAttribute('aria-pressed', String(globe.postProcessingEnabled));
  };
  if (cinemaBtn) {
    let savedCinema = null;
    try { savedCinema = localStorage.getItem('volcano-globe-cinema'); } catch { /* 存储被禁用时忽略 */ }
    globe.enablePostProcessing(
      savedCinema === null ? globe.postProcessingEnabled : savedCinema === '1'
    );
    syncCinema();
    cinemaBtn.addEventListener('click', () => {
      const next = !globe.postProcessingEnabled;
      globe.enablePostProcessing(next);
      try { localStorage.setItem('volcano-globe-cinema', next ? '1' : '0'); } catch { /* 存储被禁用时忽略 */ }
      syncCinema();
    });
  }

  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    globe.setAutoRotate(false);
  }

  document.getElementById('present-exit')?.addEventListener('click', () => setPresenting(false));
  document.addEventListener('keydown', (e) => {
    if (e.target?.closest('input, select, textarea')) return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const anyModalOpen =
      !document.getElementById('cmd-modal')?.hidden ||
      !document.getElementById('data-modal')?.hidden ||
      !document.getElementById('glossary-modal')?.hidden ||
      !document.getElementById('archive-modal')?.hidden ||
      !document.getElementById('passport-modal')?.hidden ||
      !document.getElementById('quiz-modal')?.hidden ||
      !document.getElementById('video-modal')?.hidden ||
      !document.getElementById('terrain-modal')?.hidden ||
      !document.getElementById('chronicle-modal')?.hidden ||
      !document.getElementById('game-modal')?.hidden ||
      !document.getElementById('model-modal')?.hidden ||
      scrollStory?.active;
    if (e.key === 'Escape' && !document.getElementById('model-modal')?.hidden) {
      closeVolcanoModel();
      return;
    }
    if (presenting && !scrollStory?.active) {
      if (e.key === 'Escape') {
        setPresenting(false);
        return;
      }
      if (e.key === 'ArrowRight') { e.preventDefault(); tour?.next(); return; }
      if (e.key === 'ArrowLeft') { e.preventDefault(); tour?.prev(); return; }
    }
    if (anyModalOpen) return;
    const k = e.key.toLowerCase();
    if (k === 'r') { e.preventDefault(); wanderVolcano(); }
    else if (k === 'p') { e.preventDefault(); togglePlates(); }
    else if (k === 'g') { e.preventDefault(); toggleGrid(); }
    else if (k === 'm') { e.preventDefault(); toggleAudio(); }
    else if (k === '[') { e.preventDefault(); toggleDesktopDrawer(); }
    else if (k === '1') { setVisualStyle('markers'); }
    else if (k === '2') { setVisualStyle('spikes'); }
    else if (k === '3') { setVisualStyle('heatmap'); }
    else if (k === 'v') { setMode(appMode === 'cinema' ? 'observatory' : 'cinema'); }
  }, true);

  // ---------- 历史喷发时间轴 ----------
  const timelineRange = document.getElementById('timeline-range');
  const timelineYear = document.getElementById('timeline-year');
  const timelinePlay = document.getElementById('timeline-play');
  const timelineReset = document.getElementById('timeline-reset');
  let timelinePlaying = false;
  let timelineAcc = 0;
  const MIN_YEAR = Number(timelineRange.min);
  const MAX_YEAR = Number(timelineRange.max);

  function setTimelineYear(year, fromPlay = false, syncLayer = true) {
    const y = Math.round(year);
    if (Number(timelineRange.value) === y && !fromPlay) {
      // 值未变化；但同步播放手动拖动时仍需停止
      if (!fromPlay && timelinePlaying) stopTimeline();
      return;
    }
    timelineRange.value = String(y);
    timelineYear.textContent = String(y);
    if (syncLayer) layer.setTimeYear(y >= MAX_YEAR ? null : y);
    if (!fromPlay && timelinePlaying) stopTimeline();
  }
  function stopTimeline() {
    timelinePlaying = false;
    timelinePlay.textContent = '▶';
    timelinePlay.setAttribute('aria-label', '播放时间轴');
    timelinePlay.classList.remove('is-playing');
  }
  let timelinePending = false;
  timelineRange.addEventListener('input', () => {
    tour?.exit();
    // 拖动时按帧合并，避免高频 input 触发全量可见性重算
    timelinePending = true;
  });
  timelinePlay.addEventListener('click', () => {
    if (timelinePlaying) { stopTimeline(); return; }
    tour?.exit();
    if (Number(timelineRange.value) >= MAX_YEAR) setTimelineYear(MIN_YEAR, true);
    timelinePlaying = true;
    timelineAcc = 0;
    timelinePlay.textContent = '❚❚';
    timelinePlay.setAttribute('aria-label', '暂停时间轴');
    timelinePlay.classList.add('is-playing');
  });
  timelineReset.addEventListener('click', () => {
    tour?.exit();
    stopTimeline();
    setTimelineYear(MAX_YEAR);
  });

  // ---------- 故事导览 ----------
  tour = {
    active: false,
    index: -1,
    start() {
      if (!TOUR_CHAPTERS.length) return;
      this.active = true;
      this.index = 0;
      this.show();
    },
    go(index) {
      if (!TOUR_CHAPTERS.length) return;
      this.active = true;
      this.index = Math.max(0, Math.min(TOUR_CHAPTERS.length - 1, index));
      this.show();
    },
    prev() {
      if (this.index > 0) this.go(this.index - 1);
    },
    next() {
      if (this.index >= TOUR_CHAPTERS.length - 1) this.exit();
      else this.go(this.index + 1);
    },
    show() {
      const chapter = TOUR_CHAPTERS[this.index];
      if (!chapter) return;
      this.active = true;
      stopTimeline();
      setTimelineYear(chapter.year, true, false);
      layer.setTimeYear(null);
      layer.setHighlightYear(chapter.year, indexById.get(chapter.volcanoId));
      const volcano = list.find((item) => item.id === chapter.volcanoId);
      if (volcano) select(volcano, { detailView: 'story', distance: chapter.camera?.distance });
      ui.renderTour(chapter, this.index, TOUR_CHAPTERS.length);
      syncRailActive();
      ui.setTourButtonActive(true);
      writeHash({ v: chapter.volcanoId, story: chapter.id, mode: presenting ? 'present' : null });
    },
    exit() {
      if (!this.active) return;
      this.active = false;
      this.index = -1;
      if (scrollStory?.active) scrollStory.exit();
      layer.setHighlightYear(null);
      ui.hideTour();
      syncRailActive();
      setTimelineYear(MAX_YEAR);
      // 退出导览后清空 story/mode，避免刷新或分享时重新进入导览
      writeHash({ story: null, mode: presenting ? 'present' : null });
    }
  };

  // ---------- 行星编年史 · 时间机器 ----------
  chronicle = new Chronicle({
    events: CHRONICLE_EVENTS,
    onEvent: (cmd) => {
      if (cmd.type === "event") {
        const ev = cmd.event;
        // 与其它叙事互斥
        if (tour?.active) tour.exit();
        if (scrollStory?.active) scrollStory.exit();
        stopTimeline();
        const volcano = list.find((v) => v.id === ev.volcanoId);
        if (volcano) {
          select(volcano, { detailView: "overview", distance: ev.camera || 1.66 });
          layer.setHighlightYear(ev.year, indexById.get(volcano.id));
          if (ev.eruption) {
            effects?.setAsh(true);
            effects?.burstAt(volcano.la, volcano.lo, ev.vei >= 6 ? 0xff5a2a : 0xffb46b);
            ambient.playEruption(Math.max(3, Math.min(8, ev.vei || 5)));
          }
        }
        globe.setPlanetLens(ev.lens || "orbit");
        if (ev.kind === "live") setVisualStyle("spikes");
        ui.renderChronicleEvent(ev, cmd.index);
        writeHash({ v: ev.volcanoId, story: null, chronicle: ev.id });
      } else if (cmd.type === "play" || cmd.type === "pause" || cmd.type === "stop") {
        ui.updateChronicleProgress(chronicle?.progress || 0, Boolean(cmd.type === "play"));
      } else if (cmd.type === "speed") {
        ui.updateChronicleSpeed(cmd.speed);
      }
    }
  });
  ui.renderScrollStory(TOUR_CHAPTERS, {});
  ui.renderFeaturedStories(TOUR_CHAPTERS);
  scrollStory = new ScrollStory({
    root: document.getElementById('story-scroll'),
    chapters: TOUR_CHAPTERS,
    onChapter: (index) => tour?.go(index),
    onClose: () => {
      if (tour?.active) tour.exit();
    }
  });

  // ---------- 渲染循环 ----------
  const clock = new THREE.Clock();
  const pos = { x: 0, y: 0 };
  let rafId = 0;
  let elapsed = 0;
  let lastAltKm = -1;
  let lastTelemetryCoords = '';
  function animate() {
    rafId = requestAnimationFrame(animate);
    const dt = Math.min(clock.getDelta(), 0.1);
    elapsed += dt;
    if (globe.autoDegrade(dt)) syncCinema();
    if (chronicle?.playing) {
      chronicle.tick(dt);
      ui.updateChronicleProgress(chronicle.progress, chronicle.playing);
    }
    if (sunCruising && sunRange) {
      sunCruiseDeg = (sunCruiseDeg + dt * 9) % 360;
      sunRange.value = String(Math.round(sunCruiseDeg));
      globe.setSunLongitude(sunCruiseDeg);
    }
    if (timelinePending) {
      timelinePending = false;
      setTimelineYear(Number(timelineRange.value));
    }
    if (timelinePlaying) {
      timelineAcc += dt;
      while (timelineAcc >= 0.12) {
        timelineAcc -= 0.12;
        const current = Number(timelineRange.value);
        const next = current + (current < 1500 ? 12 : 1);
        if (next > MAX_YEAR) { stopTimeline(); break; }
        setTimelineYear(next, true);
      }
    }
    globe.update(dt);
    effects?.update(dt, elapsed);
    layer.update(elapsed, dt);
    simulator.update(dt);

    // 实时刷新轨道高度遥测
    if (telemetryAltEl) {
      const altKm = globe.orbitalAltitudeKm;
      if (Math.abs(altKm - lastAltKm) >= 15) {
        lastAltKm = altKm;
        telemetryAltEl.textContent = `ALT ${altKm.toLocaleString('en-US')} KM`;
      }
    }

    if (pointerPending && elapsed - lastPick > 0.032) {
      pointerPending = false;
      lastPick = elapsed;
      const idx = layer.pick(pointerX, pointerY);
      layer.setHover(idx);
      canvas.classList.toggle('is-pointer', idx >= 0);
      if (idx >= 0) {
        const hv = list[idx];
        ui.showTooltip(hv, pointerX, pointerY);
        if (telemetryCoordsEl) {
          const txt = formatTelemetryCoords(hv.la, hv.lo);
          if (txt !== lastTelemetryCoords) { telemetryCoordsEl.textContent = txt; lastTelemetryCoords = txt; }
        }
      } else {
        ui.hideTooltip();
        if (telemetryCoordsEl) {
          const hit = globe.screenToLatLon(pointerX, pointerY);
          if (hit) {
            const txt = formatTelemetryCoords(hit.lat, hit.lon);
            if (txt !== lastTelemetryCoords) { telemetryCoordsEl.textContent = txt; lastTelemetryCoords = txt; }
          }
        }
      }
    }
    const labelVisible = layer.selectedIndex >= 0 ? layer.getScreenPosition(layer.selectedIndex, pos) : null;
    ui.updateLabel(pos, labelVisible);
    globe.render();
  }

  const warmDetails = () => { loadDetails(); };
  ['pointerdown', 'keydown', 'wheel', 'touchstart'].forEach((type) => {
    window.addEventListener(type, warmDetails, { once: true, passive: true });
  });
  setTimeout(warmDetails, 6000);

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      if (rafId) cancelAnimationFrame(rafId);
      rafId = 0;
    } else if (!rafId) {
      clock.getDelta();
      animate();
    }
  });

  window.addEventListener('resize', () => {
    // globe.resize() 由 globe 内部的 ResizeObserver 负责，避免重复重建 render target
    updateLayout();
  });

  updateLayout(true);
  dataReady = true;
  hideLoading();
  animate();

  import('./effects.js')
    .then(({ createEffects }) => { effects = createEffects({ THREE, globe }); })
    .catch((err) => console.warn(err));

  const initialParams = hashParams();
  const hasDeepLink = Boolean(initialParams.get('v') || initialParams.get('story') || initialParams.get('chronicle'));
  if (!hasDeepLink && globe.playIntro()) {
    document.body.classList.add('intro-playing');
    setTimeout(() => document.body.classList.remove('intro-playing'), 3400);
  }

  const selectFromHash = () => {
    const params = hashParams();
    setPresenting(params.get('mode') === 'present');
    const styleParam = params.get('style');
    if (styleParam && ['markers', 'spikes', 'heatmap'].includes(styleParam)) {
      setVisualStyle(styleParam);
    }
    const lensParam = params.get('lens');
    if (lensParam && ['orbit', 'magma', 'relief'].includes(lensParam)) {
      globe.setPlanetLens(lensParam);
    }
    const chronicleId = params.get('chronicle');
    if (chronicleId) {
      const idx = CHRONICLE_EVENTS.findIndex((e) => e.id === chronicleId);
      if (idx >= 0) {
        ui.openChronicle(CHRONICLE_EVENTS);
        chronicle.go(idx);
        return;
      }
    }
    const storyId = params.get('story');
    if (storyId) {
      const chapterIndex = TOUR_CHAPTERS.findIndex((c) => c.id === storyId || c.volcanoId === params.get('v'));
      if (chapterIndex >= 0) {
        tour.go(chapterIndex);
        return;
      }
    }
    const id = params.get('v');
    const idx = id ? indexById.get(id) : undefined;
    if (idx !== undefined) select(list[idx]);
  };
  window.addEventListener('hashchange', selectFromHash);
  selectFromHash();

  if (import.meta.env.DEV) {
    window.__volcanoApp = { globe, layer, simulator, ambient, list, ui, select, tour, scrollStory, triggerHotspot, meta };
  }
}

start().catch((err) => {
  console.error(err);
  showFatal(`加载失败：${err.message}。请刷新页面重试。`);
});
