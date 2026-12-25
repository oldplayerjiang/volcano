import * as THREE from 'three';
import { latLonToVector3 } from './globe.js';
import { activityClass } from './i18n.js';
import { getWindBelt } from './geophysics.js';
import { CUTAWAY_GLSL_PARS } from './planetaryCutaway.js';

const MARKER_RADIUS = 1.004;
const CLASS_SIZE = { recent: 11.2, c20: 9.6, historic: 8.5, holocene: 7.5 };
const EVIDENCE_STYLE = {
  'Eruption Observed': { color: '#ff3d2e', size: 10.6 },
  'Eruption Dated': { color: '#ff8a1f', size: 9.6 },
  'Evidence Credible': { color: '#ffc83d', size: 8.8 },
  'Evidence Uncertain': { color: '#93a1b5', size: 7.5 },
  'Unrest / Holocene': { color: '#4de1ff', size: 8.2 }
};
const TYPE_STYLE = [
  { test: /Stratovolcano/i, color: '#ff6a3d' },
  { test: /Shield/i, color: '#4da6ff' },
  { test: /Caldera/i, color: '#ffc83d' },
  { test: /Volcanic field/i, color: '#7ef2c2' },
  { test: /Lava dome|cone|Maar|Crater|Fissure/i, color: '#c9a7ff' }
];

const typeColor = (type) => TYPE_STYLE.find((g) => g.test.test(type || ''))?.color || '#93a1b5';

const _pickVec = new THREE.Vector3();
const _screenVec = new THREE.Vector3();
const _tipVec = new THREE.Vector3();

const MARKER_VERTEX = /* glsl */ `
  ${CUTAWAY_GLSL_PARS}
  attribute vec3 aColor;
  attribute float aSize;
  attribute float aVisible;
  attribute float aPulse;
  uniform float uScale;
  uniform float uPixelRatio;
  uniform float uTime;
  uniform float uHeatMode;
  varying vec3 vColor;
  varying float vAlpha;
  varying float vHeat;
  void main() {
    vec4 world = modelMatrix * vec4(position, 1.0);
    vec3 n = normalize(world.xyz);
    vec3 v = normalize(cameraPosition - world.xyz);
    float facing = smoothstep(0.01, 0.2, dot(n, v));
    float clipped = isInsideCutawayWedge(n) ? 0.0 : 1.0;
    float breath = aPulse > 0.5 ? (1.0 + 0.14 * sin(uTime * 3.2 + position.x * 19.0 + position.z * 17.0)) : 1.0;
    vAlpha = facing * aVisible * clipped;
    vColor = aColor;
    vHeat = uHeatMode;
    gl_Position = projectionMatrix * viewMatrix * world;
    float heatBoost = mix(1.0, 3.6, uHeatMode);
    gl_PointSize = aSize * uScale * breath * heatBoost * uPixelRatio;
    if (vAlpha <= 0.001) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
  }
`;

const MARKER_FRAGMENT = /* glsl */ `
  varying vec3 vColor;
  varying float vAlpha;
  varying float vHeat;
  void main() {
    float d = length(gl_PointCoord - 0.5) * 2.0;
    if (vHeat > 0.5) {
      float falloff = exp(-d * d * 3.1) * (1.0 - smoothstep(0.75, 1.0, d));
      float a = falloff * 0.34 * vAlpha;
      if (a < 0.004) discard;
      vec3 hot = mix(vColor, vec3(1.0, 0.92, 0.72), falloff * 0.45);
      gl_FragColor = vec4(hot, a);
    } else {
      float disc = 1.0 - smoothstep(0.48, 0.68, d);
      float glow = (1.0 - smoothstep(0.0, 1.0, d)) * 0.52;
      vec3 col = mix(vColor, vec3(1.0, 0.97, 0.9), (1.0 - smoothstep(0.0, 0.36, d)) * 0.55);
      float a = max(disc, glow) * vAlpha;
      if (a < 0.01) discard;
      gl_FragColor = vec4(col, a);
    }
    #include <colorspace_fragment>
  }
`;

const SPIKE_VERTEX = /* glsl */ `
  ${CUTAWAY_GLSL_PARS}
  attribute vec3 aColor;
  attribute float aVisible;
  attribute float aTip;
  attribute float aPhase;
  uniform float uDeploy;
  uniform float uTime;
  varying vec3 vColor;
  varying float vTip;
  varying float vAlpha;
  varying float vWave;
  void main() {
    // 顶点原始坐标已是球心向外的基座与顶端，按 uDeploy 从基座插值生长
    vec3 basePos = normalize(position) * 1.002;
    vec3 targetPos = mix(basePos, position, uDeploy);
    vec4 world = modelMatrix * vec4(targetPos, 1.0);
    vec3 n = normalize(basePos);
    vec3 v = normalize(cameraPosition - world.xyz);
    float clipped = isInsideCutawayWedge(n) ? 0.0 : 1.0;
    vAlpha = smoothstep(-0.08, 0.16, dot(n, v)) * aVisible * clipped * smoothstep(0.01, 0.15, uDeploy);
    vColor = aColor;
    vTip = aTip;
    vWave = 0.5 + 0.5 * sin(uTime * 2.8 - aTip * 3.4 + aPhase);
    gl_Position = projectionMatrix * viewMatrix * world;
    if (vAlpha <= 0.001) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
  }
`;

const SPIKE_FRAGMENT = /* glsl */ `
  varying vec3 vColor;
  varying float vTip;
  varying float vAlpha;
  varying float vWave;
  void main() {
    vec3 baseDark = vColor * 0.35;
    vec3 summitHot = mix(vColor, vec3(1.0, 0.96, 0.86), 0.62);
    vec3 col = mix(baseDark, summitHot, pow(vTip, 1.15));
    col += vec3(1.0, 0.72, 0.42) * pow(vTip, 2.4) * vWave * 0.35;
    float alpha = mix(0.28, 0.95, vTip) * vAlpha;
    if (alpha < 0.01) discard;
    gl_FragColor = vec4(col, alpha);
    #include <colorspace_fragment>
  }
`;

const RING_VERTEX = /* glsl */ `
  uniform float uSize;
  uniform float uPixelRatio;
  varying float vAlpha;
  void main() {
    vec4 world = modelMatrix * vec4(position, 1.0);
    vec3 n = normalize(world.xyz);
    vec3 v = normalize(cameraPosition - world.xyz);
    vAlpha = smoothstep(0.02, 0.2, dot(n, v));
    gl_Position = projectionMatrix * viewMatrix * world;
    gl_PointSize = uSize * uPixelRatio;
    if (vAlpha <= 0.001) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
  }
`;

const RING_FRAGMENT = /* glsl */ `
  uniform vec3 uColor;
  uniform float uOpacity;
  uniform float uInner;
  varying float vAlpha;
  void main() {
    float d = length(gl_PointCoord - 0.5) * 2.0;
    float ring = smoothstep(uInner - 0.08, uInner, d) * (1.0 - smoothstep(0.88, 0.98, d));
    float fill = (1.0 - smoothstep(0.0, uInner, d)) * 0.18;
    float a = max(ring, fill) * vAlpha * uOpacity;
    if (a < 0.01) discard;
    gl_FragColor = vec4(uColor, a);
    #include <colorspace_fragment>
  }
`;

const PLUME_VERTEX = /* glsl */ `
  attribute vec3 aColor;
  attribute float aSize;
  attribute float aAlpha;
  uniform float uProj;
  varying vec3 vColor;
  varying float vAlpha;
  void main() {
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * mv;
    gl_PointSize = aSize * uProj / max(-mv.z, 0.05);
    vColor = aColor;
    vAlpha = aAlpha;
  }
`;

const PLUME_FRAGMENT = /* glsl */ `
  varying vec3 vColor;
  varying float vAlpha;
  void main() {
    float d = length(gl_PointCoord - 0.5) * 2.0;
    float a = (1.0 - smoothstep(0.05, 1.0, d)) * vAlpha;
    if (a < 0.004) discard;
    gl_FragColor = vec4(vColor, a);
    #include <colorspace_fragment>
  }
`;

function createRing(size) {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(3), 3));
  const material = new THREE.ShaderMaterial({
    uniforms: {
      uSize: { value: size },
      uPixelRatio: { value: 1 },
      uColor: { value: new THREE.Color(0xffffff) },
      uOpacity: { value: 1 },
      uInner: { value: 0.68 }
    },
    vertexShader: RING_VERTEX,
    fragmentShader: RING_FRAGMENT,
    transparent: true,
    depthTest: false,
    depthWrite: false
  });
  const points = new THREE.Points(geometry, material);
  points.frustumCulled = false;
  points.visible = false;
  points.renderOrder = 5;
  return points;
}

export class VolcanoLayer {
  /**
   * @param {import('./globe.js').Globe} globe
   * @param {Array<object>} list 火山基础数据
   */
  constructor(globe, list) {
    this.globe = globe;
    this.list = list;
    const n = list.length;

    this.positions = list.map((v) => latLonToVector3(v.la, v.lo, MARKER_RADIUS));
    this.spikeHeights = list.map((v) => {
      const el = typeof v.el === 'number' ? v.el : 600;
      if (el < 0) return 0.018 + Math.min(0.045, Math.abs(el) / 90000);
      return 0.022 + Math.pow(Math.min(6900, Math.max(80, el)) / 6900, 0.85) * 0.145;
    });
    this.visible = new Uint8Array(n).fill(1);
    this.visibleCount = n;
    this.onVisibilityChange = null;

    const pos = new Float32Array(n * 3);
    const col = new Float32Array(n * 3);
    const size = new Float32Array(n);
    const vis = new Float32Array(n).fill(1);
    const pulse = new Float32Array(n);
    const color = new THREE.Color();
    this.classes = new Array(n);

    list.forEach((v, i) => {
      const p = this.positions[i];
      pos[i * 3] = p.x;
      pos[i * 3 + 1] = p.y;
      pos[i * 3 + 2] = p.z;
      const cls = activityClass(v.y);
      this.classes[i] = cls;
      color.set(cls.color);
      col[i * 3] = color.r;
      col[i * 3 + 1] = color.g;
      col[i * 3 + 2] = color.b;
      size[i] = CLASS_SIZE[cls.key] ?? 8;
      pulse[i] = cls.key === 'recent' ? 1 : 0;
    });
    this.baseColors = col.slice();
    this._encoding = 'activity';
    this._layerMode = 'all';
    this._visualStyle = 'markers'; // 'markers' | 'spikes' | 'heatmap'
    this._spikeDeploy = 0;
    this._spikeTarget = 0;
    this._highlightYear = null;
    this._highlightIndex = -1;

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geometry.setAttribute('aColor', new THREE.BufferAttribute(col, 3));
    geometry.setAttribute('aSize', new THREE.BufferAttribute(size, 1));
    geometry.setAttribute('aVisible', new THREE.BufferAttribute(vis, 1));
    geometry.setAttribute('aPulse', new THREE.BufferAttribute(pulse, 1));
    this.material = new THREE.ShaderMaterial({
      uniforms: {
        ...(globe.cutaway?.sharedUniforms || {}),
        uScale: { value: 1 },
        uPixelRatio: { value: globe.renderer.getPixelRatio() },
        uTime: { value: 0 },
        uHeatMode: { value: 0 }
      },
      vertexShader: MARKER_VERTEX,
      fragmentShader: MARKER_FRAGMENT,
      transparent: true,
      depthTest: false,
      depthWrite: false
    });
    this.points = new THREE.Points(geometry, this.material);
    this.points.frustumCulled = false;
    this.points.renderOrder = 4;
    globe.scene.add(this.points);

    this._buildSpikes(col);

    this.hoverIndex = -1;
    this.selectedIndex = -1;

    this.hoverRing = createRing(30);
    this.hoverRing.material.uniforms.uInner.value = 0.72;
    globe.scene.add(this.hoverRing);

    this.selectRing = createRing(34);
    this.selectRing.material.uniforms.uColor.value.set(0xffffff);
    globe.scene.add(this.selectRing);

    this.pingRing = createRing(60);
    this.pingRing.material.uniforms.uColor.value.set(0xffb37a);
    this.pingRing.material.uniforms.uInner.value = 0.82;
    globe.scene.add(this.pingRing);
    this._rings = [this.hoverRing, this.selectRing, this.pingRing];

    this._buildPlume();
  }

  /** 构建 1209 座火山的三棱锥海拔岩浆光柱（单次 DrawCall 批量网格） */
  _buildSpikes(initialColors) {
    const n = this.list.length;
    // 每座火山一个三棱锥：基座 3 顶点 + 峰顶 1 顶点 = 4 顶点，3 个侧面 = 9 个索引
    const vertsPerSpike = 4;
    const idxPerSpike = 9;
    const positions = new Float32Array(n * vertsPerSpike * 3);
    const colors = new Float32Array(n * vertsPerSpike * 3);
    const visibles = new Float32Array(n * vertsPerSpike).fill(1);
    const tips = new Float32Array(n * vertsPerSpike);
    const phases = new Float32Array(n * vertsPerSpike);
    const indices = new Uint32Array(n * idxPerSpike);

    const normal = new THREE.Vector3();
    const u = new THREE.Vector3();
    const w = new THREE.Vector3();
    const vtx = new THREE.Vector3();
    const baseRadius = 0.0034;

    for (let i = 0; i < n; i++) {
      normal.copy(this.positions[i]).normalize();
      u.set(0, 1, 0).cross(normal);
      if (u.lengthSq() < 1e-5) u.set(1, 0, 0).cross(normal);
      u.normalize();
      w.copy(normal).cross(u).normalize();

      const h = this.spikeHeights[i];
      const phase = (i * 1.618) % (Math.PI * 2);
      const baseV = i * 4;

      for (let k = 0; k < 3; k++) {
        const ang = (k * Math.PI * 2) / 3;
        vtx
          .copy(normal)
          .multiplyScalar(1.002)
          .addScaledVector(u, Math.cos(ang) * baseRadius)
          .addScaledVector(w, Math.sin(ang) * baseRadius);
        const vi = (baseV + k) * 3;
        positions[vi] = vtx.x;
        positions[vi + 1] = vtx.y;
        positions[vi + 2] = vtx.z;
        tips[baseV + k] = 0;
        phases[baseV + k] = phase;
      }

      // 峰顶
      vtx.copy(normal).multiplyScalar(1.002 + h);
      const ti = (baseV + 3) * 3;
      positions[ti] = vtx.x;
      positions[ti + 1] = vtx.y;
      positions[ti + 2] = vtx.z;
      tips[baseV + 3] = 1;
      phases[baseV + 3] = phase;

      const r = initialColors[i * 3];
      const g = initialColors[i * 3 + 1];
      const b = initialColors[i * 3 + 2];
      // 海底火山在光柱模式下使用深海电光青以便一眼辨识
      const isSubmarine = typeof this.list[i].el === 'number' && this.list[i].el < 0;
      for (let k = 0; k < 4; k++) {
        const ci = (baseV + k) * 3;
        colors[ci] = isSubmarine ? 0.22 : r;
        colors[ci + 1] = isSubmarine ? 0.85 : g;
        colors[ci + 2] = isSubmarine ? 1.0 : b;
      }

      const bi = i * 9;
      indices[bi] = baseV + 0;
      indices[bi + 1] = baseV + 1;
      indices[bi + 2] = baseV + 3;
      indices[bi + 3] = baseV + 1;
      indices[bi + 4] = baseV + 2;
      indices[bi + 5] = baseV + 3;
      indices[bi + 6] = baseV + 2;
      indices[bi + 7] = baseV + 0;
      indices[bi + 8] = baseV + 3;
    }

    const geometry = new THREE.BufferGeometry();
    geometry.setIndex(new THREE.BufferAttribute(indices, 1));
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute('aColor', new THREE.BufferAttribute(colors, 3));
    geometry.setAttribute('aVisible', new THREE.BufferAttribute(visibles, 1));
    geometry.setAttribute('aTip', new THREE.BufferAttribute(tips, 1));
    geometry.setAttribute('aPhase', new THREE.BufferAttribute(phases, 1));

    this.spikeMaterial = new THREE.ShaderMaterial({
      uniforms: {
        ...(this.globe.cutaway?.sharedUniforms || {}),
        uDeploy: { value: 0 },
        uTime: { value: 0 }
      },
      vertexShader: SPIKE_VERTEX,
      fragmentShader: SPIKE_FRAGMENT,
      transparent: true,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false
    });

    this.spikes = new THREE.Mesh(geometry, this.spikeMaterial);
    this.spikes.frustumCulled = false;
    this.spikes.visible = false;
    this.spikes.renderOrder = 4;
    this.globe.scene.add(this.spikes);
  }

  /** 切换三维形态：'markers'（星火标点） | 'spikes'（3D 海拔光柱） | 'heatmap'（火环热力场） */
  setVisualStyle(style) {
    this._visualStyle = style || 'markers';
    const isHeat = this._visualStyle === 'heatmap';
    const isSpikes = this._visualStyle === 'spikes';

    this.material.uniforms.uHeatMode.value = isHeat ? 1.0 : 0.0;
    this.material.blending = isHeat ? THREE.AdditiveBlending : THREE.NormalBlending;
    this.material.needsUpdate = true;

    this._spikeTarget = isSpikes ? 1 : 0;
    if (isSpikes) this.spikes.visible = true;
    // 光柱模式下保留微缩地表锚点以便定位精确基座
    this._syncSpikeColors();
  }

  get visualStyle() {
    return this._visualStyle;
  }

  _syncSpikeColors() {
    if (!this.spikes) return;
    const ptColors = this.points.geometry.getAttribute('aColor').array;
    const spColors = this.spikes.geometry.getAttribute('aColor');
    const arr = spColors.array;
    for (let i = 0; i < this.list.length; i++) {
      const isSub = this._encoding === 'activity' && typeof this.list[i].el === 'number' && this.list[i].el < 0;
      const r = isSub ? 0.22 : ptColors[i * 3];
      const g = isSub ? 0.85 : ptColors[i * 3 + 1];
      const b = isSub ? 1.0 : ptColors[i * 3 + 2];
      const baseV = i * 4;
      for (let k = 0; k < 4; k++) {
        const ci = (baseV + k) * 3;
        arr[ci] = r;
        arr[ci + 1] = g;
        arr[ci + 2] = b;
      }
    }
    spColors.needsUpdate = true;
  }

  _buildPlume() {
    // 四阶段喷发羽流：喷射柱 → 对流柱 → 平流层伞盖 → 灰烬沉降，单 drawcall
    const count = 520;
    this.plumeCount = count;
    const geometry = new THREE.BufferGeometry();
    this.plumePos = new Float32Array(count * 3);
    this.plumeCol = new Float32Array(count * 3);
    this.plumeSize = new Float32Array(count);
    this.plumeAlpha = new Float32Array(count);
    geometry.setAttribute('position', new THREE.BufferAttribute(this.plumePos, 3));
    geometry.setAttribute('aColor', new THREE.BufferAttribute(this.plumeCol, 3));
    geometry.setAttribute('aSize', new THREE.BufferAttribute(this.plumeSize, 1));
    geometry.setAttribute('aAlpha', new THREE.BufferAttribute(this.plumeAlpha, 1));
    this.plumeMaterial = new THREE.ShaderMaterial({
      uniforms: { uProj: { value: 500 } },
      vertexShader: PLUME_VERTEX,
      fragmentShader: PLUME_FRAGMENT,
      transparent: true,
      depthWrite: false
    });
    this.plume = new THREE.Points(geometry, this.plumeMaterial);
    this.plume.frustumCulled = false;
    this.plume.visible = false;
    this.plume.renderOrder = 3;
    this.globe.scene.add(this.plume);

    this.plumeSeeds = Array.from({ length: count }, () => ({
      speed: 0.022 + Math.random() * 0.026,
      life: 4.5 + Math.random() * 3.5,
      offset: Math.random() * 8,
      angle: Math.random() * Math.PI * 2,
      radial: 0.2 + Math.random() * 0.95,
      size: 0.010 + Math.random() * 0.014,
      swirl: (Math.random() - 0.5) * 0.6
    }));
    this.plumeOrigin = new THREE.Vector3();
    this.plumeNormal = new THREE.Vector3(0, 1, 0);
    this.plumeU = new THREE.Vector3(1, 0, 0);
    this.plumeW = new THREE.Vector3(0, 0, 1);
    this.plumeIntensity = 1;
    this.plumeWind = 1; // 由 getWindBelt(lat).dirLon 决定东西偏转
    this.plumeHot = new THREE.Color(0xff7a2a);
    this.plumeSmoke = new THREE.Color(0xb9c2cc);
    this.plumeSulfate = new THREE.Color(0xa9c4de);
  }

  /** 合并所有过滤条件后刷新可见性 */
  _applyVisibility() {
    const attr = this.points.geometry.getAttribute('aVisible');
    const spikeVis = this.spikes?.geometry.getAttribute('aVisible');
    const filter = this._filterPredicate;
    const year = this._timeYear;
    const window = this._timeWindow || 'cumulative';
    let count = 0;
    for (let i = 0; i < this.list.length; i++) {
      const v = this.list[i];
      let show = filter ? (filter(v) ? 1 : 0) : 1;
      if (show && this._layerMode === 'famous') show = v.ft ? 1 : 0;
      if (show && this._layerMode === 'active') show = v.y != null && v.y >= 2000 ? 1 : 0;
      if (show && year != null) {
        const y = v.y;
        if (typeof y !== 'number') {
          show = window === 'cumulative' ? 1 : 0;
        } else if (window === 'single') {
          show = y === year ? 1 : 0;
        } else if (window === 'rolling5') {
          show = y >= year - 4 && y <= year ? 1 : 0;
        } else if (window === 'decade') {
          const start = Math.floor(year / 10) * 10;
          show = y >= start && y <= start + 9 ? 1 : 0;
        } else {
          show = y <= year ? 1 : 0;
        }
      }
      this.visible[i] = show;
      attr.array[i] = show;
      if (spikeVis) {
        const bv = i * 4;
        spikeVis.array[bv] = show;
        spikeVis.array[bv + 1] = show;
        spikeVis.array[bv + 2] = show;
        spikeVis.array[bv + 3] = show;
      }
      if (show) count++;
    }
    attr.needsUpdate = true;
    if (spikeVis) spikeVis.needsUpdate = true;
    this.visibleCount = count;
    this.onVisibilityChange?.(count);
    if (this.selectedIndex >= 0 && !this.visible[this.selectedIndex]) {
      this.setSelected(-1);
      this.onSelectionCleared?.();
    }
  }

  setFilter(predicate) {
    this._filterPredicate = predicate || null;
    this._applyVisibility();
  }

  setTimeYear(year) {
    this._timeYear = year;
    this._applyVisibility();
  }

  setTimeWindow(mode, year) {
    this._timeWindow = mode || 'cumulative';
    if (year !== undefined) this._timeYear = year;
    this._applyVisibility();
  }

  setLayerMode(mode) {
    this._layerMode = mode || 'all';
    this._applyVisibility();
  }

  setEncoding(mode) {
    this._encoding = mode || 'activity';
    const colorAttr = this.points.geometry.getAttribute('aColor');
    const sizeAttr = this.points.geometry.getAttribute('aSize');
    const color = new THREE.Color();
    this.list.forEach((v, i) => {
      let hex;
      let size;
      if (this._encoding === 'evidence') {
        const style = EVIDENCE_STYLE[v.ev] || EVIDENCE_STYLE['Evidence Uncertain'];
        hex = style.color;
        size = style.size;
      } else if (this._encoding === 'type') {
        hex = typeColor(v.t);
        size = 8.8;
      } else {
        const cls = activityClass(v.y);
        hex = cls.color;
        size = CLASS_SIZE[cls.key] ?? 8;
      }
      color.set(hex);
      colorAttr.array[i * 3] = color.r;
      colorAttr.array[i * 3 + 1] = color.g;
      colorAttr.array[i * 3 + 2] = color.b;
      sizeAttr.array[i] = size;
    });
    colorAttr.needsUpdate = true;
    sizeAttr.needsUpdate = true;
    this.baseColors = colorAttr.array.slice();
    this.setHighlightYear(this._highlightYear, this._highlightIndex);
    this._syncSpikeColors();
  }

  setHighlightYear(year, focusIndex = -1) {
    this._highlightYear = year == null ? null : Number(year);
    this._highlightIndex = Number.isInteger(focusIndex) ? focusIndex : -1;
    const attr = this.points.geometry.getAttribute('aColor');
    const arr = attr.array;
    if (this._highlightYear == null) {
      arr.set(this.baseColors);
      attr.needsUpdate = true;
      this._syncSpikeColors();
      return;
    }
    for (let i = 0; i < this.list.length; i++) {
      const y = this.list[i].y;
      const related = i === this._highlightIndex
        || (typeof y === 'number' && y >= this._highlightYear && y <= this._highlightYear + 50);
      const k = related ? 1 : 0.16;
      arr[i * 3] = this.baseColors[i * 3] * k;
      arr[i * 3 + 1] = this.baseColors[i * 3 + 1] * k;
      arr[i * 3 + 2] = this.baseColors[i * 3 + 2] * k;
      if (i === this._highlightIndex) {
        arr[i * 3] = Math.min(1, arr[i * 3] * 1.4 + 0.18);
        arr[i * 3 + 1] = Math.min(1, arr[i * 3 + 1] * 1.4 + 0.1);
        arr[i * 3 + 2] = Math.min(1, arr[i * 3 + 2] * 1.4 + 0.05);
      }
    }
    attr.needsUpdate = true;
    this._syncSpikeColors();
  }

  /** 按 ID 集合高亮一组火山（如成因组合、主题星群），传 null 清除 */
  setHighlightIds(ids) {
    const attr = this.points.geometry.getAttribute('aColor');
    const arr = attr.array;
    if (!ids || !ids.length) {
      arr.set(this.baseColors);
      attr.needsUpdate = true;
      this._syncSpikeColors();
      return;
    }
    const set = new Set(ids.map(String));
    for (let i = 0; i < this.list.length; i++) {
      const on = set.has(String(this.list[i].id));
      const k = on ? 1 : 0.12;
      arr[i * 3] = Math.min(1, this.baseColors[i * 3] * k + (on ? 0.16 : 0));
      arr[i * 3 + 1] = Math.min(1, this.baseColors[i * 3 + 1] * k + (on ? 0.08 : 0));
      arr[i * 3 + 2] = Math.min(1, this.baseColors[i * 3 + 2] * k + (on ? 0.02 : 0));
    }
    attr.needsUpdate = true;
    this._syncSpikeColors();
  }

  /** 屏幕空间拾取：在光柱模式下同时检测基座与峰顶，确保点击光柱尖端也能精准选中 */
  pick(clientX, clientY, radius = 12) {
    const rect = this.globe.canvas.getBoundingClientRect();
    const x = clientX - rect.left;
    const y = clientY - rect.top;
    const cam = this.globe.camera.position;
    const s = { x: 0, y: 0 };
    const v = _pickVec;
    let best = -1;
    let bestD = radius * radius;
    const checkTip = this._spikeDeploy > 0.25;
    for (let i = 0; i < this.positions.length; i++) {
      if (!this.visible[i]) continue;
      const p = this.positions[i];
      if (i !== this.selectedIndex && this.globe.isVectorClippedByCutaway?.(p)) continue;
      if (p.dot(v.copy(cam).sub(p)) <= 0) continue;
      if (this.globe.toScreen(p, s)) {
        const dx = s.x - x;
        const dy = s.y - y;
        const d2 = dx * dx + dy * dy;
        if (d2 < bestD) {
          bestD = d2;
          best = i;
        }
      }
      if (checkTip) {
        _tipVec.copy(p).normalize().multiplyScalar(1.002 + this.spikeHeights[i] * this._spikeDeploy);
        if (this.globe.toScreen(_tipVec, s)) {
          const dx = s.x - x;
          const dy = s.y - y;
          const d2 = dx * dx + dy * dy;
          if (d2 < bestD) {
            bestD = d2;
            best = i;
          }
        }
      }
    }
    return best;
  }

  setHover(index) {
    if (index === this.hoverIndex) return;
    this.hoverIndex = index;
    if (index < 0) {
      this.hoverRing.visible = false;
      return;
    }
    const p = this.positions[index];
    this.hoverRing.geometry.attributes.position.setXYZ(0, p.x, p.y, p.z);
    this.hoverRing.geometry.attributes.position.needsUpdate = true;
    this.hoverRing.material.uniforms.uColor.value.set(this.classes[index].color);
    this.hoverRing.visible = true;
  }

  setSelected(index) {
    this.selectedIndex = index;
    if (index < 0) {
      this.selectRing.visible = false;
      this.pingRing.visible = false;
      this.plume.visible = false;
      return;
    }
    const p = this.positions[index];
    for (const ring of [this.selectRing, this.pingRing]) {
      ring.geometry.attributes.position.setXYZ(0, p.x, p.y, p.z);
      ring.geometry.attributes.position.needsUpdate = true;
      ring.visible = true;
    }
    const cls = this.classes[index].key;
    this.plumeIntensity = cls === 'recent' ? 1 : cls === 'c20' ? 0.8 : cls === 'historic' ? 0.55 : 0.4;
    this.plumeHot.set(cls === 'recent' ? 0xff6a1f : cls === 'c20' ? 0xffa25a : 0xeef2f5);
    this.plumeSmoke.set(cls === 'recent' ? 0x6f757c : cls === 'c20' ? 0x9aa1a8 : 0xdfe5ea);
    this.plumeOrigin.copy(p);
    this.plumeNormal.copy(p).normalize();
    this.plumeU.set(0, 1, 0).cross(this.plumeNormal);
    if (this.plumeU.lengthSq() < 1e-4) this.plumeU.set(1, 0, 0);
    this.plumeU.normalize();
    this.plumeW.copy(this.plumeNormal).cross(this.plumeU).normalize();
    this.plume.visible = true;
  }

  getScreenPosition(index, out) {
    if (index < 0) return false;
    const p = this.positions[index];
    const cam = this.globe.camera.position;
    if (p.dot(_screenVec.copy(cam).sub(p)) <= 0) return false;
    if (this._spikeDeploy > 0.2) {
      _tipVec.copy(p).normalize().multiplyScalar(1.002 + this.spikeHeights[index] * this._spikeDeploy);
      return this.globe.toScreen(_tipVec, out);
    }
    return this.globe.toScreen(p, out);
  }

  update(time, dt) {
    const globe = this.globe;
    const dpr = globe.renderer.getPixelRatio();
    const dist = globe.distance;
    const baseScale = THREE.MathUtils.clamp(THREE.MathUtils.mapLinear(dist, 1.22, 4.6, 1.75, 0.85), 0.85, 1.75);
    const markerShrink = this._visualStyle === 'spikes' ? 0.55 : 1.0;
    this.material.uniforms.uScale.value = baseScale * markerShrink;
    this.material.uniforms.uPixelRatio.value = dpr;
    if (!globe.reducedMotion) this.material.uniforms.uTime.value = time;

    // 3D 光柱平滑升降过渡
    if (Math.abs(this._spikeTarget - this._spikeDeploy) > 0.004) {
      this._spikeDeploy += (this._spikeTarget - this._spikeDeploy) * Math.min(1, dt * 6.5);
      this.spikeMaterial.uniforms.uDeploy.value = this._spikeDeploy;
    } else if (this._spikeDeploy !== this._spikeTarget) {
      this._spikeDeploy = this._spikeTarget;
      this.spikeMaterial.uniforms.uDeploy.value = this._spikeDeploy;
      if (this._spikeDeploy === 0 && this.spikes) this.spikes.visible = false;
    }
    if (this.spikes?.visible && !globe.reducedMotion) {
      this.spikeMaterial.uniforms.uTime.value = time;
    }

    for (const ring of this._rings) {
      ring.material.uniforms.uPixelRatio.value = dpr;
    }

    if (this.selectedIndex >= 0) {
      const pulse = 1 + 0.12 * Math.sin(time * 5);
      this.selectRing.material.uniforms.uSize.value = 30 * baseScale * pulse;
      const phase = (time * 0.7) % 1;
      this.pingRing.material.uniforms.uSize.value = (26 + phase * 52) * baseScale;
      this.pingRing.material.uniforms.uOpacity.value = (1 - phase) * 0.9;

      const n = this.plumeNormal;
      const u = this.plumeU;
      const w = this.plumeW;
      const o = this.plumeOrigin;
      const tipLift = this._spikeDeploy > 0.05 ? this.spikeHeights[this.selectedIndex] * this._spikeDeploy : 0;
      const hot = this.plumeHot;
      const smoke = this.plumeSmoke;
      const sulfate = this.plumeSulfate;
      const intensity = this.plumeIntensity;
      const sel = this.list?.[this.selectedIndex];
      const windDir = sel ? getWindBelt(sel.la).dirLon : 1;
      const maxHeight = 0.26 + intensity * 0.26;
      const proj = (globe.projScale ?? (globe.height / (2 * Math.tan(THREE.MathUtils.degToRad(globe.camera.fov) / 2)))) * dpr;
      this.plumeMaterial.uniforms.uProj.value = proj;
      for (let i = 0; i < this.plumeCount; i++) {
        const s = this.plumeSeeds[i];
        const age = (time + s.offset) % s.life;
        const k = age / s.life;
        // 四阶段高度：0-0.18 喷射柱急升，0.18-0.55 对流柱缓升，0.55-0.78 伞盖平台，0.78-1 沉降
        const rise = k < 0.62
          ? (1 - Math.exp(-k * 5.2)) / (1 - Math.exp(-3.224))
          : 1 - Math.max(0, (k - 0.62) / 0.38) * 0.16;
        const h = tipLift + rise * maxHeight * (0.72 + s.speed * 8);
        // 半径：先收束，对流段缓慢扩张，伞盖段指数张开
        const expand = k < 0.5
          ? 0.004 + k * 0.10
          : 0.054 + Math.pow((k - 0.5) * 2, 1.5) * 0.62;
        const spread = expand * s.radial * (0.65 + intensity * 0.55);
        const swirl = s.swirl * k * 0.06;
        const ca = Math.cos(s.angle + swirl * 6) * spread;
        const sa = Math.sin(s.angle + swirl * 6) * spread;
        // 伞盖段按盛行风带弯曲，形成下风向灰羽
        const windBend = Math.pow(Math.max(0, k - 0.26) / 0.74, 1.6) * maxHeight * 0.58 * windDir;
        const lateral = ca + windBend;
        this.plumePos[i * 3] = o.x + n.x * h + u.x * lateral + w.x * sa;
        this.plumePos[i * 3 + 1] = o.y + n.y * h + u.y * lateral + w.y * sa;
        this.plumePos[i * 3 + 2] = o.z + n.z * h + u.z * lateral + w.z * sa;
        // 颜色演化：炽热橙 → 灰烬灰 → 平流层硫酸盐蓝白
        let cr, cg, cb;
        if (k < 0.22) {
          const m = k / 0.22;
          cr = hot.r + (smoke.r - hot.r) * m;
          cg = hot.g + (smoke.g - hot.g) * m;
          cb = hot.b + (smoke.b - hot.b) * m;
        } else {
          const m = Math.min(1, (k - 0.22) / 0.55);
          cr = smoke.r + (sulfate.r - smoke.r) * m;
          cg = smoke.g + (sulfate.g - smoke.g) * m;
          cb = smoke.b + (sulfate.b - smoke.b) * m;
        }
        this.plumeCol[i * 3] = cr;
        this.plumeCol[i * 3 + 1] = cg;
        this.plumeCol[i * 3 + 2] = cb;
        this.plumeSize[i] = s.size * (0.5 + Math.pow(k, 1.2) * 3.2);
        this.plumeAlpha[i] = Math.min(1, k * 10) * Math.pow(1 - k, 1.45) * 0.19 * intensity;
      }
      const g = this.plume.geometry;
      g.attributes.position.needsUpdate = true;
      g.attributes.aColor.needsUpdate = true;
      g.attributes.aSize.needsUpdate = true;
      g.attributes.aAlpha.needsUpdate = true;
    }
  }
}
