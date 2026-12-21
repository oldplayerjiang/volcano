import { latLonToVector3 } from './globe.js';

/**
 * 自包含 three.js 特效模块：流星、灰烬、能量爆发与飞行微震。
 * 所有粒子共用 BufferGeometry + Points，总数固定为 556（10*6 + 176 + 320）。
 */

const SURFACE_RADIUS = 1.012;
const METEOR_SLOTS = 10;
const METEOR_TRAIL = 6;
const ASH_COUNT = 176;
const BURST_COUNT = 320;
const TAU = Math.PI * 2;

const PARTICLE_VERTEX = /* glsl */ `
  attribute vec3 aColor;
  attribute float aAlpha;
  attribute float aSize;
  uniform float uScale;
  uniform float uPixelRatio;
  uniform float uAttenuate;
  varying vec3 vColor;
  varying float vAlpha;

  void main() {
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * mv;
    float attenuated = aSize * uScale * uPixelRatio / max(-mv.z, 0.05);
    float fixedSize = aSize * uPixelRatio;
    gl_PointSize = clamp(mix(fixedSize, attenuated, uAttenuate), 1.0, 64.0);
    vColor = aColor;
    vAlpha = aAlpha;
  }
`;

const PARTICLE_FRAGMENT = /* glsl */ `
  varying vec3 vColor;
  varying float vAlpha;

  void main() {
    float d = length(gl_PointCoord - vec2(0.5)) * 2.0;
    float mask = 1.0 - smoothstep(0.05, 1.0, d);
    float a = mask * vAlpha;
    if (a < 0.004) discard;
    gl_FragColor = vec4(vColor, a);
    #include <colorspace_fragment>
  }
`;

/**
 * @param {number} min
 * @param {number} max
 * @returns {number}
 */
const rand = (min, max) => min + Math.random() * (max - min);

/**
 * @param {number} value
 * @param {number} min
 * @param {number} max
 * @returns {number}
 */
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

/**
 * @param {typeof import('three')} THREE
 * @param {import('three').Scene} scene
 * @param {number} count
 * @param {{ attenuate: number, depthTest?: boolean, renderOrder?: number }} options
 */
function createLayer(THREE, scene, count, options) {
  const geometry = new THREE.BufferGeometry();
  const positions = new Float32Array(count * 3);
  const colors = new Float32Array(count * 3);
  const alphas = new Float32Array(count);
  const sizes = new Float32Array(count);

  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3).setUsage(THREE.DynamicDrawUsage));
  geometry.setAttribute('aColor', new THREE.BufferAttribute(colors, 3).setUsage(THREE.DynamicDrawUsage));
  geometry.setAttribute('aAlpha', new THREE.BufferAttribute(alphas, 1).setUsage(THREE.DynamicDrawUsage));
  geometry.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1).setUsage(THREE.DynamicDrawUsage));

  const material = new THREE.ShaderMaterial({
    uniforms: {
      uScale: { value: 1000 },
      uPixelRatio: { value: 1 },
      uAttenuate: { value: options.attenuate }
    },
    vertexShader: PARTICLE_VERTEX,
    fragmentShader: PARTICLE_FRAGMENT,
    transparent: true,
    depthWrite: false,
    depthTest: options.depthTest !== false,
    blending: THREE.AdditiveBlending
  });

  const points = new THREE.Points(geometry, material);
  points.frustumCulled = false;
  points.renderOrder = options.renderOrder ?? 0;
  points.visible = false;
  scene.add(points);

  return {
    points,
    geometry,
    material,
    positions,
    colors,
    alphas,
    sizes,
    /** 标记四个动态属性需要在下一帧上传。 */
    flush() {
      geometry.attributes.position.needsUpdate = true;
      geometry.attributes.aColor.needsUpdate = true;
      geometry.attributes.aAlpha.needsUpdate = true;
      geometry.attributes.aSize.needsUpdate = true;
    }
  };
}

/**
 * @param {ReturnType<typeof createLayer>} layer
 * @param {number} index
 * @param {import('three').Color} color
 */
function writeColor(layer, index, color) {
  const i = index * 3;
  layer.colors[i] = color.r;
  layer.colors[i + 1] = color.g;
  layer.colors[i + 2] = color.b;
}

/**
 * @param {typeof import('three')} THREE
 * @param {unknown} value
 * @param {number} fallback
 * @returns {import('three').Color}
 */
function toColor(THREE, value, fallback) {
  try {
    return new THREE.Color(value ?? fallback);
  } catch {
    return new THREE.Color(fallback);
  }
}

/**
 * 从常见来源读取经纬度/世界坐标。
 * @param {any} source
 * @returns {any}
 */
function readOrigin(source) {
  if (!source) return null;
  if (source.isVector3) return source;
  const lat = Number.isFinite(source.lat) ? source.lat : source.la;
  const lon = Number.isFinite(source.lon) ? source.lon : source.lo;
  if (Number.isFinite(lat) && Number.isFinite(lon)) return { lat, lon };
  if (Number.isFinite(source.x) && Number.isFinite(source.y) && Number.isFinite(source.z)) return source;
  return null;
}

/**
 * @param {typeof import('three')} THREE
 * @param {import('three').Vector3} normal
 * @param {import('three').Vector3} u
 * @param {import('three').Vector3} w
 */
function makeBasis(THREE, normal, u, w) {
  u.set(0, 1, 0).cross(normal);
  if (u.lengthSq() < 1e-6) u.set(1, 0, 0).cross(normal);
  u.normalize();
  w.copy(normal).cross(u).normalize();
}

/**
 * @typedef {object} EffectsHandle
 * @property {(dt: number, elapsed: number) => void} update 每帧调用；应在 globe.update(dt) 之后、globe.render() 之前。
 * @property {(lat: number, lon: number, color?: number|string|import('three').Color) => void} burstAt 在指定经纬度触发一次能量爆发。
 * @property {(active: boolean) => void} setAsh 开关选中火山附近的灰烬。
 * @property {(level: number|null) => void} setRumble 设置微震强度 0~1；传 null 恢复“飞行时自动微震”。
 * @property {() => void} dispose 移除粒子、监听并还原 scene.position。
 */

/**
 * 创建自包含特效模块。
 * @param {{ THREE: typeof import('three'), globe: {
 *   scene: import('three').Scene,
 *   camera: import('three').PerspectiveCamera,
 *   renderer: import('three').WebGLRenderer,
 *   canvas?: HTMLCanvasElement,
 *   height?: number,
 *   tween?: any,
 *   userData?: Record<string, any>,
 *   [key: string]: any
 * } }} options
 * @returns {EffectsHandle}
 */
export function createEffects({ THREE, globe }) {
  if (!THREE || !globe?.scene || !globe?.camera || !globe?.renderer) {
    throw new TypeError('createEffects 需要 { THREE, globe }，且 globe 必须提供 scene / camera / renderer。');
  }

  const scene = globe.scene;
  const camera = globe.camera;
  const renderer = globe.renderer;
  const canvas = globe.canvas || renderer.domElement;

  const motionQuery = typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    ? window.matchMedia('(prefers-reduced-motion: reduce)')
    : null;
  let reducedMotion = Boolean(motionQuery?.matches);

  const meteorLayer = createLayer(THREE, scene, METEOR_SLOTS * METEOR_TRAIL, {
    attenuate: 0,
    depthTest: true,
    renderOrder: 1
  });
  const ashLayer = createLayer(THREE, scene, ASH_COUNT, {
    attenuate: 1,
    depthTest: true,
    renderOrder: 2
  });
  const burstLayer = createLayer(THREE, scene, BURST_COUNT, {
    attenuate: 1,
    depthTest: true,
    renderOrder: 3
  });
  const _fxLayers = [meteorLayer, ashLayer, burstLayer];

  const meteorSeeds = Array.from({ length: METEOR_SLOTS }, () => ({
    active: false,
    age: 0,
    life: 1,
    origin: new THREE.Vector3(),
    velocity: new THREE.Vector3(),
    color: new THREE.Color(0xffffff)
  }));
  let meteorCursor = 0;
  let nextMeteorAt = rand(4, 10);

  const ashSeeds = Array.from({ length: ASH_COUNT }, () => ({
    speed: rand(0.018, 0.042),
    life: rand(5, 9),
    offset: rand(0, 20),
    angle: rand(0, TAU),
    radial: rand(0.25, 1),
    size: rand(0.007, 0.016),
    cool: Math.random()
  }));
  const ashTarget = new THREE.Vector3(0, 0, SURFACE_RADIUS);
  const ashOrigin = new THREE.Vector3(0, 0, SURFACE_RADIUS);
  const ashNormal = new THREE.Vector3(0, 0, 1);
  const ashU = new THREE.Vector3(1, 0, 0);
  const ashW = new THREE.Vector3(0, 1, 0);
  const ashWarm = new THREE.Color(0x7d7169);
  const ashCool = new THREE.Color(0xb9c2cc);
  let ashActive = false;
  let ashInitialized = false;

  const burstSeeds = Array.from({ length: BURST_COUNT }, () => ({
    active: false,
    age: 0,
    life: 1,
    speed: 0,
    spread: 0,
    angle: 0,
    size: 0.012,
    tint: 0
  }));
  // 每个爆发粒子的基色独立保存，避免多次 burstAt 互相覆盖颜色。
  const burstColors = Array.from({ length: BURST_COUNT }, () => new THREE.Color(0xffffff));
  const burstOrigin = new THREE.Vector3(0, 0, SURFACE_RADIUS);
  const burstNormal = new THREE.Vector3(0, 0, 1);
  const burstU = new THREE.Vector3(1, 0, 0);
  const burstW = new THREE.Vector3(0, 1, 0);
  let burstActive = false;

  const baseScenePosition = scene.position.clone();
  const shake = new THREE.Vector3();
  let rumble = 0;
  let rumbleManual = null; // null = 飞行时自动微震；数字 = 调用方覆盖

  const _p = new THREE.Vector3();
  const _dir = new THREE.Vector3();
  const _forward = new THREE.Vector3();
  const _right = new THREE.Vector3();
  const _up = new THREE.Vector3();
  const _tmpColor = new THREE.Color();
  const _white = new THREE.Color(0xffffff);
  let disposed = false;

  /**
   * 选择来源优先级：显式 userData / globe 属性 > 当前 flyTo 目标 > 视线正前方。
   * 这样现有 globe.flyTo(lat, lon) 流程无需改动即可提供灰烬位置。
   */
  function refreshAshTarget() {
    const sources = [
      globe.userData?.ashOrigin,
      globe.userData?.selectedVolcano,
      globe.userData?.selected,
      globe.ashOrigin,
      globe.selectedVolcano
    ];
    for (const source of sources) {
      const parsed = readOrigin(source);
      if (!parsed) continue;
      if (parsed.isVector3) {
        _p.copy(parsed).normalize().multiplyScalar(SURFACE_RADIUS);
      } else {
        latLonToVector3(parsed.lat, parsed.lon, SURFACE_RADIUS, _p);
      }
      ashTarget.copy(_p);
      return;
    }

    const tw = globe.tween;
    if (tw?.q && tw.startDir) {
      _p.copy(tw.startDir).applyQuaternion(tw.q).normalize().multiplyScalar(SURFACE_RADIUS);
      ashTarget.copy(_p);
      return;
    }

    if (camera.position.lengthSq() > 1e-8) {
      _p.copy(camera.position).normalize().multiplyScalar(SURFACE_RADIUS);
      ashTarget.copy(_p);
    }
  }

  function spawnMeteor() {
    const slot = meteorSeeds[meteorCursor];
    meteorCursor = (meteorCursor + 1) % METEOR_SLOTS;

    camera.updateMatrixWorld();
    camera.getWorldDirection(_forward);
    _right.setFromMatrixColumn(camera.matrixWorld, 0).normalize();
    _up.setFromMatrixColumn(camera.matrixWorld, 1).normalize();

    const radius = 64;
    const fov = THREE.MathUtils.degToRad(camera.fov || 38);
    const halfH = radius * Math.tan(fov / 2);
    const halfW = halfH * (camera.aspect || 1);
    const startX = -halfW * rand(0.7, 0.95);
    const endX = halfW * rand(0.7, 0.95);
    const startY = halfH * rand(0.72, 1.0);
    const driftY = -halfH * rand(0.05, 0.25);

    _dir.copy(_forward)
      .addScaledVector(_right, startX / radius)
      .addScaledVector(_up, startY / radius)
      .normalize();

    slot.origin.copy(camera.position).addScaledVector(_dir, radius);
    slot.life = rand(0.75, 1.25);
    slot.age = 0;
    slot.active = true;
    slot.velocity.copy(_right).multiplyScalar((endX - startX) / slot.life)
      .addScaledVector(_up, driftY / slot.life);
    slot.color.set(Math.random() > 0.45 ? 0xffffff : 0xbcd8ff);
    meteorLayer.points.visible = true;
  }

  function updateMeteors(dt, time) {
    if (reducedMotion) {
      // 持续向后推迟，避免偏好切换回来时立刻连发。
      nextMeteorAt = Math.max(nextMeteorAt, time + 4);
    } else if (time >= nextMeteorAt) {
      spawnMeteor();
      nextMeteorAt = time + rand(8, 18);
    }

    let dirty = false;
    for (let s = 0; s < METEOR_SLOTS; s++) {
      const seed = meteorSeeds[s];
      const base = s * METEOR_TRAIL;
      if (!seed.active || reducedMotion) {
        for (let t = 0; t < METEOR_TRAIL; t++) {
          const index = base + t;
          if (meteorLayer.alphas[index] !== 0) {
            meteorLayer.alphas[index] = 0;
            dirty = true;
          }
        }
        continue;
      }

      seed.age += dt;
      if (seed.age >= seed.life) {
        seed.active = false;
        for (let t = 0; t < METEOR_TRAIL; t++) meteorLayer.alphas[base + t] = 0;
        dirty = true;
        continue;
      }

      for (let t = 0; t < METEOR_TRAIL; t++) {
        const index = base + t;
        const sampleAge = seed.age - t * 0.038;
        if (sampleAge < 0) {
          meteorLayer.alphas[index] = 0;
          continue;
        }
        _p.copy(seed.origin).addScaledVector(seed.velocity, sampleAge);
        meteorLayer.positions[index * 3] = _p.x;
        meteorLayer.positions[index * 3 + 1] = _p.y;
        meteorLayer.positions[index * 3 + 2] = _p.z;
        writeColor(meteorLayer, index, seed.color);
        const k = sampleAge / seed.life;
        const trailFade = 1 - t / METEOR_TRAIL;
        meteorLayer.alphas[index] = Math.pow(1 - k, 0.7) * trailFade * 0.9;
        meteorLayer.sizes[index] = t === 0 ? 2.6 : 1.9 - t * 0.16;
      }
      dirty = true;
    }

    if (dirty) meteorLayer.flush();
    if (reducedMotion) meteorLayer.points.visible = false;
  }

  function updateAsh(dt, time) {
    if (!ashActive || reducedMotion) {
      if (ashLayer.points.visible) {
        ashLayer.alphas.fill(0);
        ashLayer.flush();
        ashLayer.points.visible = false;
      }
      return;
    }

    refreshAshTarget();
    if (!ashInitialized) {
      ashOrigin.copy(ashTarget);
      ashInitialized = true;
    }
    ashOrigin.lerp(ashTarget, Math.min(1, dt * 5));
    ashNormal.copy(ashOrigin).normalize();
    makeBasis(THREE, ashNormal, ashU, ashW);

    for (let i = 0; i < ASH_COUNT; i++) {
      const seed = ashSeeds[i];
      const age = (time + seed.offset) % seed.life;
      const k = age / seed.life;
      const height = seed.speed * age;
      const spread = (0.004 + height * 0.36) * seed.radial;
      const drift = height * 0.18;
      const ca = Math.cos(seed.angle) * spread;
      const sa = Math.sin(seed.angle) * spread;

      _p.copy(ashOrigin)
        .addScaledVector(ashNormal, height)
        .addScaledVector(ashU, ca + drift)
        .addScaledVector(ashW, sa);
      ashLayer.positions[i * 3] = _p.x;
      ashLayer.positions[i * 3 + 1] = _p.y;
      ashLayer.positions[i * 3 + 2] = _p.z;

      _tmpColor.copy(ashWarm).lerp(ashCool, seed.cool);
      writeColor(ashLayer, i, _tmpColor);
      ashLayer.alphas[i] = Math.min(1, k * 6) * Math.pow(1 - k, 1.25) * 0.26;
      ashLayer.sizes[i] = seed.size * (0.7 + k * 1.8);
    }
    ashLayer.flush();
    ashLayer.points.visible = true;
  }

  function updateBurst(dt) {
    if (!burstActive || reducedMotion) {
      if (burstLayer.points.visible) {
        burstLayer.alphas.fill(0);
        burstLayer.flush();
        burstLayer.points.visible = false;
      }
      return;
    }

    let anyActive = false;
    for (let i = 0; i < BURST_COUNT; i++) {
      const seed = burstSeeds[i];
      if (!seed.active) {
        burstLayer.alphas[i] = 0;
        continue;
      }
      seed.age += dt;
      const k = seed.age / seed.life;
      if (k >= 1) {
        seed.active = false;
        burstLayer.alphas[i] = 0;
        continue;
      }
      anyActive = true;

      const outward = seed.speed * seed.age * (1 - 0.35 * k);
      const tangent = seed.spread * (0.2 + k * 0.8);
      _p.copy(burstOrigin)
        .addScaledVector(burstNormal, outward)
        .addScaledVector(burstU, Math.cos(seed.angle) * tangent)
        .addScaledVector(burstW, Math.sin(seed.angle) * tangent);
      burstLayer.positions[i * 3] = _p.x;
      burstLayer.positions[i * 3 + 1] = _p.y;
      burstLayer.positions[i * 3 + 2] = _p.z;

      _tmpColor.copy(burstColors[i]).lerp(_white, clamp(seed.tint + k * 0.25, 0, 1));
      writeColor(burstLayer, i, _tmpColor);
      burstLayer.alphas[i] = Math.min(1, k * 10) * Math.pow(1 - k, 1.6) * 0.85;
      burstLayer.sizes[i] = seed.size * (0.6 + k * 1.2);
    }
    burstLayer.flush();
    burstLayer.points.visible = anyActive;
    if (!anyActive) burstActive = false;
  }

  function updateRumble(dt, time) {
    // 每帧从初始位置重算，保证 scene.position 不会累积漂移。
    scene.position.copy(baseScenePosition);
    if (reducedMotion) {
      rumble = 0;
      return;
    }

    const target = rumbleManual === null ? (globe.tween ? 0.35 : 0) : rumbleManual;
    rumble += (target - rumble) * Math.min(1, dt * 7);
    if (rumble < 0.002) {
      rumble = 0;
      return;
    }

    const amp = 0.004 * rumble;
    const t = time * 22;
    shake.set(
      (Math.sin(t * 1.13) + Math.sin(t * 2.7) * 0.4) * amp,
      (Math.cos(t * 1.7) * 0.8 + Math.sin(t * 3.3) * 0.3) * amp,
      0
    );
    scene.position.add(shake);
  }

  function syncUniforms() {
    const dpr = renderer.getPixelRatio?.() || 1;
    const scale = globe.projScale ?? (() => {
      const height = globe.height || canvas?.clientHeight || 1;
      const fov = THREE.MathUtils.degToRad(camera.fov || 38);
      return height / (2 * Math.tan(fov / 2));
    })();
    for (const layer of _fxLayers) {
      layer.material.uniforms.uPixelRatio.value = dpr;
      layer.material.uniforms.uScale.value = scale;
    }
  }

  function handleMotionChange(event) {
    reducedMotion = Boolean(event.matches);
    if (reducedMotion) {
      meteorLayer.points.visible = false;
      ashLayer.points.visible = false;
      burstLayer.points.visible = false;
      rumble = 0;
      scene.position.copy(baseScenePosition);
    } else {
      ashLayer.points.visible = ashActive;
      nextMeteorAt = (lastTime || 0) + 5;
    }
  }

  let lastTime = 0;
  if (motionQuery) {
    if (typeof motionQuery.addEventListener === 'function') {
      motionQuery.addEventListener('change', handleMotionChange);
    } else if (typeof motionQuery.addListener === 'function') {
      motionQuery.addListener(handleMotionChange);
    }
  }

  /** @type {EffectsHandle} */
  const handle = {
    update(dt, elapsed) {
      if (disposed) return;
      const step = clamp(Number(dt) || 0, 0, 0.1);
      const time = Number.isFinite(elapsed) ? elapsed : lastTime + step;
      lastTime = time;

      syncUniforms();
      updateRumble(step, time);
      updateMeteors(step, time);
      updateAsh(step, time);
      updateBurst(step);
    },

    burstAt(lat, lon, color = 0xffb46b) {
      if (disposed || reducedMotion) return;
      if (!Number.isFinite(lat) || !Number.isFinite(lon)) return;

      latLonToVector3(lat, lon, SURFACE_RADIUS, burstOrigin);
      burstNormal.copy(burstOrigin).normalize();
      makeBasis(THREE, burstNormal, burstU, burstW);
      const base = toColor(THREE, color, 0xffb46b);

      for (let i = 0; i < BURST_COUNT; i++) {
        const seed = burstSeeds[i];
        seed.active = true;
        seed.age = 0;
        seed.life = rand(0.65, 1.25);
        seed.speed = rand(0.18, 0.46);
        seed.spread = rand(0.08, 0.42);
        seed.angle = rand(0, TAU);
        seed.size = rand(0.009, 0.022);
        seed.tint = Math.random() * 0.35;
        burstColors[i].copy(base).lerp(_white, seed.tint * 0.5);
      }
      burstActive = true;
      burstLayer.points.visible = true;
    },

    setAsh(active) {
      if (disposed) return;
      ashActive = Boolean(active);
      if (ashActive) {
        refreshAshTarget();
        if (!ashInitialized) {
          ashOrigin.copy(ashTarget);
          ashInitialized = true;
        }
      }
      ashLayer.points.visible = ashActive && !reducedMotion;
    },

    setRumble(level) {
      if (disposed) return;
      rumbleManual = level == null ? null : clamp(Number(level) || 0, 0, 1);
    },

    dispose() {
      if (disposed) return;
      disposed = true;

      if (motionQuery) {
        if (typeof motionQuery.removeEventListener === 'function') {
          motionQuery.removeEventListener('change', handleMotionChange);
        } else if (typeof motionQuery.removeListener === 'function') {
          motionQuery.removeListener(handleMotionChange);
        }
      }

      for (const layer of [meteorLayer, ashLayer, burstLayer]) {
        scene.remove(layer.points);
        layer.geometry.dispose();
        layer.material.dispose();
      }
      scene.position.copy(baseScenePosition);
    }
  };

  return handle;
}
