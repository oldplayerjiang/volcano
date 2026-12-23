/**
 * 火山体三维标本查看器 · 按需加载 Blender 生成的 GLB 模型
 * 尔塔阿雷（221080）使用博物馆级地质剖面标本：真实照片纹理 + 内外构造 + 热点标注。
 */
import * as THREE from 'three';
import { tRock, tType } from './i18n.js';
import { createSpecimenRenderer } from './specimenRenderer.js';

const SPECIMEN_ID = '221080';

const MORPH_LABEL = {
  strato: '成层火山 · 放射沟谷与火口',
  shield: '盾状火山 · 宽缓熔岩流',
  caldera: '破火山口 · 塌陷环与复活穹丘',
  cone: '火山渣锥',
  field: '火山场',
  maar: '低平火山口',
  dome: '熔岩穹丘'
};

// 尔塔阿雷标本热点（glTF Y-up 坐标，与 Blender 剖面重建对应）
const SPECIMEN_HOTSPOTS = [
  { id: 'lake', name: '长期熔岩湖', pos: [0.015, 0.30, 0.012], desc: '中央坑内熔岩湖自 1967 年起持续活动（或可追溯至 1906 年）；表面纹理直接取自 GVP 实拍照片。' },
  { id: 'summit', name: '椭圆破火山口', pos: [-0.13, 0.28, -0.06], desc: 'GVP 记录 0.7 × 1.6 km 椭圆形山顶破火山口，内含陡壁坑中坑（pit craters）。' },
  { id: 'se', name: '东南断层凹陷', pos: [0.36, 0.26, 0.20], desc: '1.8 × 3.1 km 更大凹陷，东南侧以弧形断层崖为界，平行于尔塔阿雷山链走向。' },
  { id: 'flows', name: '南缘熔岩流', pos: [-0.04, 0.15, 0.52], desc: '玄武岩熔岩流自裂隙溢出、填满火口并从南缘溢出；炽热裂纹取自实拍照片。' },
  { id: 'chamber', name: '深部岩浆房', pos: [0.0, -0.375, 0.0], desc: '教学性重建：阿法尔裂谷拉张减压熔融形成的岩浆储库，为长期熔岩湖持续供源。' },
  { id: 'conduit', name: '主火山通道', pos: [0.01, 0.02, 0.0], desc: '连接深部岩浆房与山顶熔岩湖的通道；剖切 70° 楔形后可见。' },
  { id: 'crust', name: '过渡型地壳', pos: [0.55, -0.26, -0.36], desc: 'GVP 构造背景：Rift zone / Intermediate crust (15–25 km)，剖面以多层岩石序列表现。' }
];

let ctx = null;
let currentVolcano = null;
let raf = 0;
let spin = false;
let onModalClose = null;
let isSpecimen = false;
let hotspots = [];
let activeHotspot = null;
let specimenCtx = null;

const VIEWS = {
  reset: [1.0, 0.55, -2.05],    // 默认：含天空与地层的剖面视角
  exterior: [-0.90, 1.35, 1.70], // 完整外观
  top: [0.20, 2.35, 0.15]       // 俯视火口与熔岩湖
};

function activeCamera() {
  return isSpecimen && specimenCtx ? specimenCtx.camera : ctx?.camera;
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
  renderer.toneMappingExposure = 1.28;
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(38, 1, 0.01, 100);
  camera.position.set(...VIEWS.reset);
  const controls = new OrbitControls(camera, canvas);
  controls.enableDamping = true;
  controls.dampingFactor = 0.06;
  controls.minDistance = 1.0;
  controls.maxDistance = 5.5;
  controls.maxPolarAngle = Math.PI * 0.49;
  controls.target.set(0, -0.05, 0);
  controls.autoRotate = spin;
  controls.autoRotateSpeed = 0.45;
  // 中性均匀灯光：让地质剖面层理、真实照片纹理与熔岩发光同时清晰
  scene.add(new THREE.AmbientLight(0xc8d4e8, 1.25));
  const key = new THREE.DirectionalLight(0xffe6c8, 2.1);
  key.position.set(1.2, 3.2, -1.8);
  scene.add(key);
  const rim = new THREE.DirectionalLight(0x8fa8d8, 0.45);
  rim.position.set(-2.5, 1.5, 2.0);
  scene.add(rim);
  const fill = new THREE.DirectionalLight(0xffb088, 0.6);
  fill.position.set(-1.0, -0.6, -2.2);
  scene.add(fill);
  ctx = { renderer, scene, camera, controls, loader: new GLTFLoader(), canvas, modal, model: null };
  return ctx;
}

function resize() {
  if (!ctx) return;
  const rect = ctx.canvas.parentElement.getBoundingClientRect();
  if (rect.width < 2 || rect.height < 2) return;
  ctx.renderer.setSize(rect.width, rect.height, false);
  ctx.camera.aspect = rect.width / rect.height;
  ctx.camera.updateProjectionMatrix();
}

function esc(s) {
  return String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
}

function buildHotspotDom() {
  const host = document.getElementById('model-hotspots');
  if (!host) return;
  host.innerHTML = hotspots.map((h) => `
    <button type="button" class="model-dot" data-hotspot-id="${h.id}" aria-label="${esc(h.name)}">
      <i></i><span>${esc(h.name)}</span>
    </button>`).join('');
  host.querySelectorAll('[data-hotspot-id]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const h = hotspots.find((x) => x.id === btn.dataset.hotspotId);
      if (!h) return;
      activeHotspot = h;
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
  if (!host) return;
  const cam = activeCamera();
  if (!cam) return;
  const el = isSpecimen ? document.getElementById('specimen-canvas') : ctx.canvas;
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
  if (!VIEWS[key]) return;
  const target = isSpecimen && specimenCtx ? specimenCtx : ctx;
  if (!target) return;
  target.camera.position.set(...VIEWS[key]);
  target.controls.target.set(0, -0.05, 0);
  target.controls.update();
}

export async function openVolcanoModel(v, closeCb) {
  if (!v) return;
  const modal = document.getElementById('model-modal');
  if (!modal) return;
  currentVolcano = v;
  onModalClose = closeCb || null;
  isSpecimen = String(v.id) === SPECIMEN_ID;
  hotspots = isSpecimen ? SPECIMEN_HOTSPOTS : [];
  activeHotspot = null;
  modal.hidden = false;
  const loading = document.getElementById('model-loading');
  const title = document.getElementById('model-title');
  const subtitle = document.getElementById('model-subtitle');
  const specs = document.getElementById('model-specs');
  const note = document.getElementById('model-note');
  const spots = document.getElementById('model-hotspots');
  if (title) title.textContent = v.zh || v.n || '—';
  if (subtitle) subtitle.textContent = v.zh ? v.n : '';
  if (loading) { loading.hidden = false; loading.textContent = '正在载入火山体模型…'; }
  if (note) note.hidden = true;
  if (spots) spots.innerHTML = '';
  document.getElementById('model-view-cut')?.toggleAttribute('hidden', !isSpecimen);
  document.getElementById('model-view-top')?.toggleAttribute('hidden', !isSpecimen);
  if (specs) specs.innerHTML = '';
  const basicCanvas = document.getElementById('model-canvas');
  const specCanvas = document.getElementById('specimen-canvas');
  if (isSpecimen) {
    basicCanvas.hidden = true;
    specCanvas.hidden = false;
    if (loading) { loading.hidden = false; loading.textContent = '正在合成写实火山标本…'; }
    if (!specimenCtx) specimenCtx = await createSpecimenRenderer(specCanvas);
    else specimenCtx.start();
    if (currentVolcano?.id !== v.id || modal.hidden) { specimenCtx.stop(); return; }
    specimenCtx.controls.autoRotate = spin;
    setView('reset');
    if (specs) {
      const elev = typeof v.el === 'number' ? `${v.el > 0 ? '+' : ''}${v.el} m` : '—';
      specs.innerHTML = [
        ['真实海拔', elev], ['火山类型', tType(v.t)], ['主要岩石', tRock(v.rock)],
        ['地貌重建', '50 km 盾状 · 椭圆破火山口 · 10 层内部剖面'],
        ['写实管线', 'PBR 微表面 · 顶点 AO · 实景环境 · 动态熔岩']
      ].map(([k, val]) => `<div><span>${k}</span><b>${esc(val)}</b></div>`).join('');
    }
    buildHotspotDom();
    if (loading) loading.hidden = true;
    if (!raf) loop();
    return;
  }
  specCanvas.hidden = true;
  basicCanvas.hidden = false;
  if (specimenCtx) specimenCtx.stop();
  const c = await ensureContext();
  setView('reset');
  resize();
  if (c.model) { c.scene.remove(c.model); c.model = null; }
  const rel = isSpecimen ? 'models/specimens/erta-ale.glb' : `models/volcanoes/${v.id}.glb`;
  const url = `${import.meta.env.BASE_URL}${rel}`;
  try {
    const gltf = await c.loader.loadAsync(url);
    if (currentVolcano?.id !== v.id || modal.hidden) return;
    c.model = gltf.scene;
    c.scene.add(c.model);
    const m = await fetch(`${import.meta.env.BASE_URL}models/volcanoes/manifest.json`).then((r) => r.json()).catch(() => null);
    const info = m?.models?.find((x) => x.id === String(v.id));
    if (specs) {
      const elev = typeof v.el === 'number' ? `${v.el > 0 ? '+' : ''}${v.el} m` : '—';
      const rows = [
        ['真实海拔', elev],
        ['火山类型', tType(v.t)],
        ['主要岩石', tRock(v.rock)],
        ['地貌重建', isSpecimen ? '50 km 盾状 · 椭圆破火山口 · 内部剖面' : (MORPH_LABEL[info?.morphology] || '程序化地形')],
        ['材料来源', isSpecimen ? 'GVP 实拍照片 + 阿法尔卫星影像 + Blender 4.5' : 'GVP 参数 · Blender 4.5 生成']
      ];
      specs.innerHTML = rows.map(([k, val]) => `<div><span>${k}</span><b>${esc(val)}</b></div>`).join('');
    }
    if (isSpecimen) buildHotspotDom();
    if (loading) loading.hidden = true;
    if (!raf) loop();
  } catch (err) {
    if (loading) loading.textContent = '该火山暂未收录 3D 标本模型';
    console.warn('模型加载失败：', url, err);
  }
}

export function closeVolcanoModel() {
  const modal = document.getElementById('model-modal');
  if (modal) modal.hidden = true;
  currentVolcano = null;
  isSpecimen = false;
  specimenCtx?.stop();
  if (raf) { cancelAnimationFrame(raf); raf = 0; }
  onModalClose?.();
  onModalClose = null;
}

export function initVolcanoModelControls() {
  document.getElementById('model-close')?.addEventListener('click', closeVolcanoModel);
  document.getElementById('model-spin')?.addEventListener('click', (e) => {
    spin = !spin;
    if (ctx) ctx.controls.autoRotate = spin;
    if (specimenCtx) specimenCtx.controls.autoRotate = spin;
    e.currentTarget.setAttribute('aria-pressed', String(spin));
    e.currentTarget.classList.toggle('is-on', spin);
  });
  document.getElementById('model-reset')?.addEventListener('click', () => setView('reset'));
  document.getElementById('model-view-cut')?.addEventListener('click', () => setView('exterior'));
  document.getElementById('model-view-top')?.addEventListener('click', () => setView('top'));
  const modal = document.getElementById('model-modal');
  modal?.addEventListener('click', (e) => { if (e.target === modal) closeVolcanoModel(); });
  window.addEventListener('resize', resize);
}