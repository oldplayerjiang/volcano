/**
 * 火山体三维标本查看器
 * 尔塔阿雷（221080）提供「完整外观 / 解剖剖面」两种写实渲染模式。
 */
import * as THREE from 'three';
import { tRock, tType } from './i18n.js';
import { createSpecimenRenderer, isSpecimenId, SPECIMENS } from './specimenRenderer.js';

const MORPH_LABEL = {
  strato: '成层火山 · 放射沟谷与火口',
  shield: '盾状火山 · 宽缓熔岩流',
  caldera: '破火山口 · 塌陷环与复活穹丘',
  cone: '火山渣锥',
  field: '火山场',
  maar: '低平火山口',
  dome: '熔岩穹丘'
};

const SPECIMEN_HOTSPOTS = {
  '221080': [
  { id: 'lake', name: '长期熔岩湖', pos: [0.015, 0.30, 0.012], cutOnly: false, desc: '中央坑内熔岩湖自 1967 年起持续活动（或可追溯至 1906 年）；表面纹理直接取自 GVP 实拍照片。' },
  { id: 'summit', name: '椭圆破火山口', pos: [-0.13, 0.28, -0.06], cutOnly: false, desc: 'GVP 记录 0.7 × 1.6 km 椭圆形山顶破火山口，内含陡壁坑中坑（pit craters）。' },
  { id: 'se', name: '东南断层凹陷', pos: [0.36, 0.26, 0.20], cutOnly: false, desc: '1.8 × 3.1 km 更大凹陷，东南侧以弧形断层崖为界，平行于尔塔阿雷山链走向。' },
  { id: 'flows', name: '南缘熔岩流', pos: [-0.04, 0.15, 0.52], cutOnly: false, desc: '玄武岩熔岩流自裂隙溢出、填满火口并从南缘溢出；炽热裂纹取自实拍照片。' },
  { id: 'chamber', name: '深部岩浆房', pos: [0.0, -0.375, 0.0], cutOnly: true, desc: '教学性重建：阿法尔裂谷拉张减压熔融形成的岩浆储库，为长期熔岩湖持续供源。' },
  { id: 'conduit', name: '主火山通道', pos: [0.01, 0.02, 0.0], cutOnly: true, desc: '连接深部岩浆房与山顶熔岩湖的通道；剖切 70° 楔形后可见。' },
  { id: 'crust', name: '过渡型地壳', pos: [0.55, -0.26, -0.36], cutOnly: true, desc: 'GVP 构造背景：Rift zone / Intermediate crust (15–25 km)，剖面以多层岩石序列表现。' }
  ]
};

const VIEWS = {
  full: [0.72, 0.40, -1.48],
  cut: [1.0, 0.55, -2.05],
  exterior: [-0.90, 1.35, 1.70],
  top: [0.20, 2.35, 0.15]
};

let ctx = null;
let specimen = null;
let specimenKey = '';
let currentVolcano = null;
let raf = 0;
let spin = false;
let onModalClose = null;
let isSpecimen = false;
let specimenMode = 'full';
let hotspots = [];
let activeHotspot = null;
let presetIdx = 0;
const PRESET_ORDER = ['horizon', 'crater', 'aerial', 'standard'];
const PRESET_LABEL = { horizon: '地平线', crater: '火口特写', aerial: '航拍', standard: '标准' };

function activeSpecimen() {
  return specimen;
}
function activeCamera() {
  if (isSpecimen) return specimen?.camera;
  return ctx?.camera;
}
function activeCanvas() {
  if (isSpecimen) return document.getElementById('specimen-canvas');
  return document.getElementById('model-canvas');
}

function disposeModel(root) {
  root.traverse((o) => {
    o.geometry?.dispose();
    const mats = Array.isArray(o.material) ? o.material : [o.material];
    for (const m of mats) {
      if (!m) continue;
      for (const v of Object.values(m)) if (v?.isTexture) v.dispose();
      m.dispose();
    }
  });
}

async function ensureContext() {
  if (ctx) return ctx;
  const [{ OrbitControls }, { GLTFLoader }] = await Promise.all([
    import('three/examples/jsm/controls/OrbitControls.js'),
    import('three/examples/jsm/loaders/GLTFLoader.js')
  ]);
  const canvas = document.getElementById('model-canvas');
  const modal = document.getElementById('model-modal');
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.15;
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(36, 1, 0.01, 100);
  camera.position.set(...VIEWS.exterior);
  const controls = new OrbitControls(camera, canvas);
  controls.enableDamping = true; controls.dampingFactor = 0.06;
  controls.minDistance = 1.0; controls.maxDistance = 5.0;
  controls.maxPolarAngle = Math.PI * 0.49;
  controls.target.set(0, -0.04, 0);
  controls.autoRotate = spin; controls.autoRotateSpeed = 0.45;
  scene.add(new THREE.AmbientLight(0xc8d4e8, 1.25));
  const key = new THREE.DirectionalLight(0xffe6c8, 2.1); key.position.set(1.2, 3.2, -1.8); scene.add(key);
  const rim = new THREE.DirectionalLight(0x8fa8d8, 0.45); rim.position.set(-2.5, 1.5, 2.0); scene.add(rim);
  ctx = { renderer, scene, camera, controls, loader: new GLTFLoader(), canvas, modal, model: null };
  return ctx;
}

function resize() {
  const dialog = document.getElementById('model-modal')?.querySelector('.model-dialog');
  const inst = isSpecimen ? activeSpecimen() : ctx;
  if (!dialog || !inst?.renderer) return;
  const w = dialog.clientWidth, h = dialog.clientHeight;
  if (w < 2 || h < 2) return;
  inst.renderer.setSize(w, h, false);
  if (inst.camera) { inst.camera.aspect = w / h; inst.camera.updateProjectionMatrix(); }
}

function esc(s) {
  return String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
}

function buildHotspotDom() {
  const host = document.getElementById('model-hotspots');
  if (!host) return;
  const list = hotspots.filter((h) => !h.cutOnly || specimenMode === 'cut');
  host.innerHTML = list.map((h) => `
    <button type="button" class="model-dot" data-hotspot-id="${h.id}" aria-label="${esc(h.name)}">
      <i></i><span>${esc(h.name)}</span>
    </button>`).join('');
  host.querySelectorAll('[data-hotspot-id]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const h = hotspots.find((x) => x.id === btn.dataset.hotspotId);
      if (!h) return;
      activeHotspot = h;
      host.querySelectorAll('.model-dot').forEach((b) => b.classList.toggle('is-active', b === btn));
      const note = document.getElementById('model-note');
      if (note) {
        note.hidden = false;
        note.innerHTML = `<b>${esc(h.name)}</b><span>${esc(h.desc)}</span><button type="button" id="model-note-close" aria-label="关闭说明">×</button>`;
        document.getElementById('model-note-close')?.addEventListener('click', () => { note.hidden = true; activeHotspot = null; });
      }
    });
  });
}

function updateHotspots() {
  if (!isSpecimen) return;
  const host = document.getElementById('model-hotspots');
  const cam = activeCamera();
  const el = activeCanvas();
  if (!host || !cam || !el) return;
  const rect = el.getBoundingClientRect();
  const v = new THREE.Vector3();
  for (const h of hotspots) {
    const btn = host.querySelector(`[data-hotspot-id="${h.id}"]`);
    if (!btn) continue;
    v.set(...h.pos).project(cam);
    const x = (v.x * 0.5 + 0.5) * rect.width;
    const y = (-v.y * 0.5 + 0.5) * rect.height;
    const visible = v.z > -1 && v.z < 1 && x > 30 && x < rect.width - 30 && y > 70 && y < rect.height - 90;
    btn.hidden = !visible;
    btn.style.transform = `translate(${x}px, ${y}px)`;
    btn.classList.toggle('is-active', activeHotspot?.id === h.id);
  }
}

function loop() {
  const modal = document.getElementById('model-modal');
  if (modal.hidden || (!isSpecimen && !ctx)) { raf = 0; return; }
  if (ctx && !document.getElementById('model-canvas').hidden) {
    ctx.controls.update();
    ctx.renderer.render(ctx.scene, ctx.camera);
  }
  if (isSpecimen) updateHotspots();
  raf = requestAnimationFrame(loop);
}

function setView(key) {
  const target = isSpecimen ? activeSpecimen() : ctx;
  if (!target || !VIEWS[key]) return;
  if (isSpecimen && key === 'reset') { target.setPreset('standard'); return; }
  const pos = key === 'reset' ? VIEWS.exterior : VIEWS[key];
  target.camera.position.set(...pos);
  target.controls.target.set(0, -0.04, 0);
  target.controls.update();
}

function fillSpecs(v, specs) {
  if (!specs) return;
  const elev = typeof v.el === 'number' ? `${v.el > 0 ? '+' : ''}${v.el} m` : '—';
  const spec = isSpecimen ? SPECIMENS[String(v.id)] : null;
  const rows = [
    ['真实海拔', elev], ['火山类型', tType(v.t)], ['主要岩石', tRock(v.rock)],
    ['形态重建', spec?.morphology || (MORPH_LABEL[specimenInfo?.morphology] || '程序化地形')],
    ['渲染管线', spec?.pipeline || 'GVP 参数 · Blender 4.5 生成']
  ];
  specs.innerHTML = rows.map(([k, val]) => `<div><span>${k}</span><b>${esc(val)}</b></div>`).join('');
}
let specimenInfo = null;

async function showSpecimen(v, loading) {
  const basic = document.getElementById('model-canvas');
  const canvas = document.getElementById('specimen-canvas');
  basic.hidden = true;
  canvas.hidden = false;
  if (loading) { loading.hidden = false; loading.textContent = '正在合成写实火山场景…'; }
  if (!specimen) specimen = createSpecimenRenderer(canvas);
  const key = `${v.id}:${specimenMode}`;
  if (specimenKey !== key) {
    const built = await specimen.load(String(v.id), specimenMode);
    if (!built || currentVolcano?.id !== v.id || document.getElementById('model-modal').hidden) {
      specimen.stop(); return;
    }
    specimenKey = key;
  } else specimen.start();
  specimen.controls.autoRotate = spin;
  setView('reset');
  fillSpecs(v, document.getElementById('model-specs'));
  buildHotspotDom();
  document.getElementById('model-note').hidden = true;
  presetIdx = 0;
  const vbtn = document.getElementById('model-view-top');
  if (vbtn) vbtn.textContent = '视角：地平线';
  document.getElementById('model-toggle-cut')?.toggleAttribute('hidden', false);
  document.getElementById('model-view-cut')?.toggleAttribute('hidden', specimenMode !== 'cut');
  document.getElementById('model-view-top')?.toggleAttribute('hidden', false);
  if (loading) loading.hidden = true;
  if (!raf) loop();
}

export async function openVolcanoModel(v, closeCb) {
  if (!v) return;
  const modal = document.getElementById('model-modal');
  if (!modal) return;
  currentVolcano = v;
  onModalClose = closeCb || null;
  isSpecimen = isSpecimenId(v.id);
  hotspots = isSpecimen ? (SPECIMEN_HOTSPOTS[String(v.id)] || []) : [];
  specimenMode = 'full';
  activeHotspot = null;
  modal.hidden = false;
  const loading = document.getElementById('model-loading');
  const title = document.getElementById('model-title');
  const subtitle = document.getElementById('model-subtitle');
  if (title) title.textContent = v.zh || v.n || '—';
  if (subtitle) subtitle.textContent = v.zh ? v.n : '';
  if (isSpecimen) {
    specimenInfo = null;
    await showSpecimen(v, loading);
    return;
  }
  hotspots = [];
  specimen?.clear(); specimen?.stop(); specimenKey = '';
  document.getElementById('specimen-canvas').hidden = true;
  document.getElementById('model-canvas').hidden = false;
  document.getElementById('model-toggle-cut')?.toggleAttribute('hidden', true);
  document.getElementById('model-view-cut')?.toggleAttribute('hidden', true);
  document.getElementById('model-view-top')?.toggleAttribute('hidden', true);
  if (loading) { loading.hidden = false; loading.textContent = '正在载入火山体模型…'; }
  document.getElementById('model-hotspots').innerHTML = '';
  document.getElementById('model-note').hidden = true;
  const c = await ensureContext();
  c.camera.position.set(...VIEWS.exterior); c.controls.update();
  if (c.model) { c.scene.remove(c.model); disposeModel(c.model); c.model = null; }
  try {
    const gltf = await c.loader.loadAsync(`${import.meta.env.BASE_URL}models/volcanoes/${v.id}.glb`);
    if (currentVolcano?.id !== v.id || modal.hidden) return;
    c.model = gltf.scene; c.scene.add(c.model);
    const m = await fetch(`${import.meta.env.BASE_URL}models/volcanoes/manifest.json`).then((r) => r.json()).catch(() => null);
    specimenInfo = m?.models?.find((x) => x.id === String(v.id));
    fillSpecs(v, document.getElementById('model-specs'));
    if (loading) loading.hidden = true;
    if (!raf) loop();
  } catch (err) {
    if (loading) loading.textContent = '该火山暂未收录 3D 标本模型';
    console.warn('模型加载失败：', err);
  }
}

export function closeVolcanoModel() {
  const modal = document.getElementById('model-modal');
  if (modal) modal.hidden = true;
  currentVolcano = null;
  isSpecimen = false;
  specimen?.clear(); specimen?.stop(); specimenKey = '';
  if (raf) { cancelAnimationFrame(raf); raf = 0; }
  onModalClose?.();
  onModalClose = null;
}

export function initVolcanoModelControls() {
  document.getElementById('model-close')?.addEventListener('click', closeVolcanoModel);
  document.getElementById('model-spin')?.addEventListener('click', (e) => {
    spin = !spin;
    if (ctx) ctx.controls.autoRotate = spin;
    if (specimen) specimen.controls.autoRotate = spin;
    e.currentTarget.setAttribute('aria-pressed', String(spin));
    e.currentTarget.classList.toggle('is-on', spin);
  });
  document.getElementById('model-reset')?.addEventListener('click', () => setView('reset'));
  document.getElementById('model-view-cut')?.addEventListener('click', () => setView('exterior'));
  document.getElementById('model-view-top')?.addEventListener('click', () => {
    if (!isSpecimen) return;
    const inst = activeSpecimen();
    if (!inst?.presets) return;
    presetIdx = (presetIdx + 1) % PRESET_ORDER.length;
    const key = PRESET_ORDER[presetIdx];
    inst.setPreset(key);
    const btn = document.getElementById('model-view-top');
    if (btn) btn.textContent = `视角：${PRESET_LABEL[key]}`;
  });
  document.getElementById('model-toggle-cut')?.addEventListener('click', () => {
    if (currentVolcano) {
      specimenMode = specimenMode === 'full' ? 'cut' : 'full';
      activeHotspot = null;
      showSpecimen(currentVolcano, document.getElementById('model-loading'));
    }
  });
  const modal = document.getElementById('model-modal');
  modal?.addEventListener('click', (e) => { if (e.target === modal) closeVolcanoModel(); });
}