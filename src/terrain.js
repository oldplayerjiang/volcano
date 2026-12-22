import { TERRAIN_CONFIG } from './terrain-config.js';
import { getVolcanoStory } from './stories.js';
import { formatActivityYear, formatElevation, formatYear, tCountry, tEvidence, tRegion, tType, tVei } from './i18n.js';

const BASE = import.meta.env.BASE_URL;
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

let Cesium = null;
let viewer = null;
let container = null;
let statusEl = null;
let loadingPromise = null;
let currentMarker = null;
let currentVolcano = null;
let shockInterval = null;
let eruptionStartTimer = null;
let eruptionEntities = [];
let eruptionListeners = [];
let infoEl = null;
let terrainList = [];
let toolEntities = [];
let toolPanel = null;
let activeTool = null;
let measureMode = null;
let measurePoints = [];
let replayState = null;
let profileHeading = TERRAIN_CONFIG.profile.heading;
let orbitListener = null;
let orbitActive = false;

/** 首次打开时动态加载 Cesium，避免进入首屏包体 */
async function ensureCesium() {
  if (Cesium) return Cesium;
  if (loadingPromise) return loadingPromise;
  loadingPromise = (async () => {
    window.CESIUM_BASE_URL = `${BASE}cesium/`;
    // 样式表只在真正打开地形视图时加载，不占用首屏请求
    const css = new Promise((resolve) => {
      if (document.querySelector('link[data-cesium-css]')) { resolve(); return; }
      const link = document.createElement('link');
      link.rel = 'stylesheet';
      link.href = `${BASE}cesium/Widgets/widgets.css`;
      link.dataset.cesiumCss = '1';
      link.onload = resolve;
      link.onerror = resolve;
      document.head.appendChild(link);
    });
    [Cesium] = await Promise.all([import('cesium'), css]);
    if (TERRAIN_CONFIG.ionToken) {
      Cesium.Ion.defaultAccessToken = TERRAIN_CONFIG.ionToken;
    }
    return Cesium;
  })();
  try {
    return await loadingPromise;
  } catch (err) {
    loadingPromise = null;
    throw err;
  }
}

function setStatus(text) {
  if (!statusEl) return;
  statusEl.textContent = text;
  statusEl.classList.toggle('is-done', !text);
}

/** 生成柔和圆点贴图（烟/火各一张），供 billboard 粒子复用 */
function makeParticleImage(inner, outer) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 64;
  const ctx = canvas.getContext('2d');
  const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, inner);
  g.addColorStop(0.4, outer);
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  return canvas.toDataURL('image/png');
}

/** 清理上一次的喷发粒子、实体、回调与定时器 */
function stopEruption() {
  if (eruptionStartTimer) {
    clearTimeout(eruptionStartTimer);
    eruptionStartTimer = null;
  }
  if (viewer && !viewer.isDestroyed()) {
    for (const e of eruptionEntities) viewer.entities.remove(e);
    // Cesium 的 addEventListener 返回的是移除函数，直接调用即可注销
    for (const remove of eruptionListeners) remove();
  }
  eruptionEntities = [];
  eruptionListeners = [];
  replayState = null;
  if (shockInterval) {
    clearInterval(shockInterval);
    shockInterval = null;
  }
}

/** 在火山口播放喷发特效：billboard 火光/烟柱/灰云 + 地面冲击波环（JS 驱动，兼容所有 WebGL 环境） */
function startEruption(volcano) {
  stopEruption();
  if (!viewer || viewer.isDestroyed()) return;

  const cfg = TERRAIN_CONFIG.eruption;
  const summit = volcano.el != null ? volcano.el : 800;
  const scene = viewer.scene;
  const lon = volcano.lo;
  const lat = volcano.la;
  const story = getVolcanoStory(volcano.id);
  const events = story?.events?.slice().sort((a, b) => a.year - b.year) || [{
    year: typeof volcano.y === 'number' ? volcano.y : 0,
    label: '现有活动记录',
    summary: '',
    source: 'GVP'
  }];
  replayState = {
    events,
    progress: 0,
    index: 0,
    clock: 0,
    last: performance.now(),
    playing: TERRAIN_CONFIG.replay.defaultPlaying,
    intensity: 1
  };
  const fireImg = makeParticleImage('rgba(255,240,180,1)', 'rgba(255,120,40,0.85)');
  const smokeImg = makeParticleImage('rgba(150,140,130,0.95)', 'rgba(110,110,115,0.5)');

  // 用 billboard 模拟上升粒子：每个粒子有独立生命周期，位置随时间计算
  const makeBillboard = (image, color, size) => viewer.entities.add({
    position: Cesium.Cartesian3.fromDegrees(lon, lat, summit),
    billboard: {
      image,
      color: Cesium.Color.fromCssColorString(color),
      width: size,
      height: size,
      disableDepthTestDistance: Number.POSITIVE_INFINITY,
      scale: 1
    }
  });

  const PARTICLES = 46;
  const smokeParts = [];
  const fireParts = [];
  for (let i = 0; i < PARTICLES; i++) {
    const fire = i < 14;
    const part = {
      entity: makeBillboard(fire ? fireImg : smokeImg, fire ? '#ffd27a' : '#8c8f96', fire ? 26 : 40),
      offset: Math.random(),
      angle: Math.random() * Math.PI * 2,
      radial: 0.3 + Math.random() * 0.9,
      life: fire ? cfg.fireLifetime * (0.8 + Math.random() * 0.4) : cfg.smokeLifetime * (0.8 + Math.random() * 0.4),
      speed: fire ? 150 : cfg.plumeHeight / cfg.smokeLifetime * (0.8 + Math.random() * 0.5),
      fire
    };
    (fire ? fireParts : smokeParts).push(part);
    eruptionEntities.push(part.entity);
    if (fire) eruptionEntities.push(part.entity);
  }

  // 每帧更新粒子位置、大小与透明度
  const tick = () => {
    if (!replayState || viewer.isDestroyed()) return;
    const intensity = updateReplayState();
    const time = replayState ? replayState.clock : 0;
    for (const part of [...fireParts, ...smokeParts]) {
      const k = ((time / part.life) + part.offset) % 1;
      const h = part.speed * intensity * part.life * k;
      const spread = (part.fire ? 30 : 90) * k * part.radial;
      const east = Math.cos(part.angle) * spread + h * 0.12;
      const north = Math.sin(part.angle) * spread;
      // 用局部 ENU 偏移换算到世界坐标
      const pos = Cesium.Cartesian3.fromDegrees(lon, lat, summit);
      const enu = Cesium.Transforms.eastNorthUpToFixedFrame(pos);
      const offset = new Cesium.Cartesian3(east, north, h);
      const world = Cesium.Matrix4.multiplyByPoint(enu, offset, new Cesium.Cartesian3());
      part.entity.position = world;
      const size = (part.fire ? 26 : 40) * (0.6 + k * (part.fire ? 0.6 : 2.2)) * (0.85 + intensity * 0.15);
      part.entity.billboard.width = size;
      part.entity.billboard.height = size;
      const alpha = (part.fire
        ? Math.min(1, k * 8) * (1 - k)
        : Math.min(1, k * 6) * Math.pow(1 - k, 1.2) * 0.85) * Math.min(1, intensity);
      part.entity.billboard.color = Cesium.Color.fromCssColorString(part.fire ? '#ffd27a' : '#9aa0a8').withAlpha(alpha);
    }
  };
  const listener = scene.preUpdate.addEventListener(tick);
  eruptionListeners.push(listener);

  // 地面冲击波：周期性生成快速扩张并淡出的光环
  const spawnShock = () => {
    if (viewer.isDestroyed() || !replayState?.playing) return;
    const shockStart = replayState.clock;
    const intensity = replayState.intensity;
    const entity = viewer.entities.add({
      position: Cesium.Cartesian3.fromDegrees(lon, lat, summit + 6),
      ellipse: {
        semiMinorAxis: 40,
        semiMajorAxis: 40,
        material: Cesium.Color.fromCssColorString('#ffb066').withAlpha(0.75),
        outline: true,
        outlineColor: Cesium.Color.fromCssColorString('#ff7a3d').withAlpha(0.9)
      }
    });
    eruptionEntities.push(entity);
    const shockTick = () => {
      if (viewer.isDestroyed()) return;
      const elapsed = replayState ? replayState.clock - shockStart : 0;
      const t = elapsed / 1.8;
      if (t >= 1) return;
      const s = 40 + t * 1200 * intensity;
      entity.ellipse.semiMinorAxis = s;
      entity.ellipse.semiMajorAxis = s;
      entity.ellipse.material = Cesium.Color.fromCssColorString('#ffb066').withAlpha(0.75 * (1 - t));
    };
    const l = scene.preUpdate.addEventListener(shockTick);
    eruptionListeners.push(l);
    setTimeout(() => {
      if (!viewer.isDestroyed()) viewer.entities.remove(entity);
      l();
    }, 1900);
  };
  spawnShock();
  shockInterval = setInterval(spawnShock, cfg.shockEvery * 1000);
}

/** 信息卡片：复用 volcano 基础字段，无额外网络请求 */
function renderInfo(volcano) {
  if (!infoEl) return;
  const type = volcano.t ? esc(tType(volcano.t)) : '—';
  const elev = volcano.el != null ? `${Math.round(volcano.el)} m` : '—';
  const last = volcano.y != null || volcano.ev ? formatActivityYear(volcano) : '—';
  infoEl.innerHTML = `
    <div class="terrain-info-title">火山遥测</div>
    <dl>
      <div><dt>名称</dt><dd>${esc(volcano.zh || volcano.n)}</dd></div>
      <div><dt>类型</dt><dd>${type}</dd></div>
      <div><dt>海拔</dt><dd>${elev}</dd></div>
      <div><dt>最近活动</dt><dd>${last}</dd></div>
      <div><dt>活动证据</dt><dd>${volcano.ev ? esc(tEvidence(volcano.ev)) : '—'}</dd></div>
      <div><dt>坐标</dt><dd>${volcano.la.toFixed(3)}°, ${volcano.lo.toFixed(3)}°</dd></div>
    </dl>`;
}

function stopOrbit() {
  orbitActive = false;
  if (viewer && !viewer.isDestroyed()) {
    if (orbitListener) orbitListener();
    try {
      viewer.camera.lookAtTransform(Cesium.Matrix4.IDENTITY);
    } catch { /* ignore */ }
  }
  orbitListener = null;
  document.querySelectorAll('[data-terrain-orbit]').forEach((b) => b.classList.remove('is-on'));
}

function toggleOrbit() {
  if (!viewer || viewer.isDestroyed() || !currentVolcano) return;
  if (orbitActive) {
    stopOrbit();
    return;
  }
  stopOrbit();
  orbitActive = true;
  document.querySelectorAll('[data-terrain-orbit]').forEach((b) => b.classList.add('is-on'));
  const summit = currentVolcano.el != null ? currentVolcano.el : 800;
  const center = Cesium.Cartesian3.fromDegrees(currentVolcano.lo, currentVolcano.la, Math.max(0, summit) + 180);
  let heading = viewer.camera.heading || Cesium.Math.toRadians(25);
  const pitch = Cesium.Math.toRadians(-26);
  const range = TERRAIN_CONFIG.flyRange * 1.08;
  let lastT = performance.now();

  const tick = () => {
    if (!orbitActive || !viewer || viewer.isDestroyed()) return;
    const now = performance.now();
    const dt = Math.min((now - lastT) / 1000, 0.1);
    lastT = now;
    heading += dt * 0.24;
    viewer.camera.lookAt(center, new Cesium.HeadingPitchRange(heading, pitch, range));
  };
  orbitListener = viewer.scene.preUpdate.addEventListener(tick);
}

function clearToolEntities() {
  if (!viewer || viewer.isDestroyed()) return;
  for (const entity of toolEntities) viewer.entities.remove(entity);
  toolEntities = [];
}

function resetTools() {
  clearToolEntities();
  activeTool = null;
  measureMode = null;
  measurePoints = [];
  if (toolPanel) {
    toolPanel.hidden = true;
    toolPanel.innerHTML = '';
  }
  document.querySelectorAll('[data-terrain-tool]').forEach((btn) => btn.classList.remove('is-on'));
}

function showToolPanel(html) {
  if (!toolPanel) return;
  toolPanel.innerHTML = html;
  toolPanel.hidden = false;
}

function updateReplayState() {
  if (!replayState) return 1;
  const now = performance.now();
  const dt = Math.min((now - replayState.last) / 1000, 0.1);
  replayState.last = now;
  if (replayState.playing) {
    replayState.clock += dt;
    replayState.progress = (replayState.progress + dt / TERRAIN_CONFIG.replay.duration) % 1;
  }
  const events = replayState.events;
  if (!events.length) return 1;
  const index = Math.min(events.length - 1, Math.floor(replayState.progress * events.length));
  if (index !== replayState.index) {
    replayState.index = index;
    toolPanel?.querySelectorAll('[data-replay-event]').forEach((node) => {
      node.classList.toggle('is-active', Number(node.dataset.replayEvent) === index);
    });
  }
  const event = events[index];
  const intensity = event.vei >= 7 ? 1.55 : event.vei === 6 ? 1.35 : event.vei === 5 ? 1.18 : 1;
  replayState.intensity = intensity;
  return intensity;
}

function renderReplayPanel() {
  if (!replayState) {
    showToolPanel('<p class="terrain-tool-empty">当前火山没有可回放的喷发特效。</p>');
    return;
  }
  showToolPanel(`
    <div class="terrain-tool-head">
      <div><h3>喷发历史回放</h3><p>按公开史实事件切换视觉强度，暂停时冻结粒子。</p></div>
      <button type="button" data-replay-toggle>${replayState.playing ? '暂停' : '继续'}</button>
    </div>
    <ol class="replay-events">
      ${replayState.events.map((event, index) => `
        <li data-replay-event="${index}" class="${index === replayState.index ? 'is-active' : ''}">
          <span>${esc(formatYear(event.year))}</span>
          <div><b>${esc(event.label)}</b>${event.vei ? `<em>${esc(tVei(event.vei))}</em>` : ''}</div>
        </li>`).join('')}
    </ol>
    <p class="terrain-tool-note">视觉强度仅服务于叙事，不代表重新估算 VEI 或伤亡。</p>`);
}

function openProfileTool(headingDeg = profileHeading) {
  if (!viewer || viewer.isDestroyed() || !currentVolcano) return;
  profileHeading = Number.isFinite(headingDeg) ? headingDeg : TERRAIN_CONFIG.profile.heading;
  clearToolEntities();
  const cfg = TERRAIN_CONFIG.profile;
  const heading = Cesium.Math.toRadians(profileHeading);
  const metersPerLat = 111320;
  const metersPerLon = 111320 * Math.max(0.15, Math.cos(Cesium.Math.toRadians(currentVolcano.la)));
  const positions = [];
  const heights = [];
  for (let i = 0; i < cfg.samples; i++) {
    const dist = (i / (cfg.samples - 1)) * cfg.length;
    const lat = currentVolcano.la + Math.cos(heading) * dist / metersPerLat;
    const lon = currentVolcano.lo + Math.sin(heading) * dist / metersPerLon;
    const carto = Cesium.Cartographic.fromDegrees(lon, lat);
    const h = viewer.scene.globe.getHeight(carto);
    heights.push(Number.isFinite(h) ? h : 0);
    positions.push(Cesium.Cartesian3.fromDegrees(lon, lat, 20));
  }
  toolEntities.push(viewer.entities.add({
    polyline: {
      positions,
      width: 3,
      clampToGround: true,
      material: Cesium.Color.fromCssColorString('#ffb37a').withAlpha(0.88)
    }
  }));

  const min = Math.min(...heights);
  const max = Math.max(...heights);
  const relief = Math.max(0, max - min);
  const avgSlope = ((Math.atan(relief / cfg.length) * 180) / Math.PI).toFixed(1);
  const range = Math.max(1, relief);
  const points = heights.map((h, i) => {
    const x = (i / (heights.length - 1)) * 560 + 20;
    const y = 120 - ((h - min) / range) * 96;
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  }).join(' ');
  const dirs = [
    [0, '北'], [45, '东北'], [90, '东'], [135, '东南'],
    [180, '南'], [225, '西南'], [270, '西'], [315, '西北']
  ];
  showToolPanel(`
    <div class="terrain-tool-head">
      <div><h3>多方位火口—山脚剖面</h3><p>样线长 ${cfg.length / 1000} km · 相对高差 ${Math.round(relief)} m · 平均坡度 ${avgSlope}°</p></div>
    </div>
    <div class="measure-modes" style="margin-bottom:8px;flex-wrap:wrap">
      ${dirs.map(([deg, lbl]) => `<button type="button" data-profile-dir="${deg}" class="${profileHeading === deg ? 'is-on' : ''}">${lbl}</button>`).join('')}
    </div>
    <svg class="terrain-profile-svg" viewBox="0 0 600 150" aria-label="地形剖面图">
      <path d="M20,120 L${points} L580,120 Z" fill="rgba(255,106,61,0.18)" />
      <polyline points="${points}" fill="none" stroke="#ffb37a" stroke-width="2" />
      <line x1="20" y1="120" x2="580" y2="120" stroke="rgba(255,255,255,0.18)" />
    </svg>
    <div class="profile-stats"><span>最低 ${Math.round(min)} m</span><span>最高 ${Math.round(max)} m</span></div>`);
}

function openMeasureTool(mode = 'distance') {
  clearToolEntities();
  measureMode = mode;
  measurePoints = [];
  showToolPanel(`
    <div class="terrain-tool-head">
      <div><h3>测距与面积</h3><p>在地形上连续点击取点，再次点击当前工具可退出。</p></div>
      <div class="measure-modes">
        <button type="button" data-measure-mode="distance" class="${mode === 'distance' ? 'is-on' : ''}">测距</button>
        <button type="button" data-measure-mode="area" class="${mode === 'area' ? 'is-on' : ''}">面积</button>
      </div>
    </div>
    <p class="measure-result" data-role="measure-result">${mode === 'distance' ? '点击两点计算距离。' : '点击至少三点计算球面面积。'}</p>`);
}

function sphericalArea(points) {
  if (points.length < 3) return 0;
  let sum = 0;
  for (let i = 0; i < points.length; i++) {
    const a = Cesium.Cartographic.fromCartesian(points[i]);
    const b = Cesium.Cartographic.fromCartesian(points[(i + 1) % points.length]);
    sum += (b.longitude - a.longitude) * (2 + Math.sin(a.latitude) + Math.sin(b.latitude));
  }
  const radius = viewer?.scene?.globe?.ellipsoid?.maximumRadius || Cesium.Ellipsoid.WGS84.maximumRadius;
  return Math.abs(sum * radius * radius / 2);
}

function redrawMeasure() {
  clearToolEntities();
  const result = toolPanel?.querySelector('[data-role="measure-result"]');
  if (!measurePoints.length) return;
  for (const point of measurePoints) {
    toolEntities.push(viewer.entities.add({
      position: point,
      point: { pixelSize: 8, color: Cesium.Color.fromCssColorString('#ff6a3d'), outlineColor: Cesium.Color.WHITE, outlineWidth: 2 }
    }));
  }
  if (measureMode === 'distance') {
    if (measurePoints.length >= 2) {
      const start = measurePoints[measurePoints.length - 2];
      const end = measurePoints[measurePoints.length - 1];
      const distance = Cesium.Cartesian3.distance(start, end);
      toolEntities.push(viewer.entities.add({
        polyline: { positions: [start, end], width: 3, material: Cesium.Color.fromCssColorString('#ffb37a') }
      }));
      toolEntities.push(viewer.entities.add({
        position: Cesium.Cartesian3.midpoint(start, end, new Cesium.Cartesian3()),
        label: {
          text: `${Math.round(distance)} m`,
          font: '600 13px sans-serif',
          fillColor: Cesium.Color.WHITE,
          showBackground: true,
          backgroundColor: Cesium.Color.fromCssColorString('#0b1220')
        }
      }));
      if (result) result.textContent = `距离：${Math.round(distance)} 米（累计 ${measurePoints.length} 点）`;
    } else if (result) result.textContent = '再点击一点完成距离测量。';
    return;
  }
  if (measurePoints.length >= 3) {
    const area = sphericalArea(measurePoints);
    toolEntities.push(viewer.entities.add({
      polygon: {
        hierarchy: measurePoints,
        material: Cesium.Color.fromCssColorString('#5b8fff').withAlpha(0.2),
        outline: true,
        outlineColor: Cesium.Color.fromCssColorString('#8fc0ff')
      }
    }));
    if (result) result.textContent = `面积：${(area / 1e6).toFixed(2)} km²（${measurePoints.length} 点）`;
  } else if (result) result.textContent = `已取 ${measurePoints.length} 点，至少再取 ${3 - measurePoints.length} 点。`;
}

function addMeasurePoint(screenPosition) {
  if (!viewer || viewer.isDestroyed() || activeTool !== 'measure') return;
  const picked = viewer.scene.pickPosition(screenPosition)
    || viewer.camera.pickEllipsoid(screenPosition, viewer.scene.globe.ellipsoid);
  if (!picked) return;
  measurePoints.push(picked);
  redrawMeasure();
}

function renderCompareCards() {
  const select = toolPanel?.querySelector('[data-compare-volcano]');
  const host = toolPanel?.querySelector('[data-role="compare-result"]');
  if (!select || !host || !currentVolcano) return;
  const other = terrainList.find((v) => v.id === select.value);
  if (!other) return;
  const card = (v) => {
    const rows = [
      ['国家 / 地区', `${tCountry(v.c)} · ${tRegion(v.r)}`],
      ['火山类型', tType(v.t)],
      ['海拔', formatElevation(v.el)],
      ['最近喷发', formatYear(v.y)],
      ['活动证据', tEvidence(v.ev)]
    ];
    return `<article><h4>${esc(v.zh || v.n)}</h4><dl>${rows.map(([k, val]) => `<div><dt>${k}</dt><dd>${esc(val || '暂无数据')}</dd></div>`).join('')}</dl></article>`;
  };
  host.innerHTML = `<div class="terrain-compare-grid">${card(currentVolcano)}${card(other)}</div>`;
}

function openCompareTool() {
  clearToolEntities();
  const options = terrainList
    .filter((v) => v.id !== currentVolcano?.id)
    .slice(0, 160)
    .map((v) => `<option value="${esc(v.id)}">${esc(v.zh || v.n)}</option>`)
    .join('');
  showToolPanel(`
    <div class="terrain-tool-head"><div><h3>多火山对比</h3><p>不开启第二个 Cesium 场景，并排查看现有字段。</p></div></div>
    <label class="terrain-compare-select">对比火山 <select data-compare-volcano>${options}</select></label>
    <div data-role="compare-result"></div>`);
  renderCompareCards();
}

function activateTool(name) {
  if (!viewer || viewer.isDestroyed() || !currentVolcano) return;
  if (activeTool === name) {
    resetTools();
    return;
  }
  activeTool = name;
  document.querySelectorAll('[data-terrain-tool]').forEach((btn) => {
    btn.classList.toggle('is-on', btn.dataset.terrainTool === name);
  });
  if (name === 'replay') renderReplayPanel();
  else if (name === 'profile') openProfileTool();
  else if (name === 'measure') openMeasureTool('distance');
  else if (name === 'compare') openCompareTool();
}

/** 初始化地形查看器的 DOM 与按钮绑定 */
export function setupTerrain({ container: containerEl, list = [], status, closeBtn, titleEl, subEl, info, onClose, onOpenVolcano }) {
  container = containerEl;
  statusEl = status;
  infoEl = info;
  terrainList = list;
  toolPanel = document.getElementById('terrain-tool-panel');

  const modal = document.getElementById('terrain-modal');

  const close = () => {
    stopOrbit();
    stopEruption();
    resetTools();
    // 弹窗关闭后暂停 Cesium 渲染循环，避免隐藏时仍持续占用 GPU/CPU
    if (viewer) viewer.useDefaultRenderLoop = false;
    if (modal) modal.hidden = true;
    onClose?.();
  };
  if (closeBtn) closeBtn.addEventListener('click', close);

  // 视角预设按钮
  modal?.querySelectorAll('[data-terrain-view]').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (!viewer || !currentVolcano) return;
      stopOrbit();
      const preset = TERRAIN_CONFIG.viewPresets[btn.dataset.terrainView];
      if (!preset) return;
      const summit = currentVolcano.el != null ? currentVolcano.el : 800;
      const target = Cesium.Cartesian3.fromDegrees(currentVolcano.lo, currentVolcano.la, summit + 200);
      viewer.camera.flyToBoundingSphere(new Cesium.BoundingSphere(target, preset.range), {
        offset: new Cesium.HeadingPitchRange(
          Cesium.Math.toRadians(preset.heading || 0),
          Cesium.Math.toRadians(preset.pitch),
          preset.range
        ),
        duration: 1.4
      });
    });
  });

  // 360° 环绕航拍按钮
  modal?.querySelectorAll('[data-terrain-orbit]').forEach((btn) => {
    btn.addEventListener('click', () => toggleOrbit());
  });

  // 截图保存按钮
  modal?.querySelectorAll('[data-terrain-shot]').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (!viewer || viewer.isDestroyed()) return;
      try {
        viewer.render();
        const url = viewer.scene.canvas.toDataURL('image/png');
        const a = document.createElement('a');
        a.href = url;
        a.download = `${(currentVolcano?.zh || currentVolcano?.n || 'volcano').replace(/[^\w\u4e00-\u9fa5-]/g, '_')}-terrain.png`;
        a.click();
      } catch (err) {
        console.error('截图失败：', err);
      }
    });
  });

  // 弹窗内切换上一座/下一座火山
  modal?.querySelectorAll('[data-terrain-nav]').forEach((btn) => {
    btn.addEventListener('click', () => {
      onOpenVolcano?.(btn.dataset.terrainNav);
    });
  });

  // 地形分析工具
  modal?.querySelectorAll('[data-terrain-tool]').forEach((btn) => {
    const key = btn.dataset.terrainTool;
    if (TERRAIN_CONFIG.tools[key] === false) btn.hidden = true;
    btn.addEventListener('click', () => activateTool(key));
  });
  toolPanel?.addEventListener('click', (e) => {
    if (e.target.closest('[data-replay-toggle]') && replayState) {
      replayState.playing = !replayState.playing;
      renderReplayPanel();
      return;
    }
    const modeBtn = e.target.closest('[data-measure-mode]');
    if (modeBtn) {
      openMeasureTool(modeBtn.dataset.measureMode);
      return;
    }
    const dirBtn = e.target.closest('[data-profile-dir]');
    if (dirBtn) openProfileTool(Number(dirBtn.dataset.profileDir));
  });
  toolPanel?.addEventListener('change', (e) => {
    if (e.target.matches('[data-compare-volcano]')) renderCompareCards();
  });

  let measureDown = null;
  container?.addEventListener('pointerdown', (e) => {
    if (orbitActive) stopOrbit();
    if (activeTool === 'measure') measureDown = { x: e.clientX, y: e.clientY };
  });
  container?.addEventListener('click', (e) => {
    if (activeTool !== 'measure' || !viewer || viewer.isDestroyed()) return;
    if (measureDown && Math.hypot(e.clientX - measureDown.x, e.clientY - measureDown.y) > 6) {
      measureDown = null;
      return;
    }
    measureDown = null;
    const rect = viewer.scene.canvas.getBoundingClientRect();
    addMeasurePoint(new Cesium.Cartesian2(e.clientX - rect.left, e.clientY - rect.top));
  });

  return {
    close,
    setTitle(title, sub) {
      if (titleEl) titleEl.textContent = title;
      if (subEl) subEl.textContent = sub || '';
    },
    async open(volcano) {
      if (!modal) return;
      modal.hidden = false;
      if (viewer) viewer.useDefaultRenderLoop = true;
      currentVolcano = volcano;
      stopOrbit();
      stopEruption();
      resetTools();
      setStatus('正在加载 3D 地形引擎…');

      try {
        await ensureCesium();
      } catch (err) {
        setStatus('地形引擎加载失败，请检查网络后重试。');
        console.error('Cesium 加载失败：', err);
        return;
      }

      if (!viewer) {
        try {
          viewer = new Cesium.Viewer(container, {
            animation: false,
            timeline: false,
            baseLayerPicker: false,
            geocoder: false,
            homeButton: false,
            sceneModePicker: false,
            navigationHelpButton: false,
            fullscreenButton: false,
            infoBox: false,
            selectionIndicator: false,
            baseLayer: false,
            terrainProvider: new Cesium.EllipsoidTerrainProvider(),
            contextOptions: { webgl: { alpha: true, preserveDrawingBuffer: true } }
          });
          const ctl = viewer.scene.screenSpaceCameraController;
          ctl.minimumZoomDistance = 300;
          // 右键上下拖动改变俯仰角（Google Earth 风格），左键旋转、滚轮缩放保持默认
          ctl.tiltEventTypes = [Cesium.CameraEventType.RIGHT_DRAG];
          ctl.zoomEventTypes = [Cesium.CameraEventType.MIDDLE_DRAG, Cesium.CameraEventType.WHEEL, Cesium.CameraEventType.PINCH];
          viewer.scene.globe.enableLighting = true;
          if (import.meta.env.DEV) window.__terrainViewer = viewer;
        } catch (err) {
          setStatus('无法初始化 3D 场景（浏览器可能不支持 WebGL）。');
          console.error('Cesium Viewer 初始化失败：', err);
          return;
        }

        try {
          const imagery = new Cesium.UrlTemplateImageryProvider({
            url: `${TERRAIN_CONFIG.imageryUrl}{z}/{y}/{x}`,
            credit: TERRAIN_CONFIG.imageryCredit,
            maximumLevel: 18
          });
          viewer.imageryLayers.addImageryProvider(imagery);
        } catch (err) {
          console.warn('影像底图加载失败：', err);
        }

        setStatus('正在加载地形高程…');
        try {
          let provider = null;
          if (TERRAIN_CONFIG.preferIon && TERRAIN_CONFIG.ionToken) {
            provider = await Cesium.CesiumTerrainProvider.fromIonAssetId(TERRAIN_CONFIG.ionTerrainAssetId);
          } else {
            provider = await Cesium.ArcGISTiledElevationTerrainProvider.fromUrl(TERRAIN_CONFIG.arcgisTerrainUrl);
          }
          viewer.terrainProvider = provider;
        } catch (err) {
          console.warn('地形服务加载失败，将使用平地影像底图：', err);
          setStatus('地形服务暂不可用，已显示卫星影像（无起伏）。');
        }
      }

      // 抑制右键菜单，避免右键倾斜时弹出系统菜单
      if (!container.dataset.ctxBound) {
        container.addEventListener('contextmenu', (e) => e.preventDefault());
        container.dataset.ctxBound = '1';
      }

      this.setTitle(volcano.zh || volcano.n, `${volcano.n} · ${volcano.la.toFixed(3)}°, ${volcano.lo.toFixed(3)}°`);
      renderInfo(volcano);

      if (currentMarker) viewer.entities.remove(currentMarker);
      currentMarker = viewer.entities.add({
        position: Cesium.Cartesian3.fromDegrees(volcano.lo, volcano.la),
        point: {
          pixelSize: 14,
          color: Cesium.Color.fromCssColorString('#ff6a3d'),
          outlineColor: Cesium.Color.WHITE,
          outlineWidth: 3,
          disableDepthTestDistance: Number.POSITIVE_INFINITY
        },
        label: {
          text: volcano.zh || volcano.n,
          font: '600 14px "PingFang SC", "Microsoft YaHei", sans-serif',
          style: Cesium.LabelStyle.FILL_AND_OUTLINE,
          outlineWidth: 3,
          outlineColor: Cesium.Color.fromCssColorString('#03060c'),
          fillColor: Cesium.Color.WHITE,
          pixelOffset: new Cesium.Cartesian2(0, -28),
          disableDepthTestDistance: Number.POSITIVE_INFINITY
        }
      });

      setStatus('');
      // 瞄准点放在火山口上方的烟柱中段，相机从斜上方环绕，确保山顶与喷发都在视野内
      const summit = volcano.el != null ? volcano.el : 800;
      const target = Cesium.Cartesian3.fromDegrees(
        volcano.lo,
        volcano.la,
        summit + TERRAIN_CONFIG.eruption.plumeHeight * 0.45
      );
      viewer.camera.flyToBoundingSphere(new Cesium.BoundingSphere(target, TERRAIN_CONFIG.flyRange), {
        offset: new Cesium.HeadingPitchRange(
          Cesium.Math.toRadians(25),
          Cesium.Math.toRadians(-28),
          TERRAIN_CONFIG.flyRange
        ),
        duration: 2.2
      });

      // 飞抵后播放喷发特效；期间若关闭弹窗或切换火山则取消
      if (eruptionStartTimer) clearTimeout(eruptionStartTimer);
      eruptionStartTimer = setTimeout(() => {
        eruptionStartTimer = null;
        if (modal.hidden || currentVolcano?.id !== volcano.id) return;
        startEruption(volcano);
      }, 1200);

      requestAnimationFrame(() => viewer?.resize());
    }
  };
}
