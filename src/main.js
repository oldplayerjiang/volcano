import * as THREE from 'three';
import { ScrollStory } from './scrollytelling.js';
import './style.css';
import { Globe } from './globe.js';
import { VolcanoLayer } from './volcanoLayer.js';
import { UI } from './ui.js';
import { setupTerrain } from './terrain.js';
import { TOUR_CHAPTERS } from './stories.js';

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
  loadingEl.querySelector('.loading-ring').style.display = 'none';
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** 带超时与有限重试的 JSON 请求：弱网下自动恢复，失败信息保持原有中文格式 */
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
    localStorage.setItem('volcano-globe-hd', on ? '1' : '0');
  }
});

// 贴图加载异常时的兜底，避免遮罩一直不消失（加载成功后由 hideLoading 清除）
loadingFallbackTimer = setTimeout(() => {
  globeReady = true;
  hideLoading();
}, 15000);

/** 根据侧边栏与详情面板的可见情况调整画面中心 */
function updateLayout(immediate = false) {
  const w = window.innerWidth;
  if (w <= 900) {
    globe.setViewShift(0, immediate);
    return;
  }
  const sidebarRight = document.getElementById('sidebar').getBoundingClientRect().right;
  const detail = document.getElementById('detail');
  const right = ui && ui.detailOpen ? w - detail.getBoundingClientRect().width - 16 : w;
  const center = (sidebarRight + right) / 2;
  globe.setViewShift(w / 2 - center, immediate);
}

async function start() {
  let legacyDetails = null;
  let detailsPromise = null;
  /** 详情数据按需加载：首次选中、打开洞察或空闲后再取，不阻塞首屏 */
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
  const indexById = new Map(list.map((v, i) => [v.id, i]));
  let tour = null;
  let scrollStory = null;
  let presenting = false;
  let effects = null;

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

  function setPresenting(on) {
    presenting = Boolean(on);
    document.body.classList.toggle('is-presenting', presenting);
    const btn = document.getElementById('btn-present');
    if (btn) {
      btn.classList.toggle('is-on', presenting);
      btn.setAttribute('aria-pressed', String(presenting));
    }
    const exit = document.getElementById('present-exit');
    if (exit) exit.hidden = !presenting;
    writeHash({ mode: presenting ? 'present' : null });
    if (presenting && !tour?.active) tour?.start();
  }

  function select(v, { detailView, distance } = {}) {
    if (!v) {
    layer.setSelected(-1);
    effects?.setAsh(false);
    ui.select(null);
      writeHash({ v: null, story: null });
      updateLayout();
      return;
    }
    layer.setSelected(indexById.get(v.id));
    globe.userData = globe.userData || {};
    globe.userData.ashOrigin = { lat: v.la, lon: v.lo };
    effects?.setAsh(true);
    ui.select(v);
    if (detailView) ui.setDetailView(detailView);
    globe.flyTo(v.la, v.lo, distance ? { distance } : {});
    writeHash({ v: v.id, story: null });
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

  ui = new UI({
    list,
    meta,
    loadDetails,
    loadSummaries,
    onWander: () => {
      const curated = TOUR_CHAPTERS
        .map((chapter) => list.find((v) => v.id === chapter.volcanoId))
        .filter(Boolean);
      const pool = curated.length ? curated : list.filter((v) => Number.isFinite(v.y) && v.y >= 1900);
      if (!pool.length) return;
      const v = pool[Math.floor(Math.random() * pool.length)];
      select(v);
      effects?.burstAt(v.la, v.lo);
      ui.showToast(`随机发现：<b>${v.zh || v.n}</b> · ${Number.isFinite(v.y) ? v.y + ' 年喷发' : '年代不明'}，已记入护照`);
    },
    onSelect: select,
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
    onFilterChange: (predicate) => layer.setFilter(predicate)
  });

  const recent = list.filter((v) => v.y !== null && v.y >= 2000).length;
  ui.setStats(`共 ${list.length} 座全新世火山 · ${recent} 座自 2000 年以来喷发`);

  // ---------- 指针交互 ----------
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

  // 仅记录最新坐标，实际拾取合并到渲染帧处理，避免高频事件重复遍历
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
    const elapsed = performance.now() - down.t;
    down = null;
    if (moved > 6 || elapsed > 600) return;
    const idx = layer.pick(e.clientX, e.clientY, e.pointerType === 'touch' ? 24 : 12);
    if (idx >= 0) select(list[idx]);
  });

  // ---------- 控制条 ----------
  const rotateBtn = document.getElementById('toggle-rotate');
  const platesBtn = document.getElementById('toggle-plates');
  const resetBtn = document.getElementById('btn-reset');
  const hdBtn = document.getElementById('toggle-hd');

  rotateBtn.addEventListener('click', () => globe.setAutoRotate(!globe.controls.autoRotate));
  let platesRequested = false;
  const ensurePlates = async () => {
    if (platesRequested) return;
    platesRequested = true;
    try {
      await globe.loadPlates();
      globe.setPlatesVisible(platesBtn.classList.contains('is-on'));
    } catch (err) {
      console.warn(err);
      platesRequested = false;
    }
  };
  platesBtn.addEventListener('click', () => {
    const on = !platesBtn.classList.contains('is-on');
    platesBtn.classList.toggle('is-on', on);
    platesBtn.setAttribute('aria-pressed', String(on));
    if (on) ensurePlates();
    else globe.setPlatesVisible(false);
  });
  resetBtn.addEventListener('click', () => {
    tour?.exit();
    select(null);
    globe.resetView();
    globe.setAutoRotate(true);
  });

  if (!globe.canUseHighDetail) {
    hdBtn.disabled = true;
    hdBtn.title = '当前设备不支持 8K 地表贴图';
  }
  hdBtn.addEventListener('click', () => {
    if (hdBtn.disabled) return;
    globe.setHighDetail(!globe.hdEnabled);
  });
  const savedHd = localStorage.getItem('volcano-globe-hd');
  globe.setHighDetail(savedHd === '1');

  const cinemaBtn = document.getElementById('toggle-cinema');
  const syncCinema = () => {
    if (!cinemaBtn) return;
    cinemaBtn.classList.toggle('is-on', globe.postProcessingEnabled);
    cinemaBtn.setAttribute('aria-pressed', String(globe.postProcessingEnabled));
    cinemaBtn.title = globe.postProcessingEnabled
      ? '关闭泛光与色调映射，切换到性能渲染'
      : '性能渲染模式，点击开启电影光影';
  };
  if (cinemaBtn) {
    const savedCinema = localStorage.getItem('volcano-globe-cinema');
    globe.enablePostProcessing(
      savedCinema === null ? globe.postProcessingEnabled : savedCinema === '1'
    );
    syncCinema();
    cinemaBtn.addEventListener('click', () => {
      const next = !globe.postProcessingEnabled;
      globe.enablePostProcessing(next);
      localStorage.setItem('volcano-globe-cinema', next ? '1' : '0');
      syncCinema();
    });
  }

  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    globe.setAutoRotate(false);
  }

  document.getElementById('present-exit')?.addEventListener('click', () => setPresenting(false));
  document.addEventListener('keydown', (e) => {
    if (!presenting || scrollStory?.active) return;
    if (e.key === 'Escape') {
      setPresenting(false);
      return;
    }
    if (e.target?.closest('input, select, textarea')) return;
    if (e.key === 'ArrowRight') { e.preventDefault(); tour?.next(); }
    if (e.key === 'ArrowLeft') { e.preventDefault(); tour?.prev(); }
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
  timelineRange.addEventListener('input', () => {
    tour?.exit();
    setTimelineYear(Number(timelineRange.value));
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
      setTimelineYear(MAX_YEAR);
    }
  };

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
  function animate() {
    rafId = requestAnimationFrame(animate);
    const dt = Math.min(clock.getDelta(), 0.1);
    elapsed += dt;
    if (globe.autoDegrade(dt)) syncCinema();
    // 时间轴自动推进：约每 0.12 秒前进一年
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
    if (pointerPending && elapsed - lastPick > 0.032) {
      pointerPending = false;
      lastPick = elapsed;
      const idx = layer.pick(pointerX, pointerY);
      layer.setHover(idx);
      canvas.classList.toggle('is-pointer', idx >= 0);
      if (idx >= 0) ui.showTooltip(list[idx], pointerX, pointerY);
      else ui.hideTooltip();
    }
    if (layer.selectedIndex >= 0) {
      ui.updateLabel(pos, layer.getScreenPosition(layer.selectedIndex, pos));
    }
    globe.render();
  }

  // 空闲后再预热详情数据：既不让首屏等待，也保证故事配图很快可用
  const warmDetails = () => { loadDetails(); };
  ['pointerdown', 'keydown', 'wheel', 'touchstart'].forEach((type) => {
    window.addEventListener(type, warmDetails, { once: true, passive: true });
  });
  setTimeout(warmDetails, 6000);

  // 页面切到后台时停掉渲染，避免空转耗电；回到前台后重置时钟，防止 dt 突增造成跳变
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
    globe.resize();
    updateLayout();
  });

  updateLayout(true);
  dataReady = true;
  hideLoading();
  animate();

  // 特效模块在首帧后加载，不占用首屏带宽
  import('./effects.js')
    .then(({ createEffects }) => { effects = createEffects({ THREE, globe }); })
    .catch((err) => console.warn(err));

  const initialParams = hashParams();
  const hasDeepLink = Boolean(initialParams.get('v') || initialParams.get('story'));
  if (!hasDeepLink && globe.playIntro()) {
    document.body.classList.add('intro-playing');
    setTimeout(() => document.body.classList.remove('intro-playing'), 3600);
  }

  // ---------- 地址栏深链：兼容 #v=编号，并支持 story / mode 参数 ----------
  const selectFromHash = () => {
    const params = hashParams();
    setPresenting(params.get('mode') === 'present');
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

  // 开发模式下暴露内部对象，便于调试与自动化检查
  if (import.meta.env.DEV) {
    window.__volcanoApp = { globe, layer, list, ui, select, tour, scrollStory, meta };
  }
}

start().catch((err) => {
  console.error(err);
  showFatal(`加载失败：${err.message}。请刷新页面重试。`);
});
