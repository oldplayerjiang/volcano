import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';

const BASE = import.meta.env.BASE_URL;

/** 经纬度 → 三维坐标（与等距圆柱投影贴图对齐） */
export function latLonToVector3(lat, lon, radius = 1, target = new THREE.Vector3()) {
  const phi = THREE.MathUtils.degToRad(lat);
  const theta = THREE.MathUtils.degToRad(lon);
  const cosPhi = Math.cos(phi);
  return target.set(
    radius * cosPhi * Math.cos(theta),
    radius * Math.sin(phi),
    -radius * cosPhi * Math.sin(theta)
  );
}

const easeInOutCubic = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

const _right = new THREE.Vector3();
const _up = new THREE.Vector3();
const _proj = new THREE.Vector3();

export class Globe {
  /**
   * @param {HTMLCanvasElement} canvas
   * @param {{ onReady?: () => void, onAutoRotateChange?: (on: boolean) => void, onHighDetailChange?: (on: boolean) => void }} [hooks]
   */
  constructor(canvas, hooks = {}) {
    this.canvas = canvas;
    this.hooks = hooks;
    this.width = 1;
    this.height = 1;
    this.viewShift = 0;
    this.viewShiftTarget = 0;
    this.tween = null;
    this.textures = {};
    this.currentColor = '4k';
    this.canUseHighDetail = false;
    this.hdEnabled = false;
    this._highDetailLoading = false;

    const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer = renderer;
    this.canUseHighDetail = renderer.capabilities.maxTextureSize >= 8192;

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(38, 1, 0.1, 200);
    latLonToVector3(18, 125, 3.3, this.camera.position);
    this.camera.lookAt(0, 0, 0);

    const controls = new OrbitControls(this.camera, canvas);
    controls.enablePan = false;
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.minDistance = 1.4;
    controls.maxDistance = 4.6;
    controls.rotateSpeed = 0.42;
    controls.zoomSpeed = 0.7;
    controls.autoRotate = true;
    controls.autoRotateSpeed = 0.32;
    controls.addEventListener('start', () => {
      // 用户手动拖动时中断飞行动画
      this.tween = null;
    });
    this.controls = controls;

    this._buildLights();
    this._buildStars();
    this._buildEarth();
    this._buildAtmosphere();

    this.resize();

    // 画布尺寸变化时同步渲染尺寸，避免画布被拉伸而发虚
    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver(() => this.resize());
      this.resizeObserver.observe(canvas);
    }
  }

  _buildLights() {
    this.ambient = new THREE.AmbientLight(0xcfe0ff, 1.15);
    this.sun = new THREE.DirectionalLight(0xffffff, 2.9);
    this.scene.add(this.ambient, this.sun, this.sun.target);
  }

  _buildStars() {
    const count = 2800;
    const positions = new Float32Array(count * 3);
    const colors = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      const u = Math.random();
      const v = Math.random();
      const theta = 2 * Math.PI * u;
      const phi = Math.acos(2 * v - 1);
      const r = 70;
      positions[i * 3] = r * Math.sin(phi) * Math.cos(theta);
      positions[i * 3 + 1] = r * Math.cos(phi);
      positions[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);
      const b = 0.35 + Math.random() * 0.65;
      const tint = Math.random();
      colors[i * 3] = b * (tint > 0.8 ? 1 : 0.85);
      colors[i * 3 + 1] = b * 0.9;
      colors[i * 3 + 2] = b * (tint < 0.2 ? 1 : 0.92);
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    const material = new THREE.PointsMaterial({
      size: 1.7,
      sizeAttenuation: false,
      vertexColors: true,
      transparent: true,
      opacity: 0.9,
      depthWrite: false
    });
    const stars = new THREE.Points(geometry, material);
    stars.frustumCulled = false;
    this.scene.add(stars);
  }

  _buildEarth() {
    let settled = false;
    const done = () => {
      if (settled) return;
      settled = true;
      this.hooks.onReady?.();
    };
    const manager = new THREE.LoadingManager(done);
    manager.onError = (url) => console.warn('贴图加载失败：', url);
    const loader = new THREE.TextureLoader(manager);
    const anisotropy = this.renderer.capabilities.getMaxAnisotropy();

    const loadColor = (file) => {
      const texture = loader.load(`${BASE}textures/${file}`);
      texture.colorSpace = THREE.SRGBColorSpace;
      texture.anisotropy = anisotropy;
      return texture;
    };

    // 先加载 4K 保证首屏可用，8K 在后台异步替换，失败时继续保留 4K
    this.textures['4k'] = loadColor('earth_4k.jpg');
    this.currentColor = '4k';
    this.hdEnabled = this.canUseHighDetail;

    const normalMap = loader.load(`${BASE}textures/earth_normal_2048.jpg`);
    normalMap.anisotropy = anisotropy;
    const specularMap = loader.load(`${BASE}textures/earth_water_4k.webp`);
    specularMap.anisotropy = anisotropy;
    const cloudsMap = loader.load(`${BASE}textures/earth_clouds_4k.webp`);
    cloudsMap.colorSpace = THREE.SRGBColorSpace;
    cloudsMap.anisotropy = anisotropy;

    this.earth = new THREE.Mesh(
      new THREE.SphereGeometry(1, 160, 160),
      new THREE.MeshPhongMaterial({
        map: this.textures['4k'],
        normalMap,
        normalScale: new THREE.Vector2(0.55, 0.55),
        specularMap,
        specular: new THREE.Color(0x2b3d52),
        shininess: 16
      })
    );
    this.scene.add(this.earth);

    this.clouds = new THREE.Mesh(
      new THREE.SphereGeometry(1.012, 96, 96),
      new THREE.MeshLambertMaterial({
        map: cloudsMap,
        transparent: true,
        opacity: 0.62,
        depthWrite: false
      })
    );
    this.clouds.renderOrder = 1;
    this.scene.add(this.clouds);

    if (this.hdEnabled) this._loadHighDetail();
  }

  _applyColorTexture(key) {
    if (!this.earth || !this.textures[key] || this.currentColor === key) return;
    this.earth.material.map = this.textures[key];
    this.earth.material.needsUpdate = true;
    this.currentColor = key;
  }

  _loadHighDetail() {
    if (!this.canUseHighDetail) return;
    if (this.textures['8k']) {
      this._applyColorTexture('8k');
      return;
    }
    if (this._highDetailLoading) return;
    this._highDetailLoading = true;
    const loader = new THREE.TextureLoader();
    loader.load(
      `${BASE}textures/earth_8k.jpg`,
      (texture) => {
        this._highDetailLoading = false;
        texture.colorSpace = THREE.SRGBColorSpace;
        texture.anisotropy = this.renderer.capabilities.getMaxAnisotropy();
        this.textures['8k'] = texture;
        if (this.hdEnabled) this._applyColorTexture('8k');
      },
      undefined,
      () => {
        this._highDetailLoading = false;
        console.warn('8K 地表贴图加载失败，已保持 4K');
        this.hdEnabled = false;
        this.hooks.onHighDetailChange?.(false);
      }
    );
  }

  setHighDetail(on) {
    if (!this.earth) return;
    const enabled = Boolean(on) && this.canUseHighDetail;
    this.hdEnabled = enabled;
    if (enabled) this._loadHighDetail();
    else this._applyColorTexture('4k');
    this.hooks.onHighDetailChange?.(enabled);
  }

  _buildAtmosphere() {
    // 地球边缘的蓝色薄雾
    const rim = new THREE.Mesh(
      new THREE.SphereGeometry(1.0015, 128, 128),
      new THREE.ShaderMaterial({
        uniforms: { uColor: { value: new THREE.Color(0x6fb6ff) } },
        vertexShader: /* glsl */ `
          varying vec3 vNormal;
          varying vec3 vViewPos;
          void main() {
            vec4 mv = modelViewMatrix * vec4(position, 1.0);
            vViewPos = -mv.xyz;
            vNormal = normalize(normalMatrix * normal);
            gl_Position = projectionMatrix * mv;
          }
        `,
        fragmentShader: /* glsl */ `
          uniform vec3 uColor;
          varying vec3 vNormal;
          varying vec3 vViewPos;
          void main() {
            float f = 1.0 - max(dot(normalize(vNormal), normalize(vViewPos)), 0.0);
            float a = pow(f, 3.6) * 0.85;
            gl_FragColor = vec4(uColor * a, 1.0);
          }
        `,
        blending: THREE.AdditiveBlending,
        transparent: true,
        depthWrite: false
      })
    );
    rim.renderOrder = 2;
    this.scene.add(rim);

    // 地球外侧的大气辉光
    this.atmosphereRadius = 1.17;
    const halo = new THREE.Mesh(
      new THREE.SphereGeometry(this.atmosphereRadius, 128, 128),
      new THREE.ShaderMaterial({
        uniforms: {
          uColor: { value: new THREE.Color(0x4d9dff) },
          uCamDist: { value: 3 },
          uRadius: { value: this.atmosphereRadius }
        },
        vertexShader: /* glsl */ `
          varying vec3 vViewPos;
          void main() {
            vec4 mv = modelViewMatrix * vec4(position, 1.0);
            vViewPos = mv.xyz;
            gl_Position = projectionMatrix * mv;
          }
        `,
        fragmentShader: /* glsl */ `
          uniform vec3 uColor;
          uniform float uCamDist;
          uniform float uRadius;
          varying vec3 vViewPos;
          void main() {
            float d = length(vViewPos.xy);
            float dEarth = sqrt(max(1.0 - 1.0 / (uCamDist * uCamDist), 0.0));
            float dAtm = uRadius * sqrt(max(1.0 - (uRadius * uRadius) / (uCamDist * uCamDist), 0.0));
            float t = clamp((dAtm - d) / max(dAtm - dEarth, 1e-4), 0.0, 1.0);
            float a = pow(t, 3.0) * 0.8;
            gl_FragColor = vec4(uColor * a, 1.0);
          }
        `,
        side: THREE.BackSide,
        blending: THREE.AdditiveBlending,
        transparent: true,
        depthWrite: false
      })
    );
    halo.renderOrder = 0;
    this.scene.add(halo);
    this.halo = halo;
  }

  /** 加载板块边界并加入场景 */
  async loadPlates() {
    const res = await fetch(`${BASE}data/plates.json`);
    if (!res.ok) throw new Error(`板块数据加载失败：${res.status}`);
    const geo = await res.json();
    const positions = [];
    const a = new THREE.Vector3();
    const b = new THREE.Vector3();
    const p = new THREE.Vector3();
    const prev = new THREE.Vector3();
    const R = 1.003;
    const pushLine = (coords) => {
      for (let i = 0; i < coords.length - 1; i++) {
        latLonToVector3(coords[i][1], coords[i][0], 1, a);
        latLonToVector3(coords[i + 1][1], coords[i + 1][0], 1, b);
        const angle = a.angleTo(b);
        const steps = Math.max(1, Math.ceil(angle / THREE.MathUtils.degToRad(1.2)));
        prev.copy(a);
        for (let s = 1; s <= steps; s++) {
          p.copy(a).lerp(b, s / steps).normalize();
          positions.push(prev.x * R, prev.y * R, prev.z * R, p.x * R, p.y * R, p.z * R);
          prev.copy(p);
        }
      }
    };
    for (const f of geo.features) {
      const g = f.geometry;
      if (!g) continue;
      if (g.type === 'LineString') pushLine(g.coordinates);
      else if (g.type === 'MultiLineString') g.coordinates.forEach(pushLine);
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    const material = new THREE.LineBasicMaterial({
      color: 0xffb060,
      transparent: true,
      opacity: 0.5,
      depthWrite: false
    });
    const lines = new THREE.LineSegments(geometry, material);
    lines.renderOrder = 2;
    lines.visible = false;
    this.scene.add(lines);
    this.plates = lines;
    return lines;
  }

  setPlatesVisible(visible) {
    if (this.plates) this.plates.visible = visible;
  }

  setAutoRotate(on) {
    this.controls.autoRotate = on;
    this.hooks.onAutoRotateChange?.(on);
  }

  /** 将画面中心水平偏移若干像素（正值向左），用于避让侧边栏 */
  setViewShift(px, immediate = false) {
    this.viewShiftTarget = px;
    if (immediate) this.viewShift = px;
  }

  /** 飞向指定经纬度 */
  flyTo(lat, lon, { distance = 1.85, duration } = {}) {
    const cam = this.camera;
    const startDir = cam.position.clone().normalize();
    const startDist = cam.position.length();
    const endDir = latLonToVector3(lat, lon, 1);
    const angle = startDir.angleTo(endDir);
    const q = new THREE.Quaternion().setFromUnitVectors(startDir, endDir);
    this.tween = {
      start: performance.now(),
      dur: duration ?? THREE.MathUtils.clamp(900 + angle * 650, 1000, 2800),
      startDir,
      startDist,
      endDist: distance,
      q,
      qId: new THREE.Quaternion()
    };
    this.setAutoRotate(false);
  }

  resetView() {
    const cam = this.camera;
    const startDir = cam.position.clone().normalize();
    const endDir = latLonToVector3(18, 125, 1);
    this.tween = {
      start: performance.now(),
      dur: 1200,
      startDir,
      startDist: cam.position.length(),
      endDist: 3.3,
      q: new THREE.Quaternion().setFromUnitVectors(startDir, endDir),
      qId: new THREE.Quaternion()
    };
  }

  get distance() {
    return this.camera.position.length();
  }

  resize() {
    const w = this.canvas.clientWidth || window.innerWidth;
    const h = this.canvas.clientHeight || window.innerHeight;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    if (this.renderer.getPixelRatio() !== dpr) this.renderer.setPixelRatio(dpr);
    this.width = w;
    this.height = h;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this._applyViewOffset();
  }

  _applyViewOffset() {
    const s = Math.round(this.viewShift);
    if (s === 0) this.camera.clearViewOffset();
    else this.camera.setViewOffset(this.width, this.height, s, 0, this.width, this.height);
    this.camera.updateProjectionMatrix();
  }

  /** 世界坐标 → 屏幕像素坐标；返回是否在镜头前方 */
  toScreen(vec, out) {
    _proj.copy(vec).project(this.camera);
    out.x = (_proj.x * 0.5 + 0.5) * this.width;
    out.y = (-_proj.y * 0.5 + 0.5) * this.height;
    return _proj.z < 1 && _proj.z > -1;
  }

  update(dt) {
    const cam = this.camera;

    if (this.tween) {
      const tw = this.tween;
      const t = Math.min((performance.now() - tw.start) / tw.dur, 1);
      const e = easeInOutCubic(t);
      const dir = tw.startDir.clone().applyQuaternion(tw.qId.clone().slerp(tw.q, e));
      cam.position.copy(dir.multiplyScalar(THREE.MathUtils.lerp(tw.startDist, tw.endDist, e)));
      cam.lookAt(0, 0, 0);
      if (t >= 1) this.tween = null;
    }
    this.controls.update();

    // 灯光跟随相机，保证可见半球始终被照亮
    cam.updateMatrixWorld();
    _right.setFromMatrixColumn(cam.matrixWorld, 0);
    _up.setFromMatrixColumn(cam.matrixWorld, 1);
    this.sun.position.copy(cam.position).addScaledVector(_right, -2.2).addScaledVector(_up, 1.7);

    if (this.clouds) {
      this.clouds.rotation.y += dt * 0.0035;
      // 拉近时淡化云层，避免低分辨率云图遮挡地表细节
      const dist = cam.position.length();
      this.clouds.material.opacity = THREE.MathUtils.clamp(THREE.MathUtils.mapLinear(dist, 1.3, 2.6, 0.14, 0.62), 0.14, 0.62);
    }

    // 画面中心偏移的平滑过渡
    if (Math.abs(this.viewShiftTarget - this.viewShift) > 0.5) {
      this.viewShift += (this.viewShiftTarget - this.viewShift) * Math.min(1, dt * 7);
      this._applyViewOffset();
    } else if (this.viewShift !== this.viewShiftTarget) {
      this.viewShift = this.viewShiftTarget;
      this._applyViewOffset();
    }

    this.halo.material.uniforms.uCamDist.value = cam.position.length();
  }

  render() {
    this.renderer.render(this.scene, this.camera);
  }
}
