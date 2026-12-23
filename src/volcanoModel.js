/**
 * 火山体三维标本查看器 · 按需加载 Blender 生成的 GLB 模型
 * 仅在用户主动打开时初始化 WebGL 与 GLTFLoader，不增加首屏开销。
 */
import * as THREE from 'three';
import { tRock, tType } from './i18n.js';

let THREE_MOD = null;
let ctx = null;
let currentVolcano = null;
let raf = 0;
let spin = true;
let onModalClose = null;

const MORPH_LABEL = {
  strato: '成层火山 · 放射沟谷与火口',
  shield: '盾状火山 · 宽缓熔岩流',
  caldera: '破火山口 · 塌陷环与复活穹丘',
  cone: '火山渣锥',
  field: '火山场',
  maar: '低平火山口',
  dome: '熔岩穹丘'
};

async function ensureContext() {
  if (ctx) return ctx;
  const [{ OrbitControls }, { GLTFLoader }] = await Promise.all([
    import('three/examples/jsm/controls/OrbitControls.js'),
    import('three/examples/jsm/loaders/GLTFLoader.js')
  ]);
  THREE_MOD = { OrbitControls, GLTFLoader };
  const canvas = document.getElementById('model-canvas');
  const modal = document.getElementById('model-modal');
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.15;
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(38, 1, 0.01, 100);
  camera.position.set(2.25, 1.45, 2.35);
  const controls = new OrbitControls(camera, canvas);
  controls.enableDamping = true;
  controls.dampingFactor = 0.06;
  controls.minDistance = 1.2;
  controls.maxDistance = 5.5;
  controls.maxPolarAngle = Math.PI * 0.49;
  controls.target.set(0, 0.2, 0);
  controls.autoRotate = spin;
  controls.autoRotateSpeed = 0.85;
  scene.add(new THREE.AmbientLight(0x9fb4d4, 0.85));
  const key = new THREE.DirectionalLight(0xffd9b0, 2.8);
  key.position.set(3.2, 4.4, 2.4);
  scene.add(key);
  const rim = new THREE.DirectionalLight(0x5f8cff, 1.25);
  rim.position.set(-3.4, 1.8, -2.6);
  scene.add(rim);
  const fill = new THREE.DirectionalLight(0xff7040, 0.45);
  fill.position.set(0, -1, 3);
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

function loop() {
  if (!ctx || ctx.modal.hidden) { raf = 0; return; }
  ctx.controls.update();
  ctx.renderer.render(ctx.scene, ctx.camera);
  raf = requestAnimationFrame(loop);
}

export async function openVolcanoModel(v, closeCb) {
  if (!v) return;
  const modal = document.getElementById('model-modal');
  if (!modal) return;
  currentVolcano = v;
  onModalClose = closeCb || null;
  modal.hidden = false;
  const loading = document.getElementById('model-loading');
  const title = document.getElementById('model-title');
  const subtitle = document.getElementById('model-subtitle');
  const specs = document.getElementById('model-specs');
  if (title) title.textContent = v.zh || v.n || '—';
  if (subtitle) subtitle.textContent = v.zh ? v.n : '';
  if (loading) loading.hidden = false;
  if (specs) specs.innerHTML = '';
  const c = await ensureContext();
  resize();
  if (c.model) { c.scene.remove(c.model); c.model = null; }
  const url = `${import.meta.env.BASE_URL}models/volcanoes/${v.id}.glb`;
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
        ['地貌重建', MORPH_LABEL[info?.morphology] || '程序化地形'],
        ['数据来源', 'GVP 参数 · Blender 4.5 生成']
      ];
      specs.innerHTML = rows.map(([k, val]) => `<div><span>${k}</span><b>${String(val).replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[ch])}</b></div>`).join('');
    }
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
  if (raf) { cancelAnimationFrame(raf); raf = 0; }
  onModalClose?.();
  onModalClose = null;
}

export function initVolcanoModelControls() {
  document.getElementById('model-close')?.addEventListener('click', closeVolcanoModel);
  document.getElementById('model-spin')?.addEventListener('click', (e) => {
    spin = !spin;
    if (ctx) ctx.controls.autoRotate = spin;
    e.currentTarget.setAttribute('aria-pressed', String(spin));
    e.currentTarget.classList.toggle('is-on', spin);
  });
  document.getElementById('model-reset')?.addEventListener('click', () => {
    if (!ctx) return;
    ctx.camera.position.set(2.25, 1.45, 2.35);
    ctx.controls.target.set(0, 0.2, 0);
    ctx.controls.update();
  });
  const modal = document.getElementById('model-modal');
  modal?.addEventListener('click', (e) => { if (e.target === modal) closeVolcanoModel(); });
  window.addEventListener('resize', resize);
}