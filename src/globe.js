import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';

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
const _tweenDir = new THREE.Vector3();
const _tweenQuat = new THREE.Quaternion();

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
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;
    this.renderer = renderer;
    this.canUseHighDetail = renderer.capabilities.maxTextureSize >= 8192;

    this.reducedMotion = typeof window.matchMedia === 'function'
      && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const lowPower = (navigator.hardwareConcurrency || 8) <= 4
      || (navigator.deviceMemory || 8) <= 4
      || this.canUseHighDetail === false;
    this.postProcessingEnabled = !lowPower;
    this.postPixelRatioCap = lowPower ? 1 : 1.5;
    this.rendererPixelRatioCap = lowPower ? 1 : 2;
    this._maxPostPixelRatio = this.postPixelRatioCap;
    this._maxRendererPixelRatio = this.rendererPixelRatioCap;
    this.qualityTier = lowPower ? 'performance' : 'auto';
    this._frameSamples = [];
    this._autoDegraded = false;
    this._introPlaying = false;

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
      if (this.tween?.intro) this._introPlaying = false;
      this.tween = null;
    });
    this.controls = controls;

    this._buildLights();
    this._buildStars();
    this._buildEarth();
    this._buildAtmosphere();
    this._setupPostProcessing();

    this.resize();

    // 画布尺寸变化时同步渲染尺寸，避免画布被拉伸而发虚
    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver(() => this.resize());
      this.resizeObserver.observe(canvas);
    }
  }

  _buildLights() {
    // 写实昼夜：较低环境光 + 固定方向太阳，产生真实的明暗交界
    this.ambient = new THREE.AmbientLight(0xbcd2f5, 0.55);
    this.sun = new THREE.DirectionalLight(0xfff4e6, 2.6);
    this.sunDir = new THREE.Vector3(1, 0.35, 0.4).normalize();
    this.scene.add(this.ambient, this.sun, this.sun.target);
  }

  _buildStars() {
    const count = 3600;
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
      // 少量亮星 + 大量暗星，形成层次；并带冷暖色差
      const bright = Math.random() > 0.92;
      const b = bright ? 0.9 + Math.random() * 0.1 : 0.18 + Math.random() * 0.5;
      const tint = Math.random();
      colors[i * 3] = b * (tint > 0.82 ? 1 : 0.88);
      colors[i * 3 + 1] = b * (0.88 + Math.random() * 0.1);
      colors[i * 3 + 2] = b * (tint < 0.25 ? 1 : 0.9);
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    const material = new THREE.PointsMaterial({
      size: 1.6,
      sizeAttenuation: false,
      vertexColors: true,
      transparent: true,
      opacity: 0.92,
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
    // 首屏只等 2K 地表贴图；法线、水体、云层、灯光和 4K/8K 地表在首帧后渐进补齐
    const critical = new THREE.LoadingManager(done);
    critical.onError = (url) => console.warn('贴图加载失败：', url);
    const anisotropy = this.renderer.capabilities.getMaxAnisotropy();

    const criticalTexture = new THREE.TextureLoader(critical).load(`${BASE}textures/earth_2k.jpg`);
    criticalTexture.colorSpace = THREE.SRGBColorSpace;
    criticalTexture.anisotropy = anisotropy;
    this.textures['2k'] = criticalTexture;
    this.currentColor = '2k';
    this.hdEnabled = false;

    this.earth = new THREE.Mesh(
      new THREE.SphereGeometry(1, 128, 128),
      new THREE.MeshPhongMaterial({
        map: criticalTexture,
        normalScale: new THREE.Vector2(0.55, 0.55),
        specular: new THREE.Color(0x2b3d52),
        shininess: 16
      })
    );
    this.scene.add(this.earth);

    this.clouds = new THREE.Mesh(
      new THREE.SphereGeometry(1.012, 64, 64),
      new THREE.MeshLambertMaterial({
        transparent: true,
        opacity: 0.62,
        depthWrite: false
      })
    );
    this.clouds.visible = false;
    this.clouds.renderOrder = 1;
    this.scene.add(this.clouds);

    // 第二层薄云：缓慢反向漂移，让云带具备层次但不抢地表细节
    this.cloudsHigh = new THREE.Mesh(
      new THREE.SphereGeometry(1.0145, 64, 64),
      new THREE.MeshLambertMaterial({
        transparent: true,
        opacity: 0.12,
        depthWrite: false
      })
    );
    this.cloudsHigh.visible = false;
    this.cloudsHigh.renderOrder = 1;
    this.scene.add(this.cloudsHigh);

    // 夜间城市灯光层：仅在背光半球显现，营造昼夜交界
    this.nightLights = new THREE.Mesh(
      new THREE.SphereGeometry(1.0008, 96, 96),
      new THREE.ShaderMaterial({
        uniforms: {
          uLights: { value: null },
          uSunDir: { value: new THREE.Vector3(1, 0, 0) }
        },
        vertexShader: /* glsl */ `
          varying vec2 vUv;
          varying vec3 vNormal;
          void main() {
            vUv = uv;
            vNormal = normalize(mat3(modelMatrix) * normal);
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }
        `,
        fragmentShader: /* glsl */ `
          uniform sampler2D uLights;
          uniform vec3 uSunDir;
          varying vec2 vUv;
          varying vec3 vNormal;
          void main() {
            // 背光面（dot<0）才显示灯光，晨昏线柔和过渡
            float night = smoothstep(0.12, -0.18, dot(normalize(vNormal), normalize(uSunDir)));
            vec3 lights = texture2D(uLights, vUv).rgb;
            float lum = max(lights.r, max(lights.g, lights.b));
            vec3 warm = mix(lights, vec3(1.0, 0.72, 0.42), 0.35);
            gl_FragColor = vec4(warm * 1.25, lum * night);
          }
        `,
        transparent: true,
        blending: THREE.AdditiveBlending,
        depthWrite: false
      })
    );
    this.nightLights.visible = false;
    this.nightLights.renderOrder = 1;
    this.scene.add(this.nightLights);

    // 等首帧画完再加载细节贴图，避免与首屏争抢带宽
    const scheduleEnhance = () => {
      if (typeof requestIdleCallback === 'function') {
        requestIdleCallback(() => this._loadEnhancedTextures(), { timeout: 1500 });
      } else {
        setTimeout(() => this._loadEnhancedTextures(), 200);
      }
    };
    requestAnimationFrame(() => requestAnimationFrame(scheduleEnhance));
  }

  /** 首帧之后的渐进式贴图升级：4K 地表、法线、水体、云层和夜间灯光 */
  _loadEnhancedTextures() {
    if (this._enhancedStarted) return;
    this._enhancedStarted = true;
    const anisotropy = this.renderer.capabilities.getMaxAnisotropy();
    const loader = new THREE.TextureLoader();
    const load = (file, srgb, onLoad) => {
      loader.load(
        `${BASE}textures/${file}`,
        (texture) => {
          if (srgb) texture.colorSpace = THREE.SRGBColorSpace;
          texture.anisotropy = anisotropy;
          onLoad(texture);
        },
        undefined,
        () => console.warn(`贴图加载失败：${file}`)
      );
    };

    load('earth_4k.jpg', true, (texture) => {
      this.textures['4k'] = texture;
      if (this.currentColor === '2k') this._applyColorTexture('4k');
    });
    load('earth_normal_2048.jpg', false, (texture) => {
      this.earth.material.normalMap = texture;
      this.earth.material.needsUpdate = true;
    });
    load('earth_water_4k.webp', false, (texture) => {
      this.earth.material.specularMap = texture;
      this.earth.material.needsUpdate = true;
    });
    load('earth_clouds_2k.webp', true, (texture) => {
      this.clouds.material.map = texture;
      this.clouds.material.needsUpdate = true;
      this.clouds.visible = true;
      // 第二层云共用同一张源贴图，只改偏移，避免第二次下载/解码 4K 云图
      const high = texture.clone();
      high.wrapS = THREE.RepeatWrapping;
      high.offset.x = 0.36;
      high.needsUpdate = true;
      this.cloudsHigh.material.map = high;
      this.cloudsHigh.material.needsUpdate = true;
      this.cloudsHigh.visible = true;
    });
    load('earth_lights_2048.png', true, (texture) => {
      this.nightLights.material.uniforms.uLights.value = texture;
      this.nightLights.material.needsUpdate = true;
      this.nightLights.visible = true;
    });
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
      new THREE.SphereGeometry(1.0015, 96, 96),
      new THREE.ShaderMaterial({
        uniforms: {
          uColor: { value: new THREE.Color(0x6fb6ff) },
          uWarm: { value: new THREE.Color(0xff9a5e) },
          uSunPosition: { value: new THREE.Vector3(-3, 2, 3) }
        },
        vertexShader: /* glsl */ `
          uniform vec3 uSunPosition;
          varying vec3 vNormal;
          varying vec3 vViewPos;
          varying vec3 vWorldNormal;
          varying vec3 vSunDir;
          void main() {
            vec4 mv = modelViewMatrix * vec4(position, 1.0);
            vViewPos = -mv.xyz;
            vNormal = normalize(normalMatrix * normal);
            vWorldNormal = normalize(mat3(modelMatrix) * normal);
            vSunDir = normalize(uSunPosition);
            gl_Position = projectionMatrix * mv;
          }
        `,
        fragmentShader: /* glsl */ `
          uniform vec3 uColor;
          uniform vec3 uWarm;
          varying vec3 vNormal;
          varying vec3 vViewPos;
          varying vec3 vWorldNormal;
          varying vec3 vSunDir;
          void main() {
            float f = 1.0 - max(dot(normalize(vNormal), normalize(vViewPos)), 0.0);
            float sun = max(dot(normalize(vWorldNormal), normalize(vSunDir)), 0.0);
            // 晨昏线窄带偏暖，向阳面冷蓝，夜侧保留极淡的余辉
            float twilight = smoothstep(0.0, 0.18, sun) * (1.0 - smoothstep(0.24, 0.72, sun));
            float a = pow(f, 3.5) * (0.48 + sun * 0.24);
            vec3 cool = mix(vec3(0.20, 0.40, 0.72), uColor, 0.85);
            vec3 col = mix(cool, uWarm, twilight * 0.72);
            gl_FragColor = vec4(col * a, 1.0);
          }
        `,
        blending: THREE.AdditiveBlending,
        transparent: true,
        depthWrite: false
      })
    );
    rim.renderOrder = 2;
    this.scene.add(rim);
    this.rim = rim;

    // 地球外侧的大气辉光
    this.atmosphereRadius = 1.17;
    const halo = new THREE.Mesh(
      new THREE.SphereGeometry(this.atmosphereRadius, 96, 96),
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
            float a = pow(t, 3.4) * 0.55;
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

  _setupPostProcessing() {
    const composer = new EffectComposer(this.renderer);
    composer.addPass(new RenderPass(this.scene, this.camera));
    const bloom = new UnrealBloomPass(
      new THREE.Vector2(this.width || window.innerWidth, this.height || window.innerHeight),
      0.24,
      0.45,
      0.86
    );
    composer.addPass(bloom);
    composer.addPass(new OutputPass());
    this.composer = composer;
    this.bloomPass = bloom;
    this.postProcessingAvailable = true;
  }

  /** 电影光影降级开关：关闭后直接走 renderer.render */
  enablePostProcessing(enabled) {
    if (!this.composer) return false;
    this.postProcessingEnabled = Boolean(enabled);
    return this.postProcessingEnabled;
  }

  /** 按实测帧耗时动态升降渲染分辨率；持续过慢才关闭后处理 */
  autoDegrade(dt) {
    if (this.qualityTier !== 'auto' || !this.composer) return false;
    this._frameSamples.push(dt);
    if (this._frameSamples.length < 60) return false;
    const avg = this._frameSamples.reduce((a, b) => a + b, 0) / this._frameSamples.length;
    this._frameSamples = [];
    if (avg > 0.026 && this.postPixelRatioCap > 1) {
      this.postPixelRatioCap = Math.max(1, this.postPixelRatioCap - 0.25);
      this.rendererPixelRatioCap = Math.max(1, this.rendererPixelRatioCap - 0.25);
      this.resize();
      return true;
    }
    if (avg > 0.034 && this.postProcessingEnabled) {
      this.qualityTier = 'performance';
      this._autoDegraded = true;
      this.enablePostProcessing(false);
      this.resize();
      console.warn('检测到帧率偏低，已自动切换到性能渲染模式。');
      return true;
    }
    if (avg < 0.014 && this.postPixelRatioCap < this._maxPostPixelRatio) {
      this.postPixelRatioCap = Math.min(this._maxPostPixelRatio, this.postPixelRatioCap + 0.25);
      this.rendererPixelRatioCap = Math.min(this._maxRendererPixelRatio, this.rendererPixelRatioCap + 0.25);
      this.resize();
    }
    return false;
  }

  /** 首屏由远及近的开场运镜；尊重 reduced-motion */
  playIntro() {
    if (this.reducedMotion || this._introPlaying || this.tween) return false;
    const restoreAutoRotate = this.controls.autoRotate;
    const startDir = latLonToVector3(8, 142, 1).normalize();
    const endDir = latLonToVector3(18, 125, 1).normalize();
    this._introPlaying = true;
    this.setAutoRotate(false);
    this.camera.position.copy(startDir).multiplyScalar(4.45);
    this.camera.lookAt(0, 0, 0);
    this.tween = {
      start: performance.now(),
      dur: 3400,
      startDir,
      startDist: 4.45,
      endDist: 3.3,
      q: new THREE.Quaternion().setFromUnitVectors(startDir, endDir),
      qId: new THREE.Quaternion(),
      intro: true,
      restoreAutoRotateAfterTween: restoreAutoRotate
    };
    return true;
  }

  resize() {
    const w = this.canvas.clientWidth || window.innerWidth;
    const h = this.canvas.clientHeight || window.innerHeight;
    const dpr = Math.min(window.devicePixelRatio || 1, this.rendererPixelRatioCap || 2);
    if (this.renderer.getPixelRatio() !== dpr) this.renderer.setPixelRatio(dpr);
    this.width = w;
    this.height = h;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    if (this.composer) {
      this.composer.setPixelRatio(Math.min(dpr, this.postPixelRatioCap));
      this.composer.setSize(w, h);
    }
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
      _tweenQuat.copy(tw.qId).slerp(tw.q, e);
      _tweenDir.copy(tw.startDir).applyQuaternion(_tweenQuat)
        .multiplyScalar(THREE.MathUtils.lerp(tw.startDist, tw.endDist, e));
      cam.position.copy(_tweenDir);
      cam.lookAt(0, 0, 0);
      if (t >= 1) {
        this.tween = null;
        if (tw.intro) this._introPlaying = false;
        if (tw.restoreAutoRotateAfterTween !== undefined) {
          this.setAutoRotate(tw.restoreAutoRotateAfterTween);
        }
      }
    }
    this.controls.update();

    // 太阳方向固定在世界空间（缓慢自转），产生真实昼夜交界
    cam.updateMatrixWorld();
    this.sunDir.applyAxisAngle(THREE.Object3D.DEFAULT_UP, dt * 0.02).normalize();
    this.sun.position.copy(this.sunDir).multiplyScalar(5);
    this.sun.target.position.set(0, 0, 0);
    if (this.rim) this.rim.material.uniforms.uSunPosition.value.copy(this.sun.position);
    if (this.nightLights) this.nightLights.material.uniforms.uSunDir.value.copy(this.sunDir);

    const dist = cam.position.length();
    if (this.clouds) {
      this.clouds.rotation.y += this.reducedMotion ? 0 : dt * 0.0035;
      // 拉近时淡化云层，避免低分辨率云图遮挡地表细节
      this.clouds.material.opacity = THREE.MathUtils.clamp(
        THREE.MathUtils.mapLinear(dist, 1.3, 2.6, 0.14, 0.62),
        0.14,
        0.62
      );
    }
    if (this.cloudsHigh) {
      this.cloudsHigh.rotation.y -= this.reducedMotion ? 0 : dt * 0.0022;
      this.cloudsHigh.material.opacity = THREE.MathUtils.clamp(
        THREE.MathUtils.mapLinear(dist, 1.3, 2.6, 0.03, 0.14),
        0.03,
        0.14
      );
    }

    // 画面中心偏移的平滑过渡
    if (Math.abs(this.viewShiftTarget - this.viewShift) > 0.5) {
      this.viewShift += (this.viewShiftTarget - this.viewShift) * Math.min(1, dt * 7);
      this._applyViewOffset();
    } else if (this.viewShift !== this.viewShiftTarget) {
      this.viewShift = this.viewShiftTarget;
      this._applyViewOffset();
    }

    if (this.halo) this.halo.material.uniforms.uCamDist.value = dist;
  }

  render() {
    if (this.composer && this.postProcessingEnabled) this.composer.render();
    else this.renderer.render(this.scene, this.camera);
  }
}
