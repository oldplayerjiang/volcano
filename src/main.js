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
import { classifyDeepPlumbing } from './planetaryCutaway.js';
import { ClimateSandbox, CLIMATE_PRESETS, assessClimateImpact, buildClimateCurveSvg } from './climateSandbox.js';
import { OrbitalCruise, CRUISE_ROUTES } from './orbitalCruise.js';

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
  const cutawayHudEl = document.getElementById('cutaway-hud');
  const cutawayCalloutsEl = document.getElementById('cutaway-callouts');
  const cutawayTitleEl = document.getElementById('cutaway-hud-title');
  const cutawaySubEl = document.getElementById('cutaway-hud-sub');
  const cutawayAzimuthEl = document.getElementById('cutaway-azimuth');
  const climateHudEl = document.getElementById('climate-hud');
  const cruiseHudEl = document.getElementById('cruise-hud');

  const escHtml = (s) =>
    String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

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

  // ---------- 1. 三维行星地核解剖与深部岩浆根系 ----------
  const cutawayPinNodes = new Map();
  const _pinScreen = { x: 0, y: 0 };

  function syncCutawayUi() {
    const on = Boolean(globe.cutaway?.active);
    document.getElementById('toggle-cutaway')?.classList.toggle('is-on', on);
    document.getElementById('toggle-cutaway')?.setAttribute('aria-pressed', String(on));
    document.getElementById('btn-cutaway-chip')?.classList.toggle('is-active', on);
    document.getElementById('btn-cutaway-rail')?.classList.toggle('is-active', on);
    if (cutawayHudEl) cutawayHudEl.hidden = !on;
    if (cutawayCalloutsEl) cutawayCalloutsEl.hidden = !on;
    if (!on) return;

    const fv = globe.cutaway.focusVolcano;
    if (fv) {
      const info = classifyDeepPlumbing(fv);
      if (cutawayTitleEl) cutawayTitleEl.textContent = `${fv.zh || fv.n} · ${info.label}`;
      if (cutawaySubEl) cutawaySubEl.textContent = info.summary;
    } else {
      if (cutawayTitleEl) cutawayTitleEl.textContent = '三维行星内部解剖 · 6,371 km 地心直视';
      if (cutawaySubEl) cutawaySubEl.textContent = '固体内核 5,400°C · 液态外核发电机 · 八大核幔边界超级地幔柱（点击任意火山自动对齐深部通道）';
    }
    if (cutawayAzimuthEl) {
      const normDeg = (((Math.round(globe.cutaway.targetAzimuthDeg) + 180) % 360) + 360) % 360 - 180;
      cutawayAzimuthEl.value = String(normDeg);
    }
  }

  function updateCutawayCallouts() {
    if (!cutawayCalloutsEl || cutawayCalloutsEl.hidden || !globe.cutaway?.active) return;
    const anchors = globe.cutaway.getCalloutAnchors();
    const activeIds = new Set();
    for (const a of anchors) {
      activeIds.add(a.id);
      let node = cutawayPinNodes.get(a.id);
      if (!node) {
        node = document.createElement('div');
        node.className = 'cutaway-pin';
        node.innerHTML = '<i></i><div><b></b><small></small></div>';
        cutawayCalloutsEl.appendChild(node);
        cutawayPinNodes.set(a.id, node);
      }
      node.classList.toggle('is-focus', Boolean(a.isFocus));
      const bEl = node.querySelector('b');
      const sEl = node.querySelector('small');
      if (bEl && bEl.textContent !== a.title) bEl.textContent = a.title;
      if (sEl && sEl.textContent !== a.sub) sEl.textContent = a.sub;

      const vis = globe.toScreen(a.pos, _pinScreen);
      const isObs = document.body.classList.contains('mode-observatory') && window.innerWidth > 900;
      const minX = isObs && !document.body.classList.contains('drawer-collapsed') ? 366 : 40;
      const maxX = isObs && ui?.detailOpen ? globe.width - 575 : globe.width - 175;
      if (vis && _pinScreen.x > minX && _pinScreen.x < maxX && _pinScreen.y > 118 && _pinScreen.y < globe.height - 96) {
        node.style.transform = `translate3d(${Math.round(_pinScreen.x)}px, ${Math.round(_pinScreen.y)}px, 0)`;
        node.hidden = false;
      } else {
        node.hidden = true;
      }
    }
    for (const [id, node] of cutawayPinNodes.entries()) {
      if (!activeIds.has(id)) node.hidden = true;
    }
  }

  let orbitalCruise = null;

  function setCutaway(on, { volcano = ui?.currentV || portraitVolcano, fly = true } = {}) {
    const next = Boolean(on);
    if (next && orbitalCruise?.active) orbitalCruise.stop();
    const defaultTarget = volcano || list.find((v) => v.id === '332020') || list[0];
    globe.cutaway.setEnabled(next, { volcano: defaultTarget, fly });
    globe.setAutoRotate(false);
    syncCutawayUi();
    writeHash({ cutaway: next ? '1' : null });
    if (ui?.currentV && ui.detailView === 'geophysics') ui.setDetailView('geophysics');
  }

  function toggleCutaway(volcano) {
    setCutaway(!globe.cutaway.active, { volcano: volcano || ui?.currentV || portraitVolcano });
  }

  document.getElementById('toggle-cutaway')?.addEventListener('click', () => toggleCutaway());
  document.getElementById('btn-cutaway-chip')?.addEventListener('click', () => toggleCutaway());
  document.getElementById('cutaway-close-btn')?.addEventListener('click', () => setCutaway(false));
  document.getElementById('cutaway-view-btn')?.addEventListener('click', () => globe.cutaway.flyToOptimalCutawayView(1100));
  cutawayAzimuthEl?.addEventListener('input', () => {
    globe.cutaway.setAzimuth(Number(cutawayAzimuthEl.value));
  });

  // ---------- 2. 行星气候与「火山严冬」多火山并发沙盒 ----------
  let lastChainSig = '';
  const climatePresetsEl = document.getElementById('climate-presets');

  const climateSandbox = new ClimateSandbox({
    onChange: (sb) => {
      document.getElementById('btn-climate-chip')?.classList.toggle('is-active', sb.active && !climateHudEl?.hidden);
      document.getElementById('btn-climate-rail')?.classList.toggle('is-active', sb.active && !climateHudEl?.hidden);

      if (!sb.active || !sb.result) {
        lastChainSig = '';
        globe.setClimateState({ nhAod: 0, shAod: 0, coolingC: 0 });
        if (climateHudEl) climateHudEl.hidden = true;
        return;
      }

      const sig = sb.chain.map((c) => `${c.volcano.id}:${c.vei}`).join('|');
      if (sig !== lastChainSig) {
        lastChainSig = sig;
        simulator.setChain(sb.chain);
      }

      const frame = sb.currentFrame || sb.result.frames[0];
      globe.setClimateState({
        nhAod: frame.nhAod,
        shAod: frame.shAod,
        coolingC: frame.coolingMagC
      });

      if (climateHudEl && !climateHudEl.hidden) {
        if (simBanner) simBanner.hidden = true;
        renderClimateHud(sb, frame);
      }
    }
  });

  function renderClimateHud(sb, frame) {
    const res = sb.result;
    if (!res || !frame) return;

    climatePresetsEl?.querySelectorAll('[data-climate-preset]').forEach((b) => {
      b.classList.toggle('is-active', b.dataset.climatePreset === sb.activePresetId);
    });

    const chainBar = document.getElementById('climate-chain-bar');
    if (chainBar) {
      const curV = ui?.currentV || portraitVolcano;
      const canAddCurrent = curV && !sb.chain.some((c) => c.volcano.id === curV.id);
      chainBar.innerHTML =
        sb.chain.map((c) => `
          <span class="climate-chip">
            <b>${escHtml(c.volcano.zh || c.volcano.n)}</b>
            <em>VEI ${c.vei}</em>
            <button type="button" data-remove-chain="${escHtml(c.volcano.id)}" aria-label="移除该火山">×</button>
          </span>`).join('') +
        (canAddCurrent
          ? `<button type="button" class="climate-add-btn" data-add-current-chain>+ 叠加 ${escHtml(curV.zh || curV.n)}</button>`
          : `<span class="climate-chain-hint">${sb.chain.length < 5 ? '点选地球上任意火山可叠加连锁引爆' : '已达 5 座并发上限'}</span>`);
    }

    const setTxt = (id, t) => { const el = document.getElementById(id); if (el) el.textContent = t; };
    const dtSign = frame.deltaT <= -0.005 ? '' : '-';
    setTxt('climate-dt', `${dtSign}${frame.deltaT.toFixed(2)}°C`);
    setTxt('climate-peak', `峰值 ${res.minDeltaT.toFixed(2)}°C (第 +${res.peakCoolingMonth} 月)`);
    setTxt('climate-so2', `${res.totalSo2Mt} Mt`);
    setTxt('climate-dim', `日照直射削减 ${frame.solarDimPct.toFixed(1)}%`);
    setTxt('climate-forcing', `${frame.forcingWm2.toFixed(1)} W/m²`);
    setTxt('climate-aod', `全球 AOD ${frame.globalAod.toFixed(2)}`);

    const nhPct = Math.min(100, Math.round((frame.nhAod / 1.1) * 100));
    const shPct = Math.min(100, Math.round((frame.shAod / 1.1) * 100));
    const nhBar = document.getElementById('climate-nh-bar');
    const shBar = document.getElementById('climate-sh-bar');
    if (nhBar) nhBar.style.width = `${nhPct}%`;
    if (shBar) shBar.style.width = `${shPct}%`;
    setTxt('climate-nh-val', frame.nhAod.toFixed(2));
    setTxt('climate-sh-val', frame.shAod.toFixed(2));

    const curveSlot = document.getElementById('climate-curve-slot');
    if (curveSlot) curveSlot.innerHTML = buildClimateCurveSvg(res, sb.month);

    const playBtn = document.getElementById('climate-play');
    if (playBtn) {
      playBtn.textContent = sb.playing ? '❚❚' : '▶';
      playBtn.classList.toggle('is-playing', sb.playing);
    }
    setTxt('climate-month-label', `第 +${Math.round(sb.month)} 个月`);
    const monthRange = document.getElementById('climate-month-range');
    if (monthRange) monthRange.value = String(Math.round(sb.month));

    const impact = assessClimateImpact(frame.coolingMagC);
    const impactEl = document.getElementById('climate-impact');
    if (impactEl) {
      impactEl.innerHTML = `<b style="color:${impact.color}">● ${escHtml(impact.level)}</b><span>${escHtml(impact.summary)}</span>`;
    }
  }

  if (climatePresetsEl) {
    climatePresetsEl.innerHTML = CLIMATE_PRESETS.map((p) =>
      `<button type="button" class="climate-preset-pill" data-climate-preset="${escHtml(p.id)}" title="${escHtml(p.desc)}">${escHtml(p.name)}</button>`
    ).join('');
    climatePresetsEl.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-climate-preset]');
      if (!btn) return;
      openClimateSandbox({ presetId: btn.dataset.climatePreset });
    });
  }

  function openClimateSandbox({ presetId = null, volcano = null, vei = 6, append = false } = {}) {
    if (orbitalCruise?.active) orbitalCruise.stop();
    if (climateHudEl) climateHudEl.hidden = false;
    if (simBanner) simBanner.hidden = true;
    globe.setPlanetLens('orbit');

    if (presetId) {
      const p = climateSandbox.loadPreset(presetId, list);
      if (p) {
        const firstV = climateSandbox.chain[0]?.volcano;
        if (firstV) globe.flyTo(firstV.la, firstV.lo, { distance: 2.85, duration: 1500 });
        ambient.playEruption(climateSandbox.chain[0]?.vei || 7);
        writeHash({ climate: presetId });
      }
    } else if (volcano) {
      if (append && climateSandbox.active) climateSandbox.addOrUpdateVolcano(volcano, vei);
      else climateSandbox.setSingle(volcano, vei);
      globe.flyTo(volcano.la, volcano.lo, { distance: 2.65, duration: 1400 });
      ambient.playEruption(vei);
    } else if (!climateSandbox.active) {
      openClimateSandbox({ presetId: 'tambora-1815' });
      return;
    }
    renderClimateHud(climateSandbox, climateSandbox.currentFrame);
  }

  document.getElementById('btn-climate-chip')?.addEventListener('click', () => {
    if (climateHudEl && !climateHudEl.hidden) stopSimulation();
    else openClimateSandbox({ presetId: climateSandbox.active ? null : 'tambora-1815' });
  });
  document.getElementById('climate-close')?.addEventListener('click', () => stopSimulation());
  document.getElementById('climate-play')?.addEventListener('click', () => climateSandbox.togglePlay());
  document.getElementById('climate-month-range')?.addEventListener('input', (e) => {
    climateSandbox.setMonth(Number(e.target.value));
  });
  document.getElementById('climate-chain-bar')?.addEventListener('click', (e) => {
    const rm = e.target.closest('[data-remove-chain]');
    if (rm) {
      climateSandbox.removeVolcano(rm.dataset.removeChain);
      if (!climateSandbox.active) stopSimulation();
      return;
    }
    if (e.target.closest('[data-add-current-chain]')) {
      const curV = ui?.currentV || portraitVolcano;
      if (curV) openClimateSandbox({ volcano: curV, vei: ui?.simVei || 6, append: true });
    }
  });

  function stopSimulation() {
    simulator.stop();
    climateSandbox.clear();
    if (simBanner) simBanner.hidden = true;
    if (climateHudEl) climateHudEl.hidden = true;
    writeHash({ climate: null });
  }

  function startSimulation(volcano, vei = 6) {
    if (!volcano) return;
    if (climateHudEl && !climateHudEl.hidden) {
      openClimateSandbox({ volcano, vei, append: false });
      return;
    }
    climateSandbox.setSingle(volcano, vei);
    if (climateHudEl) climateHudEl.hidden = true;
    ambient.playEruption(vei);
    if (simBanner) {
      simBanner.hidden = false;
      simBannerTitle.textContent = `${volcano.zh || volcano.n} · VEI ${vei} 全球兰姆冲击波与风带推演`;
      simBannerSub.textContent = `${simulator.wind.name} · 峰值降温 ${climateSandbox.result?.minDeltaT || '-0.5'}°C（教学推演 · 非实时预测）`;
    }
    globe.flyTo(volcano.la, volcano.lo, { distance: Math.max(globe.distance, 2.38), duration: 1350 });
    if (ui?.currentV && ui.detailView === 'geophysics') ui.setDetailView('geophysics');
  }

  // ---------- 3. 极低轨火环地平线掠飞巡航 ----------
  const cruiseRoutesEl = document.getElementById('cruise-routes');
  orbitalCruise = new OrbitalCruise(globe, list, {
    onWaypoint: (volcano, idx, total) => {
      layer.setSelected(indexById.get(volcano.id));
      if (ui?.el?.label) {
        ui.el.label.innerHTML = `${escHtml(volcano.zh || volcano.n)}${volcano.zh ? `<small>${escHtml(volcano.n)}</small>` : ''}`;
        ui.el.label.hidden = false;
      }
      ambient.playSelect(true);
      const wpEl = document.getElementById('cruise-wp');
      if (wpEl) {
        const elev = typeof volcano.el === 'number' ? `${volcano.el > 0 ? '+' : ''}${volcano.el}m` : '';
        wpEl.textContent = `[${idx + 1}/${total}] ${volcano.zh || volcano.n} ${elev}`;
      }
    },
    onTelemetry: (data) => {
      const hdgEl = document.getElementById('cruise-hdg');
      const altEl = document.getElementById('cruise-alt');
      const nextEl = document.getElementById('cruise-next');
      if (hdgEl) hdgEl.textContent = `${String(data.headingDeg).padStart(3, '0')}°`;
      if (altEl) altEl.textContent = `${data.altitudeKm.toLocaleString('en-US')} KM`;
      if (nextEl && data.nextVolcano) {
        nextEl.textContent = `${data.nextVolcano.zh || data.nextVolcano.n} · ${data.distNextKm.toLocaleString('en-US')} km`;
      }
    },
    onStop: () => {
      if (cruiseHudEl) cruiseHudEl.hidden = true;
      document.getElementById('btn-cruise-chip')?.classList.remove('is-active');
      document.getElementById('btn-cruise-rail')?.classList.remove('is-active');
      writeHash({ cruise: null });
    }
  });

  function startOrbitalCruise(routeId = 'ring-of-fire') {
    tour?.exit();
    if (scrollStory?.active) scrollStory.exit();
    if (chronicle?.playing) chronicle.stop();
    if (globe.cutaway.active) setCutaway(false, { fly: false });
    const def = orbitalCruise.start(routeId);
    if (!def) return;
    globe.setPlanetLens(def.lens || 'orbit');
    setVisualStyle(def.visualStyle || 'spikes');
    setPlatesOn(true);
    if (cruiseHudEl) cruiseHudEl.hidden = false;
    document.getElementById('btn-cruise-chip')?.classList.add('is-active');
    document.getElementById('btn-cruise-rail')?.classList.add('is-active');
    cruiseRoutesEl?.querySelectorAll('[data-cruise-route]').forEach((b) => {
      b.classList.toggle('is-active', b.dataset.cruiseRoute === def.id);
    });
    const pauseBtn = document.getElementById('cruise-pause');
    if (pauseBtn) pauseBtn.textContent = '暂停';
    writeHash({ cruise: def.id });
  }

  function toggleOrbitalCruise() {
    if (orbitalCruise.active) orbitalCruise.stop();
    else startOrbitalCruise('ring-of-fire');
  }

  if (cruiseRoutesEl) {
    cruiseRoutesEl.innerHTML = CRUISE_ROUTES.map((r) =>
      `<button type="button" class="cruise-route-pill" data-cruise-route="${escHtml(r.id)}" title="${escHtml(r.desc)}">${escHtml(r.name)}</button>`
    ).join('');
    cruiseRoutesEl.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-cruise-route]');
      if (btn) startOrbitalCruise(btn.dataset.cruiseRoute);
    });
  }

  document.getElementById('btn-cruise-chip')?.addEventListener('click', () => toggleOrbitalCruise());
  document.getElementById('cruise-exit')?.addEventListener('click', () => orbitalCruise.stop());
  document.getElementById('cruise-pause')?.addEventListener('click', (e) => {
    const paused = orbitalCruise.togglePause();
    e.currentTarget.textContent = paused ? '继续' : '暂停';
  });
  document.getElementById('cruise-speed')?.addEventListener('click', (e) => {
    const next = orbitalCruise.speed >= 2 ? 1 : 2;
    orbitalCruise.setSpeed(next);
    e.currentTarget.textContent = `${next}×`;
  });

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
  document.getElementById('portrait-cutaway')?.addEventListener('click', () => {
    if (portraitVolcano) setCutaway(true, { volcano: portraitVolcano, fly: true });
  });
  document.getElementById('portrait-locate')?.addEventListener('click', () => {
    if (portraitVolcano) select(portraitVolcano, { distance: 1.7 });
  });

  // 叙事轨：把章节入口收敛为一条电影字幕条
  const railActions = {
    cutaway: () => toggleCutaway(portraitVolcano || ui?.currentV),
    climate: () => {
      if (climateHudEl && !climateHudEl.hidden) stopSimulation();
      else openClimateSandbox({ presetId: 'tambora-1815' });
    },
    cruise: () => toggleOrbitalCruise(),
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
      if (key === 'cutaway' || key === 'climate' || key === 'cruise') {
        railActions[key]?.();
        return;
      }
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
    if (orbitalCruise?.active) orbitalCruise.stop();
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
    if (simulator.active && climateHudEl?.hidden && simulator.volcano?.id !== v.id) {
      stopSimulation();
    }
    ambient.playSelect(v.y != null && v.y >= 2000);
    layer.setSelected(indexById.get(v.id));
    globe.userData.ashOrigin = { lat: v.la, lon: v.lo };
    ui.select(v);
    if (detailView) ui.setDetailView(detailView);
    if (appMode === 'cinema') {
      renderPortrait(v);
      setTimeout(() => { if (portraitVolcano?.id === v.id) renderPortrait(v); }, 800);
    }
    if (globe.cutaway.active) {
      globe.cutaway.setFocusVolcano(v, { fly: true });
      syncCutawayUi();
    } else {
      globe.flyTo(v.la, v.lo, distance ? { distance } : {});
    }
    if (climateHudEl && !climateHudEl.hidden && climateSandbox.active) {
      renderClimateHud(climateSandbox, climateSandbox.currentFrame);
    }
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
    onCutawayFocus: (v) => setCutaway(true, { volcano: v, fly: true }),
    getCutawayActive: () => Boolean(globe.cutaway?.active),
    onChainAddEruption: (v, vei) => openClimateSandbox({ volcano: v, vei, append: true }),
    onOpenClimateSandbox: (v, vei) => {
      if (v) openClimateSandbox({ volcano: v, vei, append: false });
      else openClimateSandbox({ presetId: 'tambora-1815' });
    },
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
        label: '开启 / 闭合「三维行星地核解剖」 (Planetary Cutaway)',
        desc: '实时剖开地球直视 5,400°C 固态内核、外核磁发电机、超级地幔柱与火山深部通道',
        keywords: 'cutaway core mantle plume 地核 解剖 剖面 内核 地幔柱 内部',
        shortcut: 'X',
        run: () => toggleCutaway()
      },
      {
        label: '打开「火山严冬与无夏之年」多火山气候沙盒',
        desc: '支持 5 座火山连锁并发引爆，推演 60 个月平流层硫酸盐气溶胶与全球降温曲线',
        keywords: 'climate winter tambora aerosol so2 气候 严冬 无夏之年 坦博拉 沙盒 降温',
        run: () => openClimateSandbox({ presetId: 'tambora-1815' })
      },
      {
        label: '启动「极低轨火环地平线掠飞」自动巡航',
        desc: '以航天器倾斜地平线视角沿环太平洋、东非裂谷与地中海火链低空掠飞',
        keywords: 'cruise flyover horizon low orbit 掠飞 巡航 地平线 低轨 火环',
        shortcut: 'C',
        run: () => toggleOrbitalCruise()
      },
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
    if (orbitalCruise?.active) orbitalCruise.stop();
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
    if (orbitalCruise?.active) orbitalCruise.stop();
    if (globe.cutaway.active) setCutaway(false, { fly: false });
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
    if (e.key === 'Escape') {
      if (orbitalCruise?.active) { orbitalCruise.stop(); return; }
      if (globe.cutaway?.active) { setCutaway(false); return; }
      if (climateHudEl && !climateHudEl.hidden) { stopSimulation(); return; }
    }
    const k = e.key.toLowerCase();
    if (k === 'r') { e.preventDefault(); wanderVolcano(); }
    else if (k === 'x') { e.preventDefault(); toggleCutaway(); }
    else if (k === 'c') { e.preventDefault(); toggleOrbitalCruise(); }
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
    orbitalCruise?.update(dt);
    climateSandbox.tick(dt);
    effects?.update(dt, elapsed);
    layer.update(elapsed, dt);
    simulator.update(dt);
    updateCutawayCallouts();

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
  const hasDeepLink = Boolean(
    initialParams.get('v') ||
    initialParams.get('story') ||
    initialParams.get('chronicle') ||
    initialParams.get('cutaway') ||
    initialParams.get('climate') ||
    initialParams.get('cruise')
  );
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
    const id = params.get('v');
    const idx = id ? indexById.get(id) : undefined;
    if (params.get('cutaway') === '1') {
      const targetV = idx !== undefined ? list[idx] : undefined;
      if (targetV) select(targetV);
      setCutaway(true, { volcano: targetV, fly: true });
      return;
    }
    const climateParam = params.get('climate');
    if (climateParam) {
      openClimateSandbox({ presetId: climateParam });
      return;
    }
    const cruiseParam = params.get('cruise');
    if (cruiseParam) {
      startOrbitalCruise(cruiseParam);
      return;
    }
    const chronicleId = params.get('chronicle');
    if (chronicleId) {
      const cIdx = CHRONICLE_EVENTS.findIndex((e) => e.id === chronicleId);
      if (cIdx >= 0) {
        ui.openChronicle(CHRONICLE_EVENTS);
        chronicle.go(cIdx);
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
    if (idx !== undefined) select(list[idx]);
  };
  window.addEventListener('hashchange', selectFromHash);
  selectFromHash();

  if (import.meta.env.DEV) {
    window.__volcanoApp = {
      globe,
      layer,
      simulator,
      climateSandbox,
      orbitalCruise,
      setCutaway,
      openClimateSandbox,
      startOrbitalCruise,
      ambient,
      list,
      ui,
      select,
      tour,
      scrollStory,
      triggerHotspot,
      meta
    };
  }
}

start().catch((err) => {
  console.error(err);
  showFatal(`加载失败：${err.message}。请刷新页面重试。`);
});
