import * as THREE from 'three';
import { latLonToVector3 } from './globe.js';
import { activityClass } from './i18n.js';

const MARKER_RADIUS = 1.004;
const CLASS_SIZE = { recent: 11, c20: 9.5, historic: 8.5, holocene: 7.5 };
const EVIDENCE_STYLE = {
  'Eruption Observed': { color: '#ff3d2e', size: 10.5 },
  'Eruption Dated': { color: '#ff8a1f', size: 9.5 },
  'Evidence Credible': { color: '#ffc83d', size: 8.8 },
  'Evidence Uncertain': { color: '#93a1b5', size: 7.5 },
  'Unrest / Holocene': { color: '#5b8fff', size: 8 }
};
const TYPE_STYLE = [
  { test: /Stratovolcano/i, color: '#ff6a3d' },
  { test: /Shield/i, color: '#5b8fff' },
  { test: /Caldera/i, color: '#ffc83d' },
  { test: /Volcanic field/i, color: '#8ef0c0' },
  { test: /Lava dome|cone|Maar|Crater|Fissure/i, color: '#c9a7ff' }
];

const typeColor = (type) => TYPE_STYLE.find((g) => g.test.test(type || ''))?.color || '#93a1b5';

const _pickVec = new THREE.Vector3();
const _screenVec = new THREE.Vector3();

const MARKER_VERTEX = /* glsl */ `
  attribute vec3 aColor;
  attribute float aSize;
  attribute float aVisible;
  uniform float uScale;
  uniform float uPixelRatio;
  varying vec3 vColor;
  varying float vAlpha;
  void main() {
    vec4 world = modelMatrix * vec4(position, 1.0);
    vec3 n = normalize(world.xyz);
    vec3 v = normalize(cameraPosition - world.xyz);
    vAlpha = smoothstep(0.02, 0.2, dot(n, v)) * aVisible;
    vColor = aColor;
    gl_Position = projectionMatrix * viewMatrix * world;
    gl_PointSize = aSize * uScale * uPixelRatio;
    if (vAlpha <= 0.001) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
  }
`;

const MARKER_FRAGMENT = /* glsl */ `
  varying vec3 vColor;
  varying float vAlpha;
  void main() {
    float d = length(gl_PointCoord - 0.5) * 2.0;
    float disc = 1.0 - smoothstep(0.5, 0.68, d);
    float glow = (1.0 - smoothstep(0.0, 1.0, d)) * 0.5;
    vec3 col = mix(vColor, vec3(1.0, 0.97, 0.9), (1.0 - smoothstep(0.0, 0.36, d)) * 0.5);
    float a = max(disc, glow) * vAlpha;
    if (a < 0.01) discard;
    gl_FragColor = vec4(col, a);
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
    this.visible = new Uint8Array(n).fill(1);

    const pos = new Float32Array(n * 3);
    const col = new Float32Array(n * 3);
    const size = new Float32Array(n);
    const vis = new Float32Array(n).fill(1);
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
    });
    this.baseColors = col.slice();
    this._encoding = 'activity';
    this._layerMode = 'all';
    this._highlightYear = null;
    this._highlightIndex = -1;

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geometry.setAttribute('aColor', new THREE.BufferAttribute(col, 3));
    geometry.setAttribute('aSize', new THREE.BufferAttribute(size, 1));
    geometry.setAttribute('aVisible', new THREE.BufferAttribute(vis, 1));
    this.material = new THREE.ShaderMaterial({
      uniforms: {
        uScale: { value: 1 },
        uPixelRatio: { value: globe.renderer.getPixelRatio() }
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

    this._buildPlume();
  }

  _buildPlume() {
    const count = 150;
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
      speed: 0.022 + Math.random() * 0.024,
      life: 3 + Math.random() * 3,
      offset: Math.random() * 6,
      angle: Math.random() * Math.PI * 2,
      radial: 0.2 + Math.random() * 0.9,
      size: 0.012 + Math.random() * 0.014
    }));
    this.plumeOrigin = new THREE.Vector3();
    this.plumeNormal = new THREE.Vector3(0, 1, 0);
    this.plumeU = new THREE.Vector3(1, 0, 0);
    this.plumeW = new THREE.Vector3(0, 0, 1);
    this.plumeIntensity = 1;
    this.plumeHot = new THREE.Color(0xff7a2a);
    this.plumeSmoke = new THREE.Color(0xb9c2cc);
  }

  /** 合并所有过滤条件后刷新可见性 */
  _applyVisibility() {
    const attr = this.points.geometry.getAttribute('aVisible');
    const filter = this._filterPredicate;
    const year = this._timeYear;
    const window = this._timeWindow || 'cumulative';
    for (let i = 0; i < this.list.length; i++) {
      const v = this.list[i];
      let show = filter ? (filter(v) ? 1 : 0) : 1;
      if (show && this._layerMode === 'famous') show = v.ft ? 1 : 0;
      if (show && this._layerMode === 'active') show = v.y != null && v.y >= 2000 ? 1 : 0;
      if (show && year != null) {
        const y = v.y;
        if (typeof y !== 'number') {
          // 无年份只在累计视角保留，避免把“年代不明”误读为某一年喷发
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
    }
    attr.needsUpdate = true;
    if (this.selectedIndex >= 0 && !this.visible[this.selectedIndex]) this.setSelected(-1);
  }

  /** 按条件筛选显示的火山（国家/活动等） */
  setFilter(predicate) {
    this._filterPredicate = predicate || null;
    this._applyVisibility();
  }

  /** 时间轴年份过滤：null 表示关闭时间轴（显示全部） */
  setTimeYear(year) {
    this._timeYear = year;
    this._applyVisibility();
  }

  /** 时间观察窗口：累计 / 滚动 5 年 / 完整十年 / 单一年份 */
  setTimeWindow(mode, year) {
    this._timeWindow = mode || 'cumulative';
    if (year !== undefined) this._timeYear = year;
    this._applyVisibility();
  }

  /** 图层模式：全部 / 著名火山 / 2000 年后，与筛选和时间窗口叠加 */
  setLayerMode(mode) {
    this._layerMode = mode || 'all';
    this._applyVisibility();
  }

  /** 视觉编码模式：活动年代 / 证据等级 / 火山类型 */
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
  }

  /** 导览事件年份高亮：只改变颜色，不改变时间轴筛选的可见性 */
  setHighlightYear(year, focusIndex = -1) {
    this._highlightYear = year == null ? null : Number(year);
    this._highlightIndex = Number.isInteger(focusIndex) ? focusIndex : -1;
    const attr = this.points.geometry.getAttribute('aColor');
    const arr = attr.array;
    if (this._highlightYear == null) {
      arr.set(this.baseColors);
      attr.needsUpdate = true;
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
  }

  /** 屏幕空间拾取：返回距离点击位置最近的可见火山索引，没有则为 -1 */
  pick(clientX, clientY, radius = 12) {
    const rect = this.globe.canvas.getBoundingClientRect();
    const x = clientX - rect.left;
    const y = clientY - rect.top;
    const cam = this.globe.camera.position;
    const s = { x: 0, y: 0 };
    const v = _pickVec;
    let best = -1;
    let bestD = radius * radius;
    for (let i = 0; i < this.positions.length; i++) {
      if (!this.visible[i]) continue;
      const p = this.positions[i];
      if (p.dot(v.copy(cam).sub(p)) <= 0) continue;
      if (!this.globe.toScreen(p, s)) continue;
      const dx = s.x - x;
      const dy = s.y - y;
      const d2 = dx * dx + dy * dy;
      if (d2 < bestD) {
        bestD = d2;
        best = i;
      }
    }
    return best;
  }

  setHover(index) {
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
    // 近期喷发的火山带炽热辉光与深色火山灰，其余仅显示白色蒸汽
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

  /** 选中火山的屏幕坐标，用于定位 HTML 标签 */
  getScreenPosition(index, out) {
    if (index < 0) return false;
    const p = this.positions[index];
    const cam = this.globe.camera.position;
    if (p.dot(_screenVec.copy(cam).sub(p)) <= 0) return false;
    return this.globe.toScreen(p, out);
  }

  update(time, dt) {
    const globe = this.globe;
    const dpr = globe.renderer.getPixelRatio();
    const dist = globe.distance;
    const scale = THREE.MathUtils.clamp(THREE.MathUtils.mapLinear(dist, 1.22, 4.6, 1.75, 0.85), 0.85, 1.75);
    this.material.uniforms.uScale.value = scale;
    this.material.uniforms.uPixelRatio.value = dpr;

    for (const ring of [this.hoverRing, this.selectRing, this.pingRing]) {
      ring.material.uniforms.uPixelRatio.value = dpr;
    }

    if (this.selectedIndex >= 0) {
      const pulse = 1 + 0.12 * Math.sin(time * 5);
      this.selectRing.material.uniforms.uSize.value = 30 * scale * pulse;
      const phase = (time * 0.7) % 1;
      this.pingRing.material.uniforms.uSize.value = (26 + phase * 52) * scale;
      this.pingRing.material.uniforms.uOpacity.value = (1 - phase) * 0.9;

      // 喷发羽流粒子
      const n = this.plumeNormal;
      const u = this.plumeU;
      const w = this.plumeW;
      const o = this.plumeOrigin;
      const hot = this.plumeHot;
      const smoke = this.plumeSmoke;
      const intensity = this.plumeIntensity;
      const proj = (globe.height / (2 * Math.tan(THREE.MathUtils.degToRad(globe.camera.fov) / 2))) * dpr;
      this.plumeMaterial.uniforms.uProj.value = proj;
      for (let i = 0; i < this.plumeCount; i++) {
        const s = this.plumeSeeds[i];
        const age = (time + s.offset) % s.life;
        const k = age / s.life;
        const h = s.speed * age * (0.7 + intensity * 0.5);
        const spread = (0.003 + h * 0.42) * s.radial;
        const ca = Math.cos(s.angle) * spread;
        const sa = Math.sin(s.angle) * spread;
        const drift = h * 0.35;
        this.plumePos[i * 3] = o.x + n.x * h + u.x * (ca + drift) + w.x * sa;
        this.plumePos[i * 3 + 1] = o.y + n.y * h + u.y * (ca + drift) + w.y * sa;
        this.plumePos[i * 3 + 2] = o.z + n.z * h + u.z * (ca + drift) + w.z * sa;
        const mix = Math.min(1, k * 4);
        this.plumeCol[i * 3] = hot.r + (smoke.r - hot.r) * mix;
        this.plumeCol[i * 3 + 1] = hot.g + (smoke.g - hot.g) * mix;
        this.plumeCol[i * 3 + 2] = hot.b + (smoke.b - hot.b) * mix;
        this.plumeSize[i] = s.size * (0.6 + k * 2.4);
        this.plumeAlpha[i] = Math.min(1, k * 8) * Math.pow(1 - k, 1.3) * 0.2 * intensity;
      }
      const g = this.plume.geometry;
      g.attributes.position.needsUpdate = true;
      g.attributes.aColor.needsUpdate = true;
      g.attributes.aSize.needsUpdate = true;
      g.attributes.aAlpha.needsUpdate = true;
    }
  }
}
