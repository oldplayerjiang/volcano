import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { haversineKm } from './coords.js';
import { CUTAWAY_GLSL_PARS, PlanetaryCutaway } from './planetaryCutaway.js';

const BASE = import.meta.env.BASE_URL;

const CINEMA_GRADE_SHADER = {
  uniforms: {
    tDiffuse: { value: null },
    uTime: { value: 0 },
    uResolution: { value: new THREE.Vector2(1280, 720) },
    uStrength: { value: 1 }
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uTime;
    uniform vec2 uResolution;
    uniform float uStrength;
    varying vec2 vUv;
    float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
    void main() {
      vec2 uv = vUv;
      vec2 c = uv - 0.5;
      float r2 = dot(c, c);
      // 边缘 0.5px 微色差
      vec2 off = c * r2 * 0.004;
      vec3 col;
      col.r = texture2D(tDiffuse, uv + off).r;
      col.g = texture2D(tDiffuse, uv).g;
      col.b = texture2D(tDiffuse, uv - off).b;
      // 冷暖分离 filmic grade：暗部青蓝、亮部暖橙
      float lum = dot(col, vec3(0.2126, 0.7152, 0.0722));
      vec3 shadowTint = vec3(0.95, 0.99, 1.06);
      vec3 highlightTint = vec3(1.05, 1.01, 0.95);
      col *= mix(shadowTint, highlightTint, smoothstep(0.12, 0.78, lum));
      col = pow(max(col, 0.0), vec3(0.98, 1.0, 1.02));
      // 暗角
      float vig = 1.0 - smoothstep(0.22, 0.86, r2) * 0.34;
      col *= vig;
      // 极低强度动态胶片颗粒，随亮度自适应
      float grain = (hash(uv * uResolution + fract(uTime) * 137.0) - 0.5) * 0.022;
      col += grain * (0.35 + (1.0 - lum) * 0.65);
      gl_FragColor = vec4(mix(texture2D(tDiffuse, uv).rgb, col, uStrength), 1.0);
    }
`,
};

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

/** 三维单位向量 → 经纬度 */
export function vector3ToLatLon(vec) {
  const v = _latLonVec.copy(vec).normalize();
  const lat = THREE.MathUtils.radToDeg(Math.asin(THREE.MathUtils.clamp(v.y, -1, 1)));
  const lon = THREE.MathUtils.radToDeg(Math.atan2(-v.z, v.x));
  return { lat, lon };
}

const easeInOutCubic = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

const _proj = new THREE.Vector3();
const _tweenDir = new THREE.Vector3();
const _tweenQuat = new THREE.Quaternion();
const _tmpVec = new THREE.Vector3();
const _raycaster = new THREE.Raycaster();
const _ndc = new THREE.Vector2();
const _earthSphere = new THREE.Sphere(new THREE.Vector3(0, 0, 0), 1);
const _hitPoint = new THREE.Vector3();
const _latLonVec = new THREE.Vector3();

export class Globe {
  /**
   * @param {HTMLCanvasElement} canvas
   * @param {{ onReady?: () => void, onAutoRotateChange?: (on: boolean) => void, onHighDetailChange?: (on: boolean) => void, onFlyStart?: (angle: number) => void, onLensChange?: (lens: string) => void }} [hooks]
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
    this.currentColor = '2k';
    this.canUseHighDetail = false;
    this.hdEnabled = false;
    this._highDetailLoading = false;
    this._enhancedStarted = false;
    this._platesPromise = null;
    this.elapsed = 0;
    this.plateSamples = [];
    this.sunAutoOrbit = true;
    this.sunAngle = 0.42;
    this.lens = 'orbit'; // 'orbit' | 'magma' | 'relief'
    this._lensMix = { magma: 0, relief: 0 };
    this._lensTarget = { magma: 0, relief: 0 };
    this._climateState = { nhAod: 0, shAod: 0, coolingC: 0 };
    this._climateTarget = { nhAod: 0, shAod: 0, coolingC: 0 };
    this._externalCameraActive = false;
    this.userData = {};

    const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;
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
    this.camera = new THREE.PerspectiveCamera(38, 1, 0.1, 240);
    latLonToVector3(16, 134, 3.22, this.camera.position);
    this.camera.lookAt(0, 0, 0);

    const controls = new OrbitControls(this.camera, canvas);
    controls.enablePan = false;
    controls.enableDamping = true;
    controls.dampingFactor = 0.075;
    controls.minDistance = 1.3;
    controls.maxDistance = 4.8;
    controls.rotateSpeed = 0.42;
    controls.zoomSpeed = 0.72;
    controls.autoRotate = true;
    controls.autoRotateSpeed = 0.28;
    controls.addEventListener('start', () => {
      if (this.tween?.intro) {
        this._introPlaying = false;
        // 开场动画被打断时恢复此前临时关闭的自动旋转
        if (this.tween.restoreAutoRotateAfterTween !== undefined) {
          this.setAutoRotate(this.tween.restoreAutoRotateAfterTween);
        }
      }
      this.tween = null;
    });
    this.controls = controls;

    this._buildLights();
    this._buildCosmos();
    this.cutaway = new PlanetaryCutaway(this);
    this._buildEarth();
    this._buildAtmosphere();
    this._buildAurora();
    this._buildGraticule();
    this._buildArcGroup();
    this._setupPostProcessing();

    this.resize();

    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver(() => this.resize());
      this.resizeObserver.observe(canvas);
    }
  }

  _buildLights() {
    this.ambient = new THREE.AmbientLight(0xbcd4f8, 0.54);
    this.sun = new THREE.DirectionalLight(0xfff4e6, 2.8);
    this.sunDir = new THREE.Vector3(0.92, 0.28, 0.46).normalize();
    this.sunAngle = Math.atan2(this.sunDir.z, this.sunDir.x);
    this.scene.add(this.ambient, this.sun, this.sun.target);
  }

  _buildCosmos() {
    const nebula = new THREE.Mesh(
      new THREE.SphereGeometry(96, 48, 32),
      new THREE.ShaderMaterial({
        side: THREE.BackSide,
        depthWrite: false,
        uniforms: {
          uTime: { value: 0 },
          uMagmaMode: { value: 0 }
        },
        vertexShader: /* glsl */ `
          varying vec3 vDir;
          void main() {
            vDir = normalize(position);
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }
        `,
        fragmentShader: /* glsl */ `
          varying vec3 vDir;
          uniform float uTime;
          uniform float uMagmaMode;

          float hash(vec3 p) {
            p = fract(p * 0.3183099 + vec3(0.1, 0.2, 0.3));
            p *= 17.0;
            return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
          }

          float noise(vec3 x) {
            vec3 i = floor(x);
            vec3 f = fract(x);
            f = f * f * (3.0 - 2.0 * f);
            return mix(
              mix(mix(hash(i + vec3(0,0,0)), hash(i + vec3(1,0,0)), f.x),
                  mix(hash(i + vec3(0,1,0)), hash(i + vec3(1,1,0)), f.x), f.y),
              mix(mix(hash(i + vec3(0,0,1)), hash(i + vec3(1,0,1)), f.x),
                  mix(hash(i + vec3(0,1,1)), hash(i + vec3(1,1,1)), f.x), f.y),
              f.z
            );
          }

          float fbm(vec3 p) {
            float v = 0.0;
            float a = 0.5;
            for (int i = 0; i < 4; i++) {
              v += a * noise(p);
              p = p * 2.04 + vec3(1.7, -1.2, 0.9);
              a *= 0.5;
            }
            return v;
          }

          void main() {
            vec3 d = normalize(vDir);
            vec3 galNormal = normalize(vec3(0.28, 0.84, -0.46));
            float plane = 1.0 - abs(dot(d, galNormal));
            float band = pow(clamp(plane, 0.0, 1.0), 5.5);
            float n1 = fbm(d * 3.6);
            float n2 = fbm(d * 8.2 + vec3(2.4));
            float dust = smoothstep(0.35, 0.78, n2);

            vec3 deepBg = mix(vec3(0.006, 0.011, 0.022), vec3(0.014, 0.007, 0.009), uMagmaMode);
            vec3 cyanCloud = mix(vec3(0.045, 0.13, 0.26), vec3(0.20, 0.055, 0.025), uMagmaMode) * band * n1 * 1.1;
            vec3 warmCore = vec3(0.22, 0.10, 0.06) * pow(band, 1.8) * (1.0 - dust * 0.55) * n1;
            vec3 col = deepBg + cyanCloud + warmCore;
            gl_FragColor = vec4(col, 1.0);
          }
        `
      })
    );
    nebula.frustumCulled = false;
    nebula.renderOrder = -2;
    this.scene.add(nebula);
    this.nebula = nebula;

    const count = 4600;
    const positions = new Float32Array(count * 3);
    const colors = new Float32Array(count * 3);
    const phases = new Float32Array(count);
    const sizes = new Float32Array(count);
    const galNormal = new THREE.Vector3(0.28, 0.84, -0.46).normalize();
    for (let i = 0; i < count; i++) {
      const u = Math.random();
      const v = Math.random();
      const theta = 2 * Math.PI * u;
      const phi = Math.acos(2 * v - 1);
      _tmpVec.set(
        Math.sin(phi) * Math.cos(theta),
        Math.cos(phi),
        Math.sin(phi) * Math.sin(theta)
      );
      if (i < count * 0.32) {
        const proj = _tmpVec.dot(galNormal);
        _tmpVec.addScaledVector(galNormal, -proj * 0.76).normalize();
      }
      const r = 78;
      positions[i * 3] = _tmpVec.x * r;
      positions[i * 3 + 1] = _tmpVec.y * r;
      positions[i * 3 + 2] = _tmpVec.z * r;

      const bright = Math.random() > 0.91;
      const b = bright ? 0.88 + Math.random() * 0.12 : 0.16 + Math.random() * 0.5;
      const tint = Math.random();
      colors[i * 3] = b * (tint > 0.76 ? 1.0 : 0.85);
      colors[i * 3 + 1] = b * (0.88 + Math.random() * 0.1);
      colors[i * 3 + 2] = b * (tint < 0.34 ? 1.0 : 0.86);
      phases[i] = Math.random() * Math.PI * 2;
      sizes[i] = bright ? 2.0 + Math.random() * 1.1 : 1.05 + Math.random() * 0.85;
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute('aColor', new THREE.BufferAttribute(colors, 3));
    geometry.setAttribute('aPhase', new THREE.BufferAttribute(phases, 1));
    geometry.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));

    const starMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uPixelRatio: { value: this.renderer.getPixelRatio() }
      },
      vertexShader: /* glsl */ `
        attribute vec3 aColor;
        attribute float aPhase;
        attribute float aSize;
        uniform float uTime;
        uniform float uPixelRatio;
        varying vec3 vColor;
        varying float vTwinkle;
        void main() {
          vColor = aColor;
          vTwinkle = 0.78 + 0.22 * sin(uTime * 1.7 + aPhase);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          gl_PointSize = aSize * uPixelRatio;
        }
      `,
      fragmentShader: /* glsl */ `
        varying vec3 vColor;
        varying float vTwinkle;
        void main() {
          float d = length(gl_PointCoord - 0.5) * 2.0;
          float a = (1.0 - smoothstep(0.1, 1.0, d)) * vTwinkle;
          if (a < 0.02) discard;
          gl_FragColor = vec4(vColor, a);
        }
      `,
      transparent: true,
      depthWrite: false
    });
    const stars = new THREE.Points(geometry, starMat);
    stars.frustumCulled = false;
    stars.renderOrder = -1;
    this.scene.add(stars);
    this.stars = stars;

    const sunSpriteMat = new THREE.ShaderMaterial({
      uniforms: {
        uColorCore: { value: new THREE.Color(0xfff8ea) },
        uColorHalo: { value: new THREE.Color(0xff8c42) }
      },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          vec4 mvCenter = modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0);
          mvCenter.xy += position.xy * 11.5;
          gl_Position = projectionMatrix * mvCenter;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 uColorCore;
        uniform vec3 uColorHalo;
        varying vec2 vUv;
        void main() {
          vec2 p = (vUv - 0.5) * 2.0;
          float r = length(p);
          float core = exp(-r * r * 42.0);
          float corona = exp(-r * 3.8) * 0.55;
          float rays = exp(-abs(p.x) * 26.0) * exp(-r * 2.6) * 0.35
                     + exp(-abs(p.y) * 32.0) * exp(-r * 3.0) * 0.22;
          vec3 col = uColorCore * (core + rays * 0.6) + uColorHalo * (corona + rays * 0.4);
          float a = clamp(core + corona + rays, 0.0, 1.0);
          if (a < 0.004) discard;
          gl_FragColor = vec4(col * a, 1.0);
        }
      `,
      blending: THREE.AdditiveBlending,
      transparent: true,
      depthWrite: false
    });
    this.sunDisc = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), sunSpriteMat);
    this.sunDisc.frustumCulled = false;
    this.sunDisc.renderOrder = 0;
    this.scene.add(this.sunDisc);
  }

  _buildEarth() {
    let settled = false;
    const done = () => {
      if (settled) return;
      settled = true;
      this.hooks.onReady?.();
    };
    const critical = new THREE.LoadingManager(done);
    critical.onError = (url) => console.warn('贴图加载失败：', url);
    const anisotropy = this.renderer.capabilities.getMaxAnisotropy();

    const criticalTexture = new THREE.TextureLoader(critical).load(`${BASE}textures/earth_2k.jpg`);
    criticalTexture.colorSpace = THREE.SRGBColorSpace;
    criticalTexture.anisotropy = anisotropy;
    this.textures['2k'] = criticalTexture;
    this.currentColor = '2k';
    this.hdEnabled = false;

    // 定制行星着色器增强：支持海面暖金日耀高光 + 黑曜地幔透视透镜 (uMagmaLens) + 全域科考照明 (uReliefLens)
    const earthMat = new THREE.MeshPhongMaterial({
      map: criticalTexture,
      normalScale: new THREE.Vector2(0.68, 0.68),
      specular: new THREE.Color(0x4f7298),
      shininess: 28
    });

    this.earthUniforms = {
      ...this.cutaway.sharedUniforms,
      uMagmaLens: { value: 0 },
      uReliefLens: { value: 0 },
      uClimateCooling: { value: 0 },
      uNhAerosol: { value: 0 },
      uShAerosol: { value: 0 },
      uTime: { value: 0 },
      uSunWorld: { value: this.sunDir.clone() },
      uWaterMask: { value: null },
      uHasWaterMask: { value: 0 }
    };

    earthMat.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, this.earthUniforms);
      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          `#include <common>
           varying vec3 vWorldPos;
           varying vec3 vWorldNorm;`
        )
        .replace(
          '#include <worldpos_vertex>',
          `#include <worldpos_vertex>
           vec4 wp = modelMatrix * vec4(transformed, 1.0);
           vWorldPos = wp.xyz;
           vWorldNorm = normalize(mat3(modelMatrix) * objectNormal);`
        );

      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>
           ${CUTAWAY_GLSL_PARS}
           uniform float uMagmaLens;
           uniform float uReliefLens;
           uniform float uClimateCooling;
           uniform float uNhAerosol;
           uniform float uShAerosol;
           uniform float uTime;
           uniform vec3 uSunWorld;
           uniform sampler2D uWaterMask;
           uniform float uHasWaterMask;
           varying vec3 vWorldPos;
           varying vec3 vWorldNorm;

           float magmaHash(vec3 p) {
             p = fract(p * 0.3183099 + 0.1);
             p *= 17.0;
             return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
           }
           float magmaNoise(vec3 x) {
             vec3 i = floor(x);
             vec3 f = fract(x);
             f = f * f * (3.0 - 2.0 * f);
             return mix(
               mix(mix(magmaHash(i), magmaHash(i + vec3(1,0,0)), f.x),
                   mix(magmaHash(i + vec3(0,1,0)), magmaHash(i + vec3(1,1,0)), f.x), f.y),
               mix(mix(magmaHash(i + vec3(0,0,1)), magmaHash(i + vec3(1,0,1)), f.x),
                   mix(magmaHash(i + vec3(0,1,1)), magmaHash(i + vec3(1,1,1)), f.x), f.y),
               f.z
             );
           }`
        )
        .replace(
          '#include <dithering_fragment>',
          `if (isInsideCutawayWedge(vWorldPos)) discard;
           #include <dithering_fragment>
           vec3 baseTex = texture2D(map, vMapUv).rgb;
           float waterVal = uHasWaterMask > 0.5 ? texture2D(uWaterMask, vMapUv).r : clamp((baseTex.b - baseTex.r) * 2.5, 0.0, 1.0);
           float landMask = 1.0 - smoothstep(0.25, 0.65, waterVal);
           vec3 viewDirW = normalize(cameraPosition - vWorldPos);
           vec3 sunDirW = normalize(uSunWorld);
           vec3 normW = normalize(vWorldNorm);

           // 1) 写实海面太阳金辉走廊 (Solar Sun-Glint)
           vec3 halfW = normalize(sunDirW + viewDirW);
           float glint = pow(max(dot(normW, halfW), 0.0), 96.0) * smoothstep(0.3, 0.8, waterVal) * max(dot(normW, sunDirW), 0.0);
           gl_FragColor.rgb += vec3(1.0, 0.82, 0.56) * glint * 0.52 * (1.0 - uMagmaLens);

           // 2) 全域科考地形透镜：消除背光黑夜遮挡，强化山脉与海沟高程对比
           if (uReliefLens > 0.001) {
             vec3 reliefCol = mix(baseTex * 1.12, vec3(0.10, 0.22, 0.36) + baseTex * 0.82, 0.18);
             reliefCol *= (0.82 + 0.32 * max(dot(normW, viewDirW), 0.0));
             gl_FragColor.rgb = mix(gl_FragColor.rgb, reliefCol, uReliefLens);
           }

           // 3) 黑曜地幔透视透镜 (Obsidian Magma Core X-Ray)
           if (uMagmaLens > 0.001) {
             float lum = dot(baseTex, vec3(0.299, 0.587, 0.114));
             vec3 abyssOcean = vec3(0.012, 0.018, 0.032) + vec3(0.01, 0.035, 0.06) * lum;
             vec3 basaltLand = vec3(0.042, 0.038, 0.046) + vec3(0.14, 0.085, 0.065) * pow(lum, 1.35);
             vec3 obsidian = mix(abyssOcean, basaltLand, landMask);

             float coastEdge = landMask * (1.0 - landMask) * 4.0;
             obsidian += vec3(0.55, 0.20, 0.08) * coastEdge * 0.42;

             vec3 np = vWorldPos * 5.4;
             float nA = magmaNoise(np + vec3(0.0, uTime * 0.06, 0.0));
             float nB = magmaNoise(np * 2.3 - vec3(uTime * 0.04));
             float vein = pow(1.0 - abs(nA - 0.5) * 2.0, 7.0) * nB;
             obsidian += vec3(1.0, 0.32, 0.08) * vein * (0.32 + 0.45 * landMask);

             float fresnel = pow(1.0 - max(dot(normW, viewDirW), 0.0), 3.0);
             obsidian += vec3(0.75, 0.22, 0.07) * fresnel * 0.28;

             gl_FragColor.rgb = mix(gl_FragColor.rgb, obsidian, uMagmaLens);
           }

           // 4) 行星气候沙盒：平流层硫酸盐气溶胶帷幕与火山严冬冰盖推进
           float totalAod = uNhAerosol + uShAerosol;
           if (totalAod > 0.004 || uClimateCooling > 0.02) {
             float hemiW = smoothstep(-0.22, 0.22, normW.y);
             float localAod = mix(uShAerosol, uNhAerosol, hemiW);
             float latAbs = abs(asin(clamp(normW.y, -1.0, 1.0)));
             float zonalBand = 0.72 + 0.28 * sin(latAbs * 18.0 - uTime * 0.4 + magmaNoise(vWorldPos * 4.0 + vec3(uTime * 0.08, 0.0, 0.0)) * 2.6);
             float veil = clamp(localAod * 0.52 * zonalBand, 0.0, 0.68);
             // 太阳直射削减 + 平流层灰蓝紫硫酸盐气溶胶漫射雾层
             gl_FragColor.rgb *= (1.0 - veil * 0.36);
             vec3 sulfateTint = mix(vec3(0.68, 0.76, 0.88), vec3(0.82, 0.54, 0.78), smoothstep(-0.22, 0.16, dot(normW, sunDirW)) * (1.0 - smoothstep(0.16, 0.5, dot(normW, sunDirW))));
             gl_FragColor.rgb = mix(gl_FragColor.rgb, sulfateTint, veil * 0.38);

             // 火山严冬陆地霜冻/冰雪反照率向中低纬推进
             float coolNorm = clamp(uClimateCooling / 4.2, 0.0, 1.0);
             float frostLat = mix(1.18, 0.46, coolNorm);
             float frost = smoothstep(frostLat - 0.18, frostLat + 0.12, latAbs + magmaNoise(vWorldPos * 9.0) * 0.1) * landMask * smoothstep(0.08, 0.9, uClimateCooling);
             gl_FragColor.rgb = mix(gl_FragColor.rgb, vec3(0.84, 0.91, 0.98), clamp(frost * 0.72, 0.0, 0.78));
           }

           // 5) 三维地核解剖切口处的炽热岩石圈焦边
           float cutRim = cutawayEdgeGlow(vWorldPos);
           if (cutRim > 0.001) {
             gl_FragColor.rgb += vec3(1.0, 0.48, 0.14) * cutRim * 0.95;
           }`
        );
    };

    this.earth = new THREE.Mesh(new THREE.SphereGeometry(1, 128, 128), earthMat);
    this.scene.add(this.earth);

    const patchCloudCutaway = (mat) => {
      mat.onBeforeCompile = (shader) => {
        Object.assign(shader.uniforms, this.cutaway.sharedUniforms);
        shader.vertexShader = shader.vertexShader
          .replace('#include <common>', '#include <common>\nvarying vec3 vCutWorldPos;')
          .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvCutWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;');
        shader.fragmentShader = shader.fragmentShader
          .replace('#include <common>', `#include <common>\n${CUTAWAY_GLSL_PARS}\nvarying vec3 vCutWorldPos;`)
          .replace('#include <dithering_fragment>', 'if (isInsideCutawayWedge(vCutWorldPos)) discard;\n#include <dithering_fragment>');
      };
      return mat;
    };

    this.clouds = new THREE.Mesh(
      new THREE.SphereGeometry(1.012, 64, 64),
      patchCloudCutaway(new THREE.MeshLambertMaterial({
        transparent: true,
        opacity: 0.58,
        depthWrite: false
      }))
    );
    this.clouds.visible = false;
    this.clouds.renderOrder = 1;
    this.scene.add(this.clouds);

    this.cloudsHigh = new THREE.Mesh(
      new THREE.SphereGeometry(1.0145, 64, 64),
      patchCloudCutaway(new THREE.MeshLambertMaterial({
        transparent: true,
        opacity: 0.12,
        depthWrite: false
      }))
    );
    this.cloudsHigh.visible = false;
    this.cloudsHigh.renderOrder = 1;
    this.scene.add(this.cloudsHigh);

    this.nightLights = new THREE.Mesh(
      new THREE.SphereGeometry(1.0008, 96, 96),
      new THREE.ShaderMaterial({
        uniforms: {
          ...this.cutaway.sharedUniforms,
          uLights: { value: null },
          uSunDir: { value: new THREE.Vector3(1, 0, 0) },
          uFade: { value: 1 }
        },
        vertexShader: /* glsl */ `
          varying vec2 vUv;
          varying vec3 vNormal;
          varying vec3 vWorldPos;
          void main() {
            vUv = uv;
            vec4 wp = modelMatrix * vec4(position, 1.0);
            vWorldPos = wp.xyz;
            vNormal = normalize(mat3(modelMatrix) * normal);
            gl_Position = projectionMatrix * viewMatrix * wp;
          }
        `,
        fragmentShader: /* glsl */ `
          ${CUTAWAY_GLSL_PARS}
          uniform sampler2D uLights;
          uniform vec3 uSunDir;
          uniform float uFade;
          varying vec2 vUv;
          varying vec3 vNormal;
          varying vec3 vWorldPos;
          void main() {
            if (isInsideCutawayWedge(vWorldPos)) discard;
            float night = smoothstep(0.14, -0.2, dot(normalize(vNormal), normalize(uSunDir)));
            vec3 lights = texture2D(uLights, vUv).rgb;
            float lum = max(lights.r, max(lights.g, lights.b));
            vec3 warm = mix(lights, vec3(1.0, 0.74, 0.42), 0.4);
            gl_FragColor = vec4(warm * 1.35, lum * night * uFade);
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

    const scheduleEnhance = () => {
      if (typeof requestIdleCallback === 'function') {
        requestIdleCallback(() => this._loadEnhancedTextures(), { timeout: 1500 });
      } else {
        setTimeout(() => this._loadEnhancedTextures(), 200);
      }
    };
    requestAnimationFrame(() => requestAnimationFrame(scheduleEnhance));
  }

  _loadEnhancedTextures() {
    if (this._enhancedStarted) return;
    this._enhancedStarted = true;
    const anisotropy = this.renderer.capabilities.getMaxAnisotropy();
    const loader = new THREE.TextureLoader();
    const load = (file, srgb, onLoad, onFail) => {
      loader.load(
        `${BASE}textures/${file}`,
        (texture) => {
          if (srgb) texture.colorSpace = THREE.SRGBColorSpace;
          texture.anisotropy = anisotropy;
          onLoad(texture);
        },
        undefined,
        () => {
          if (onFail) onFail();
          else console.warn(`贴图加载失败：${file}`);
        }
      );
    };

    load('earth_4k.jpg', true, (texture) => {
      this.textures['4k'] = texture;
      if (this.currentColor === '2k' && !this.hdEnabled) this._applyColorTexture('4k');
    });
    load('earth_normal_2048.jpg', false, (texture) => {
      this.earth.material.normalMap = texture;
      this.earth.material.needsUpdate = true;
    });
    load('earth_water_4k.webp', false, (texture) => {
      this.earth.material.specularMap = texture;
      this.earthUniforms.uWaterMask.value = texture;
      this.earthUniforms.uHasWaterMask.value = 1;
      this.earth.material.needsUpdate = true;
    });
    const applyClouds = (texture) => {
      this.clouds.material.map = texture;
      this.clouds.material.needsUpdate = true;
      this.clouds.visible = true;
      const high = texture.clone();
      high.wrapS = THREE.RepeatWrapping;
      high.offset.x = 0.36;
      high.needsUpdate = true;
      this.cloudsHigh.material.map = high;
      this.cloudsHigh.material.needsUpdate = true;
      this.cloudsHigh.visible = true;
    };
    load('earth_clouds_2k.webp', true, applyClouds, () => {
      load('earth_clouds_4k.webp', true, applyClouds);
    });
    load('earth_lights_2048.png', true, (texture) => {
      this.nightLights.material.uniforms.uLights.value = texture;
      this.nightLights.material.needsUpdate = true;
      this.nightLights.visible = true;
    });
  }

  /**
   * 切换星球视觉透镜：
   * - 'orbit': 苍穹写实（昼夜晨昏 + 海洋太阳金辉 + 城市灯火 + 动态云层）
   * - 'magma': 黑曜地幔透视（暗曜石地壳 + 地幔热脉纹 + 炽热大气辉光，凸显火环与海拔光柱）
   * - 'relief': 全域科考地形（全昼均衡高程照明 + 退去云雾遮挡，清晰观察深海海沟与火山弧地貌）
   */
  setPlanetLens(lens = 'orbit') {
    const valid = ['orbit', 'magma', 'relief'].includes(lens) ? lens : 'orbit';
    this.lens = valid;
    this._lensTarget.magma = valid === 'magma' ? 1 : 0;
    this._lensTarget.relief = valid === 'relief' ? 1 : 0;
    this.hooks.onLensChange?.(valid);
  }

  /** 屏幕像素坐标 → 地球表面经纬度（未命中球面时返回 null） */
  screenToLatLon(clientX, clientY) {
    const rect = this.canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return null;
    _ndc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    _ndc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
    _raycaster.setFromCamera(_ndc, this.camera);
    const hit = _raycaster.ray.intersectSphere(_earthSphere, _hitPoint);
    if (!hit) return null;
    return vector3ToLatLon(_hitPoint);
  }

  /** 当前相机距地表的等效轨道高度（km） */
  get orbitalAltitudeKm() {
    return Math.max(120, Math.round((this.camera.position.length() - 1) * 6371));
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
        console.warn('8K 地表贴图加载失败，已保持 4K/2K');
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
    else this._applyColorTexture(this.textures['4k'] ? '4k' : '2k');
    this.hooks.onHighDetailChange?.(enabled);
  }

  _buildAtmosphere() {
    const rim = new THREE.Mesh(
      new THREE.SphereGeometry(1.0018, 96, 96),
      new THREE.ShaderMaterial({
        uniforms: {
          ...this.cutaway.sharedUniforms,
          uColor: { value: new THREE.Color(0x5eb2ff) },
          uWarm: { value: new THREE.Color(0xff8446) },
          uNight: { value: new THREE.Color(0x16325c) },
          uSunPosition: { value: new THREE.Vector3(-3, 2, 3) },
          uMagmaMode: { value: 0 },
          uVolcanicViolet: { value: 0 }
        },
        vertexShader: /* glsl */ `
          uniform vec3 uSunPosition;
          varying vec3 vNormal;
          varying vec3 vViewPos;
          varying vec3 vWorldNormal;
          varying vec3 vWorldPos;
          varying vec3 vSunDir;
          void main() {
            vec4 wp = modelMatrix * vec4(position, 1.0);
            vWorldPos = wp.xyz;
            vec4 mv = viewMatrix * wp;
            vViewPos = -mv.xyz;
            vNormal = normalize(normalMatrix * normal);
            vWorldNormal = normalize(mat3(modelMatrix) * normal);
            vSunDir = normalize(uSunPosition);
            gl_Position = projectionMatrix * mv;
          }
        `,
        fragmentShader: /* glsl */ `
          ${CUTAWAY_GLSL_PARS}
          uniform vec3 uColor;
          uniform vec3 uWarm;
          uniform vec3 uNight;
          uniform float uMagmaMode;
          uniform float uVolcanicViolet;
          varying vec3 vNormal;
          varying vec3 vViewPos;
          varying vec3 vWorldNormal;
          varying vec3 vWorldPos;
          varying vec3 vSunDir;
          void main() {
            if (isInsideCutawayWedge(vWorldPos)) discard;
            float f = 1.0 - max(dot(normalize(vNormal), normalize(vViewPos)), 0.0);
            float sunDot = dot(normalize(vWorldNormal), normalize(vSunDir));
            float day = clamp(sunDot, 0.0, 1.0);
            float twilight = smoothstep(-0.18, 0.08, sunDot) * (1.0 - smoothstep(0.12, 0.58, sunDot));
            float a = pow(f, 3.2) * (0.38 + day * 0.36 + twilight * 0.25 + uVolcanicViolet * 0.18);
            vec3 col = mix(uNight, uColor, smoothstep(-0.22, 0.35, sunDot));
            vec3 twilightCol = mix(uWarm, vec3(0.86, 0.32, 0.72), clamp(uVolcanicViolet, 0.0, 1.0));
            col = mix(col, twilightCol, twilight * 0.85);
            col = mix(col, vec3(1.0, 0.38, 0.14), uMagmaMode * 0.78);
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

    this.atmosphereRadius = 1.185;
    const halo = new THREE.Mesh(
      new THREE.SphereGeometry(this.atmosphereRadius, 96, 96),
      new THREE.ShaderMaterial({
        uniforms: {
          uColor: { value: new THREE.Color(0x479aff) },
          uWarm: { value: new THREE.Color(0xff7e3e) },
          uCamDist: { value: 3 },
          uRadius: { value: this.atmosphereRadius },
          uSunDir: { value: new THREE.Vector3(1, 0, 0) },
          uMagmaMode: { value: 0 }
        },
        vertexShader: /* glsl */ `
          varying vec3 vWorldPos;
          varying vec3 vWorldNormal;
          void main() {
            vec4 wp = modelMatrix * vec4(position, 1.0);
            vWorldPos = wp.xyz;
            vWorldNormal = normalize(mat3(modelMatrix) * normal);
            gl_Position = projectionMatrix * viewMatrix * wp;
          }
        `,
        fragmentShader: /* glsl */ `
          uniform vec3 uColor;
          uniform vec3 uWarm;
          uniform float uCamDist;
          uniform float uRadius;
          uniform vec3 uSunDir;
          uniform float uMagmaMode;
          varying vec3 vWorldPos;
          varying vec3 vWorldNormal;
          void main() {
            // 使用世界空间视线到地心的真实碰撞参数 b = |C × R|，在任意倾角掠飞视角下均完美贴合球面地平线
            vec3 rayDir = normalize(vWorldPos - cameraPosition);
            if (dot(-cameraPosition, rayDir) <= 0.0) discard;
            float b = length(cross(cameraPosition, rayDir));
            if (b >= uRadius) discard;
            float t = clamp((uRadius - b) / max(uRadius - 1.0, 1e-4), 0.0, 1.0);
            float sunDot = dot(normalize(vWorldNormal), normalize(uSunDir));
            float sunBoost = mix(0.55 + 0.45 * smoothstep(-0.4, 0.7, sunDot), 0.85, uMagmaMode);
            float twilight = smoothstep(-0.25, 0.05, sunDot) * (1.0 - smoothstep(0.1, 0.55, sunDot));
            vec3 col = mix(uColor, uWarm, twilight * 0.48);
            col = mix(col, vec3(0.95, 0.34, 0.12), uMagmaMode * 0.82);
            float a = pow(t, 3.3) * 0.56 * sunBoost;
            gl_FragColor = vec4(col * a, 1.0);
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

  /** 高纬极光椭圆环：夜侧流动绿紫帘幕，随太阳经度偏转 */
  _buildAurora() {
    const group = new THREE.Group();
    const R = 1.028;
    const uniforms = {
      uTime: { value: 0 },
      uSunDir: { value: new THREE.Vector3(1, 0, 0) },
      uMagmaMode: { value: 0 },
      uReliefMode: { value: 0 }
    };
    const vertex = /* glsl */ `
      varying vec3 vNormalW;
      varying vec3 vPosW;
      void main() {
        vec4 world = modelMatrix * vec4(position, 1.0);
        vPosW = world.xyz;
        vNormalW = normalize(mat3(modelMatrix) * normal);
        gl_Position = projectionMatrix * viewMatrix * world;
      }
    `;
    const fragment = /* glsl */ `
      uniform float uTime;
      uniform vec3 uSunDir;
      uniform float uMagmaMode;
      uniform float uReliefMode;
      varying vec3 vNormalW;
      varying vec3 vPosW;
      float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float noise(vec2 p) {
        vec2 i = floor(p), f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x),
                   mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
      }
      float fbm(vec2 p) {
        float v = 0.0, a = 0.5;
        for (int i = 0; i < 4; i++) { v += a * noise(p); p *= 2.03; a *= 0.5; }
        return v;
      }
      void main() {
        vec3 n = normalize(vNormalW);
        float latAbs = abs(asin(clamp(n.y, -1.0, 1.0)));
        // 卵形带 60°~80°，中心约 69°，边缘柔化
        float band = smoothstep(1.02, 1.16, latAbs) * (1.0 - smoothstep(1.30, 1.42, latAbs));
        float lon = atan(n.z, n.x);
        float t = uTime * 0.14;
        float curtain = fbm(vec2(lon * 3.4 + t, latAbs * 12.0 - t * 0.6));
        float ray = fbm(vec2(lon * 11.0 - t * 1.8, latAbs * 6.0));
        float shape = band * smoothstep(0.36, 0.78, curtain * 0.65 + ray * 0.35);
        // 夜侧可见（地平线以下为夜）
        float sunDot = dot(n, normalize(uSunDir));
        float night = smoothstep(0.16, -0.22, sunDot);
        float lensFade = 1.0 - uMagmaMode * 0.65 - uReliefMode * 0.85;
        float a = shape * night * lensFade * 0.62;
        // 低层绿、高层紫的帘幕渐变
        float high = smoothstep(1.18, 1.38, latAbs);
        vec3 green = vec3(0.22, 0.96, 0.55);
        vec3 violet = vec3(0.62, 0.36, 0.98);
        vec3 col = mix(green, violet, high * 0.72 + ray * 0.16);
        gl_FragColor = vec4(col * a, 1.0);
      }
    `;
    const material = new THREE.ShaderMaterial({
      uniforms,
      vertexShader: vertex,
      fragmentShader: fragment,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      transparent: true,
      depthWrite: false
    });
    // 北纬 60°~80° 与南纬对称窄带
    const deg = THREE.MathUtils.degToRad;
    const north = new THREE.Mesh(new THREE.SphereGeometry(R, 96, 20, 0, Math.PI * 2, deg(10), deg(20)), material);
    const south = new THREE.Mesh(new THREE.SphereGeometry(R, 96, 20, 0, Math.PI * 2, deg(150), deg(20)), material);
    north.renderOrder = 1;
    south.renderOrder = 1;
    group.add(north, south);
    this.scene.add(group);
    this.aurora = group;
    this.auroraUniforms = uniforms;
  }

  _buildGraticule() {
    const group = new THREE.Group();
    const R = 1.0022;
    const regularPos = [];
    const majorPos = [];
    const v = new THREE.Vector3();
    const prev = new THREE.Vector3();

    for (let lat = -60; lat <= 60; lat += 30) {
      const target = lat === 0 ? majorPos : regularPos;
      for (let lon = -180; lon < 180; lon += 3) {
        latLonToVector3(lat, lon, R, prev);
        latLonToVector3(lat, lon + 3, R, v);
        target.push(prev.x, prev.y, prev.z, v.x, v.y, v.z);
      }
    }
    for (let lon = -180; lon < 180; lon += 30) {
      const target = lon === 0 || lon === -180 ? majorPos : regularPos;
      for (let lat = -84; lat < 84; lat += 3) {
        latLonToVector3(lat, lon, R, prev);
        latLonToVector3(lat + 3, lon, R, v);
        target.push(prev.x, prev.y, prev.z, v.x, v.y, v.z);
      }
    }

    const mkLines = (arr, color, opacity) => {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(arr, 3));
      const m = new THREE.LineBasicMaterial({
        color,
        transparent: true,
        opacity,
        depthWrite: false
      });
      const l = new THREE.LineSegments(g, m);
      l.renderOrder = 2;
      return l;
    };

    group.add(mkLines(regularPos, 0x4ca8ff, 0.12));
    group.add(mkLines(majorPos, 0xf5b971, 0.26));
    group.visible = false;
    this.scene.add(group);
    this.graticule = group;
  }

  setGraticuleVisible(visible) {
    if (this.graticule) this.graticule.visible = Boolean(visible);
  }

  _buildArcGroup() {
    this.arcGroup = new THREE.Group();
    this.arcGroup.renderOrder = 6;
    this.scene.add(this.arcGroup);
  }

  clearConnectionArcs() {
    if (!this.arcGroup) return;
    while (this.arcGroup.children.length) {
      const child = this.arcGroup.children.pop();
      child.geometry?.dispose();
      child.material?.dispose();
    }
  }

  setConnectionArcs(arcs = []) {
    this.clearConnectionArcs();
    if (!arcs.length) return;
    const a = new THREE.Vector3();
    const b = new THREE.Vector3();
    const p = new THREE.Vector3();
    for (const item of arcs) {
      latLonToVector3(item.from[0], item.from[1], 1, a);
      latLonToVector3(item.to[0], item.to[1], 1, b);
      const angle = a.angleTo(b);
      if (angle < 1e-4) continue;
      const steps = Math.max(24, Math.ceil(angle * 48));
      const maxLift = item.lift ?? Math.min(0.22, 0.018 + angle * 0.16);
      const pts = [];
      for (let i = 0; i <= steps; i++) {
        const t = i / steps;
        p.copy(a).lerp(b, t).normalize();
        const r = 1.005 + Math.sin(t * Math.PI) * maxLift;
        pts.push(p.clone().multiplyScalar(r));
      }
      const geometry = new THREE.BufferGeometry().setFromPoints(pts);
      const uvs = new Float32Array(pts.length);
      for (let i = 0; i < pts.length; i++) uvs[i] = i / Math.max(1, pts.length - 1);
      geometry.setAttribute('aProgress', new THREE.BufferAttribute(uvs, 1));
      const mat = new THREE.ShaderMaterial({
        uniforms: {
          uColor: { value: new THREE.Color(item.color || '#3ce4ff') },
          uTime: { value: this.elapsed },
          uDashed: { value: item.dashed ? 1.0 : 0.0 }
        },
        vertexShader: /* glsl */ `
          attribute float aProgress;
          varying float vProg;
          void main() {
            vProg = aProgress;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }
        `,
        fragmentShader: /* glsl */ `
          uniform vec3 uColor;
          uniform float uTime;
          uniform float uDashed;
          varying float vProg;
          void main() {
            float pulse = fract(vProg * 2.0 - uTime * 0.65);
            float head = smoothstep(0.55, 0.98, pulse);
            float base = uDashed > 0.5
              ? step(0.35, fract(vProg * 18.0 - uTime * 0.8)) * 0.55
              : 0.35;
            float fade = smoothstep(0.0, 0.08, vProg) * (1.0 - smoothstep(0.92, 1.0, vProg));
            float a = clamp(base + head * 0.72, 0.0, 1.0) * (0.55 + 0.45 * fade);
            vec3 col = mix(uColor, vec3(1.0, 0.96, 0.88), head * 0.55);
            gl_FragColor = vec4(col, a);
          }
        `,
        transparent: true,
        blending: THREE.AdditiveBlending,
        depthWrite: false
      });
      const line = new THREE.Line(geometry, mat);
      line.renderOrder = 6;
      this.arcGroup.add(line);
    }
  }

  async loadPlates() {
    if (this.plates) return this.plates;
    if (this._platesPromise) return this._platesPromise;
    this._platesPromise = (async () => {
      const res = await fetch(`${BASE}data/plates.json`);
      if (!res.ok) throw new Error(`板块数据加载失败：${res.status}`);
      const geo = await res.json();
      const positions = [];
      const arcs = [];
      const kinds = [];
      const samples = [];
      const a = new THREE.Vector3();
      const b = new THREE.Vector3();
      const p = new THREE.Vector3();
      const prev = new THREE.Vector3();
      const R = 1.0032;

      let cumArc = 0;
      const pushLine = (coords, isSubduction, name) => {
        const kindVal = isSubduction ? 1.0 : 0.0;
        for (let i = 0; i < coords.length - 1; i++) {
          const lon1 = coords[i][0];
          const lat1 = coords[i][1];
          const lon2 = coords[i + 1][0];
          const lat2 = coords[i + 1][1];
          latLonToVector3(lat1, lon1, 1, a);
          latLonToVector3(lat2, lon2, 1, b);
          if (i % 3 === 0) {
            samples.push({
              lat: lat1,
              lon: lon1,
              subduction: isSubduction,
              name: name || ''
            });
          }
          const angle = a.angleTo(b);
          const steps = Math.max(1, Math.ceil(angle / THREE.MathUtils.degToRad(1.1)));
          prev.copy(a);
          for (let s = 1; s <= steps; s++) {
            p.copy(a).lerp(b, s / steps).normalize();
            const segArc = angle / steps;
            positions.push(prev.x * R, prev.y * R, prev.z * R, p.x * R, p.y * R, p.z * R);
            arcs.push(cumArc, cumArc + segArc);
            kinds.push(kindVal, kindVal);
            cumArc += segArc;
            prev.copy(p);
          }
        }
      };

      for (const f of geo.features) {
        const g = f.geometry;
        if (!g) continue;
        const isSub = /subduction/i.test(f.properties?.Type || '');
        const name = f.properties?.Name || '';
        if (g.type === 'LineString') pushLine(g.coordinates, isSub, name);
        else if (g.type === 'MultiLineString') g.coordinates.forEach((c) => pushLine(c, isSub, name));
      }

      this.plateSamples = samples;

      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
      geometry.setAttribute('aArc', new THREE.Float32BufferAttribute(arcs, 1));
      geometry.setAttribute('aKind', new THREE.Float32BufferAttribute(kinds, 1));

      const material = new THREE.ShaderMaterial({
        uniforms: {
          ...this.cutaway.sharedUniforms,
          uTime: { value: 0 },
          uSubductionColor: { value: new THREE.Color(0xff5a28) },
          uRiftColor: { value: new THREE.Color(0x3ce4ff) }
        },
        vertexShader: /* glsl */ `
          attribute float aArc;
          attribute float aKind;
          varying float vArc;
          varying float vKind;
          varying float vFacing;
          varying vec3 vWorldPos;
          void main() {
            vec4 world = modelMatrix * vec4(position, 1.0);
            vWorldPos = world.xyz;
            vec3 n = normalize(world.xyz);
            vec3 v = normalize(cameraPosition - world.xyz);
            vFacing = smoothstep(-0.08, 0.22, dot(n, v));
            vArc = aArc;
            vKind = aKind;
            gl_Position = projectionMatrix * viewMatrix * world;
          }
        `,
        fragmentShader: /* glsl */ `
          ${CUTAWAY_GLSL_PARS}
          uniform float uTime;
          uniform vec3 uSubductionColor;
          uniform vec3 uRiftColor;
          varying float vArc;
          varying float vKind;
          varying float vFacing;
          varying vec3 vWorldPos;
          void main() {
            if (vFacing <= 0.01 || isInsideCutawayWedge(vWorldPos)) discard;
            vec3 baseCol = mix(uRiftColor, uSubductionColor, vKind);
            float wave = pow(0.5 + 0.5 * sin(vArc * 26.0 - uTime * 2.1), 5.0);
            vec3 col = mix(baseCol, vec3(1.0, 0.92, 0.8), wave * 0.65);
            float alpha = (0.38 + vKind * 0.22 + wave * 0.42) * vFacing;
            gl_FragColor = vec4(col, alpha);
          }
        `,
        transparent: true,
        blending: THREE.AdditiveBlending,
        depthWrite: false
      });

      const lines = new THREE.LineSegments(geometry, material);
      lines.renderOrder = 2;
      lines.visible = false;
      this.scene.add(lines);
      this.plates = lines;
      return lines;
    })();
    try {
      return await this._platesPromise;
    } catch (err) {
      this._platesPromise = null;
      throw err;
    }
  }

  findNearestPlate(lat, lon) {
    if (!this.plateSamples.length) return null;
    let best = null;
    let bestKm = Infinity;
    for (let i = 0; i < this.plateSamples.length; i++) {
      const s = this.plateSamples[i];
      const km = haversineKm(lat, lon, s.lat, s.lon);
      if (km < bestKm) {
        bestKm = km;
        best = s;
      }
    }
    return best
      ? {
          distanceKm: Math.round(bestKm),
          lat: best.lat,
          lon: best.lon,
          subduction: best.subduction,
          platePair: best.name
        }
      : null;
  }

  setPlatesVisible(visible) {
    if (this.plates) this.plates.visible = Boolean(visible);
  }

  setSunLongitude(deg) {
    if (deg == null) {
      this.sunAutoOrbit = true;
      return;
    }
    this.sunAutoOrbit = false;
    const rad = THREE.MathUtils.degToRad(Number(deg));
    this.sunAngle = rad;
    this.sunDir.set(Math.cos(rad), 0.28 * Math.sin(rad * 0.5 + 0.6), -Math.sin(rad)).normalize();
  }

  setAutoRotate(on) {
    this.controls.autoRotate = on;
    this.hooks.onAutoRotateChange?.(on);
  }

  setViewShift(px, immediate = false) {
    this.viewShiftTarget = px;
    if (immediate) this.viewShift = px;
  }

  /** 注入行星气候沙盒状态（平流层硫酸盐光学厚度与全球降温距平 °C） */
  setClimateState({ nhAod = 0, shAod = 0, coolingC = 0 } = {}) {
    this._climateTarget.nhAod = Math.max(0, Number(nhAod) || 0);
    this._climateTarget.shAod = Math.max(0, Number(shAod) || 0);
    this._climateTarget.coolingC = Math.max(0, Math.abs(Number(coolingC) || 0));
  }

  /** 启用外部航天器姿态接管（极低轨地平线掠飞巡航） */
  setExternalCameraPose(eyePos, lookAtPos, upVec) {
    this.tween = null;
    this._externalCameraActive = true;
    this.controls.enabled = false;
    this.camera.position.copy(eyePos);
    if (upVec) this.camera.up.copy(upVec);
    this.camera.lookAt(lookAtPos);
  }

  /** 解除外部相机姿态接管并平滑恢复轨道球心控制 */
  clearExternalCameraPose() {
    if (!this._externalCameraActive) return;
    this._externalCameraActive = false;
    this.camera.up.set(0, 1, 0);
    const dist = THREE.MathUtils.clamp(this.camera.position.length(), 1.45, 3.6);
    this.camera.position.normalize().multiplyScalar(dist);
    this.controls.target.set(0, 0, 0);
    this.camera.lookAt(0, 0, 0);
    this.controls.enabled = true;
    this.controls.update();
  }

  isVectorClippedByCutaway(vec3) {
    return this.cutaway ? this.cutaway.isVectorClipped(vec3) : false;
  }

  flyTo(lat, lon, { distance = 1.85, duration } = {}) {
    if (this._externalCameraActive) this.clearExternalCameraPose();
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
    this.hooks.onFlyStart?.(angle);
  }

  resetView() {
    const cam = this.camera;
    const startDir = cam.position.clone().normalize();
    const endDir = latLonToVector3(16, 134, 1);
    this.tween = {
      start: performance.now(),
      dur: 1200,
      startDir,
      startDist: cam.position.length(),
      endDist: 3.22,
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
      0.3,
      0.48,
      0.82
    );
    composer.addPass(bloom);
    composer.addPass(new OutputPass());
    const grade = new ShaderPass(CINEMA_GRADE_SHADER);
    grade.uniforms.uResolution.value.set(this.width || window.innerWidth, this.height || window.innerHeight);
    composer.addPass(grade);
    this.composer = composer;
    this.bloomPass = bloom;
    this.gradePass = grade;
    this.postProcessingAvailable = true;
  }

  enablePostProcessing(enabled) {
    if (!this.composer) return false;
    this.postProcessingEnabled = Boolean(enabled);
    return this.postProcessingEnabled;
  }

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

  playIntro() {
    if (this.reducedMotion || this._introPlaying || this.tween) return false;
    const restoreAutoRotate = this.controls.autoRotate;
    const startDir = latLonToVector3(6, 152, 1).normalize();
    const endDir = latLonToVector3(16, 134, 1).normalize();
    this._introPlaying = true;
    this.setAutoRotate(false);
    this.camera.position.copy(startDir).multiplyScalar(4.4);
    this.camera.lookAt(0, 0, 0);
    this.tween = {
      start: performance.now(),
      dur: 3200,
      startDir,
      startDist: 4.4,
      endDist: 3.22,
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
    // 缓存投影比例，避免每帧重复计算（fov 固定，仅随尺寸变化）
    this.projScale = h / (2 * Math.tan(THREE.MathUtils.degToRad(this.camera.fov) / 2));
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    if (this.composer) {
      this.composer.setPixelRatio(Math.min(dpr, this.postPixelRatioCap));
      this.composer.setSize(w, h);
    }
    if (this.gradePass) this.gradePass.uniforms.uResolution.value.set(w, h);
    if (this.stars) this.stars.material.uniforms.uPixelRatio.value = dpr;
    this._applyViewOffset();
  }

  _applyViewOffset() {
    const s = Math.round(this.viewShift);
    if (s === 0) this.camera.clearViewOffset();
    else this.camera.setViewOffset(this.width, this.height, s, 0, this.width, this.height);
    this.camera.updateProjectionMatrix();
  }

  toScreen(vec, out) {
    _proj.copy(vec).project(this.camera);
    out.x = (_proj.x * 0.5 + 0.5) * this.width;
    out.y = (-_proj.y * 0.5 + 0.5) * this.height;
    return _proj.z < 1 && _proj.z > -1;
  }

  update(dt) {
    this.elapsed += dt;
    const cam = this.camera;

    if (!this._externalCameraActive) {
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
    }

    this.cutaway?.update(dt, this.elapsed);

    // 平滑过渡星球视觉透镜与气候沙盒气溶胶状态
    const lerpSpeed = Math.min(1, dt * 4.8);
    this._lensMix.magma += (this._lensTarget.magma - this._lensMix.magma) * lerpSpeed;
    this._lensMix.relief += (this._lensTarget.relief - this._lensMix.relief) * lerpSpeed;
    this._climateState.nhAod += (this._climateTarget.nhAod - this._climateState.nhAod) * lerpSpeed;
    this._climateState.shAod += (this._climateTarget.shAod - this._climateState.shAod) * lerpSpeed;
    this._climateState.coolingC += (this._climateTarget.coolingC - this._climateState.coolingC) * lerpSpeed;
    const magmaW = this._lensMix.magma;
    const reliefW = this._lensMix.relief;

    cam.updateMatrixWorld();
    if (this.sunAutoOrbit && !this.reducedMotion) {
      this.sunDir.applyAxisAngle(THREE.Object3D.DEFAULT_UP, dt * 0.02).normalize();
      this.sunAngle = Math.atan2(-this.sunDir.z, this.sunDir.x);
    }
    this.sun.position.copy(this.sunDir).multiplyScalar(5);
    this.sun.target.position.set(0, 0, 0);

    if (this.earthUniforms) {
      this.earthUniforms.uMagmaLens.value = magmaW;
      this.earthUniforms.uReliefLens.value = reliefW;
      this.earthUniforms.uClimateCooling.value = this._climateState.coolingC;
      this.earthUniforms.uNhAerosol.value = this._climateState.nhAod;
      this.earthUniforms.uShAerosol.value = this._climateState.shAod;
      this.earthUniforms.uTime.value = this.elapsed;
      this.earthUniforms.uSunWorld.value.copy(this.sunDir);
    }
    if (this.nebula) this.nebula.material.uniforms.uMagmaMode.value = magmaW;
    if (this.rim) {
      this.rim.material.uniforms.uSunPosition.value.copy(this.sun.position);
      this.rim.material.uniforms.uMagmaMode.value = magmaW;
      this.rim.material.uniforms.uVolcanicViolet.value = Math.min(1, (this._climateState.nhAod + this._climateState.shAod) * 0.9);
    }
    if (this.halo) {
      this.halo.material.uniforms.uSunDir.value.copy(this.sunDir);
      this.halo.material.uniforms.uMagmaMode.value = magmaW;
    }
    if (this.gradePass) this.gradePass.uniforms.uTime.value = this.elapsed;
    if (this.auroraUniforms) {
      this.auroraUniforms.uTime.value = this.elapsed;
      this.auroraUniforms.uSunDir.value.copy(this.sunDir);
      this.auroraUniforms.uMagmaMode.value = magmaW;
      this.auroraUniforms.uReliefMode.value = reliefW;
      this.aurora.visible = this.qualityTier !== 'low';
    }
    if (this.sunDisc) {
      this.sunDisc.position.copy(this.sunDir).multiplyScalar(62);
      this.sunDisc.visible = magmaW < 0.85;
    }
    if (this.nightLights) {
      this.nightLights.material.uniforms.uSunDir.value.copy(this.sunDir);
      this.nightLights.material.uniforms.uFade.value = Math.max(0, 1 - magmaW * 0.85 - reliefW * 0.95);
    }
    if (this.stars && !this.reducedMotion) this.stars.material.uniforms.uTime.value = this.elapsed;
    if (this.plates?.visible && !this.reducedMotion) {
      this.plates.material.uniforms.uTime.value = this.elapsed;
    }
    if (this.arcGroup?.children.length && !this.reducedMotion) {
      for (const line of this.arcGroup.children) {
        if (line.material?.uniforms?.uTime) line.material.uniforms.uTime.value = this.elapsed;
      }
    }

    const dist = cam.position.length();
    const cloudLensFade = Math.max(0.05, 1 - magmaW * 0.88 - reliefW * 0.72);
    if (this.clouds) {
      this.clouds.rotation.y += this.reducedMotion ? 0 : dt * 0.0035;
      this.clouds.material.opacity = THREE.MathUtils.clamp(
        THREE.MathUtils.mapLinear(dist, 1.3, 2.6, 0.14, 0.58),
        0.14,
        0.58
      ) * cloudLensFade;
    }
    if (this.cloudsHigh) {
      this.cloudsHigh.rotation.y -= this.reducedMotion ? 0 : dt * 0.0022;
      this.cloudsHigh.material.opacity = THREE.MathUtils.clamp(
        THREE.MathUtils.mapLinear(dist, 1.3, 2.6, 0.03, 0.13),
        0.03,
        0.13
      ) * cloudLensFade;
    }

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
