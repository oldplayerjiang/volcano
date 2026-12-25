import * as THREE from 'three';

/**
 * 地球内部圈层物理参数（PREM 初步参考地球模型教学简化）
 * rMin / rMax 为归一化地球半径（R_earth = 6371 km = 1.0）
 */
export const EARTH_LAYERS = [
  {
    id: 'inner-core',
    name: '固体内核',
    en: 'Solid Inner Core',
    depthKm: '5,150 – 6,371 km',
    rMin: 0,
    rMax: 0.192,
    tempC: '5,200 – 5,500°C',
    desc: '超高压固态铁镍结晶核，生长释放的潜热驱动外核对流'
  },
  {
    id: 'outer-core',
    name: '液态外核',
    en: 'Liquid Outer Core',
    depthKm: '2,891 – 5,150 km',
    rMin: 0.192,
    rMax: 0.546,
    tempC: '4,000 – 5,200°C',
    desc: '高速对流的液态铁镍合金，通过科里奥利力维持地球磁场发电机'
  },
  {
    id: 'lower-mantle',
    name: '下地幔与 D″ 热边界层',
    en: 'Lower Mantle & CMB',
    depthKm: '660 – 2,891 km',
    rMin: 0.546,
    rMax: 0.896,
    tempC: '1,900 – 3,700°C',
    desc: '钙钛矿硅酸盐地幔缓慢热对流，核幔边界 D″ 层孕育超级地幔柱'
  },
  {
    id: 'asthenosphere',
    name: '上地幔与软流圈',
    en: 'Upper Mantle & Asthenosphere',
    depthKm: '35 – 660 km',
    rMin: 0.896,
    rMax: 0.992,
    tempC: '1,200 – 1,900°C',
    desc: '部分熔融的塑性软流圈，承载板块漂移并供给俯冲带与裂谷岩浆'
  },
  {
    id: 'lithosphere',
    name: '岩石圈地壳',
    en: 'Crust & Lithosphere',
    depthKm: '0 – 35 km',
    rMin: 0.992,
    rMax: 1.0,
    tempC: '0 – 1,100°C',
    desc: '大洋玄武质薄壳（~7 km）与大陆花岗质厚壳（30–70 km），全球火山喷发出口'
  }
];

/** 全球八大深部地幔柱热点（源自核幔边界 CMB ~2,891 km 上涌） */
export const MANTLE_SUPERPLUMES = [
  { id: 'hawaii', name: '夏威夷地幔柱', lat: 19.4, lon: -155.3 },
  { id: 'afar', name: '阿法尔地幔柱', lat: 13.6, lon: 40.7 },
  { id: 'iceland', name: '冰岛地幔柱', lat: 64.1, lon: -19.0 },
  { id: 'yellowstone', name: '黄石地幔柱', lat: 44.4, lon: -110.7 },
  { id: 'reunion', name: '留尼汪地幔柱', lat: -21.2, lon: 55.7 },
  { id: 'galapagos', name: '加拉帕戈斯地幔柱', lat: -0.4, lon: -91.5 },
  { id: 'samoa', name: '萨摩亚—汤加地幔柱', lat: -14.5, lon: -170.0 },
  { id: 'canary', name: '加那利地幔柱', lat: 28.6, lon: -17.8 }
];

function latLonToUnit(lat, lon, radius = 1, target = new THREE.Vector3()) {
  const phi = THREE.MathUtils.degToRad(lat);
  const theta = THREE.MathUtils.degToRad(lon);
  const cosPhi = Math.cos(phi);
  return target.set(
    radius * cosPhi * Math.cos(theta),
    radius * Math.sin(phi),
    -radius * cosPhi * Math.sin(theta)
  );
}

/** 计算给定切面方位角（度）与南北半球符号的正交基 */
export function computeCutawayBasis(azimuthDeg = 120, hemisphere = 1) {
  const rad = THREE.MathUtils.degToRad(azimuthDeg);
  const e1 = new THREE.Vector3(Math.cos(rad), 0, -Math.sin(rad)).normalize();
  const e2 = new THREE.Vector3(-Math.sin(rad), 0, -Math.cos(rad)).normalize();
  const hemi = hemisphere < 0 ? -1 : 1;
  return { rad, e1, e2, hemi };
}

/** 判断球面经纬度点是否落在被剖除的三维八分楔体内 */
export function isPointInCutawayWedge(lat, lon, { progress = 1, azimuthDeg = 120, hemisphere = 1 } = {}) {
  if (progress <= 0.005) return false;
  const { e1, e2, hemi } = computeCutawayBasis(azimuthDeg, hemisphere);
  const p = latLonToUnit(lat, lon, 1);
  const s = THREE.MathUtils.lerp(1.06, 0.0, progress);
  const sy = THREE.MathUtils.lerp(1.06, -0.10, progress);
  return p.dot(e1) > s && p.dot(e2) > s && p.y * hemi > sy;
}

/** 根据火山 GVP 构造字段判定深部岩浆根系类型（用于三维通道建模与标签） */
export function classifyDeepPlumbing(volcano) {
  const ts = String(volcano?.ts || '');
  if (/Subduction/i.test(ts)) {
    return {
      kind: 'subduction',
      label: '俯冲板片脱水熔融通道',
      sourceDepthKm: 135,
      sourceRadius: 0.88,
      summary: '大洋岩石圈沿俯冲海沟斜插至 ~110–150 km 深处释放流体，诱发地幔楔部分熔融并经地壳岩浆房分异上涌'
    };
  }
  if (/Rift/i.test(ts)) {
    return {
      kind: 'rift',
      label: '岩石圈拉张减压上涌带',
      sourceDepthKm: 420,
      sourceRadius: 0.78,
      summary: '板块张裂导致岩石圈减薄，软流圈炽热地幔物质减压上涌，沿裂谷断裂网直通地表熔岩湖或裂隙火口'
    };
  }
  return {
    kind: 'plume',
    label: '核幔边界深部地幔热柱',
    sourceDepthKm: 2891,
    sourceRadius: 0.546,
    summary: '源自 2,891 km 核幔边界 D″ 热边界层的超高温地幔热柱垂直穿透上、下地幔，在板块内部形成热点火山链'
  };
}

/** 可复用的 GLSL 三维八分体剖切判定片段 */
export const CUTAWAY_GLSL_PARS = /* glsl */ `
  uniform float uCutActive;
  uniform float uCutS;
  uniform float uCutSy;
  uniform float uCutHemi;
  uniform vec3 uCutE1;
  uniform vec3 uCutE2;

  bool isInsideCutawayWedge(vec3 worldPos) {
    if (uCutActive < 0.004) return false;
    float u1 = dot(worldPos, uCutE1);
    float u2 = dot(worldPos, uCutE2);
    float u3 = worldPos.y * uCutHemi;
    return (u1 > uCutS) && (u2 > uCutS) && (u3 > uCutSy);
  }

  float cutawayEdgeGlow(vec3 worldPos) {
    if (uCutActive < 0.02) return 0.0;
    float u1 = dot(worldPos, uCutE1) - uCutS;
    float u2 = dot(worldPos, uCutE2) - uCutS;
    float u3 = worldPos.y * uCutHemi - uCutSy;
    // 距离被切除八分体边界面最近的熔岩焦边高光
    float d1 = (u2 > -0.02 && u3 > -0.02) ? abs(u1) : 1.0;
    float d2 = (u1 > -0.02 && u3 > -0.02) ? abs(u2) : 1.0;
    float d3 = (u1 > -0.02 && u2 > -0.02) ? abs(u3) : 1.0;
    float d = min(d1, min(d2, d3));
    return (1.0 - smoothstep(0.0, 0.018, d)) * smoothstep(0.05, 0.35, uCutActive);
  }
`;

const WALL_VERTEX = /* glsl */ `
  uniform float uWallId;
  uniform float uCutS;
  uniform float uCutSy;
  uniform float uCutHemi;
  uniform vec3 uCutE1;
  uniform vec3 uCutE2;

  varying vec3 vWorldPos;
  varying float vU1;
  varying float vU2;
  varying float vU3;

  void main() {
    float a = position.x * 1.03;
    float b = position.y * 1.03;
    float u1, u2, u3;
    if (uWallId < 1.5) {
      // Wall 1: 主子午线剖面 (u2 = uCutS)，直接对齐当前火山经线
      u1 = a;
      u2 = uCutS;
      u3 = b;
    } else if (uWallId < 2.5) {
      // Wall 2: 正交子午线剖面 (u1 = uCutS)
      u1 = uCutS;
      u2 = a;
      u3 = b;
    } else {
      // Wall 3: 赤道/亚赤道水平地幔台面 (u3 = uCutSy)
      u1 = a;
      u2 = b;
      u3 = uCutSy;
    }
    vU1 = u1;
    vU2 = u2;
    vU3 = u3;
    vec3 wp = uCutE1 * u1 + uCutE2 * u2 + vec3(0.0, u3 * uCutHemi, 0.0);
    vWorldPos = wp;
    gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
  }
`;

const WALL_FRAGMENT = /* glsl */ `
  uniform float uWallId;
  uniform float uTime;
  uniform float uCutS;
  uniform float uCutSy;
  uniform float uFocusLatRad;
  uniform float uFocusKind; // 0: none, 1: subduction, 2: rift, 3: plume
  uniform float uCutHemi;

  varying vec3 vWorldPos;
  varying float vU1;
  varying float vU2;
  varying float vU3;

  float hash3(vec3 p) {
    p = fract(p * 0.3183099 + 0.1);
    p *= 17.0;
    return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
  }

  float noise3(vec3 x) {
    vec3 i = floor(x);
    vec3 f = fract(x);
    f = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(mix(hash3(i), hash3(i + vec3(1,0,0)), f.x),
          mix(hash3(i + vec3(0,1,0)), hash3(i + vec3(1,1,0)), f.x), f.y),
      mix(mix(hash3(i + vec3(0,0,1)), hash3(i + vec3(1,0,1)), f.x),
          mix(hash3(i + vec3(0,1,1)), hash3(i + vec3(1,1,1)), f.x), f.y),
      f.z
    );
  }

  float fbm3(vec3 p) {
    float v = 0.0;
    float a = 0.52;
    for (int i = 0; i < 4; i++) {
      v += a * noise3(p);
      p *= 2.06;
      a *= 0.48;
    }
    return v;
  }

  void main() {
    float r = length(vWorldPos);
    if (r > 0.9994) discard;
    if (uWallId < 1.5) {
      if (vU1 < uCutS - 0.0005 || vU3 < uCutSy - 0.0005) discard;
    } else if (uWallId < 2.5) {
      if (vU2 < uCutS - 0.0005 || vU3 < uCutSy - 0.0005) discard;
    } else {
      if (vU1 < uCutS - 0.0005 || vU2 < uCutS - 0.0005) discard;
    }

    vec3 dir = normalize(vWorldPos + vec3(1e-5));
    float conv = fbm3(vWorldPos * 5.2 - dir * uTime * 0.08);
    float fine = fbm3(vWorldPos * 12.5 + vec3(0.0, uTime * 0.05, 0.0));

    vec3 col = vec3(0.04, 0.01, 0.01);

    if (r < 0.192) {
      // 固体内核 (0 ~ 1221 km, ~5400°C)
      float k = r / 0.192;
      col = mix(vec3(1.0, 0.98, 0.88), vec3(1.0, 0.78, 0.36), pow(k, 1.3));
      col += vec3(0.22, 0.14, 0.04) * fine;
    } else if (r < 0.546) {
      // 液态外核 (1221 ~ 3480 km) — 铁镍流体磁发电机旋涡
      float k = (r - 0.192) / (0.546 - 0.192);
      float swirl = fbm3(vec3(vWorldPos.xz * 7.5, vWorldPos.y * 5.0 + uTime * 0.16));
      vec3 innerHot = vec3(1.0, 0.72, 0.26);
      vec3 outerMolten = vec3(0.86, 0.26, 0.06);
      col = mix(innerHot, outerMolten, pow(k, 0.88));
      col += vec3(0.36, 0.18, 0.04) * smoothstep(0.38, 0.75, swirl);
    } else if (r < 0.896) {
      // 下地幔 (660 ~ 2891 km) — 慢速上升地幔热对流胞
      float k = (r - 0.546) / (0.896 - 0.546);
      vec3 deepGarnet = vec3(0.34, 0.065, 0.032);
      vec3 midSilicate = vec3(0.14, 0.032, 0.025);
      col = mix(deepGarnet, midSilicate, pow(k, 0.78));
      // 地幔对流上升热羽纹
      float plumeCell = pow(smoothstep(0.38, 0.82, conv), 1.7);
      col += vec3(0.76, 0.22, 0.05) * plumeCell * (0.65 - 0.28 * k);
      // 核幔边界 D'' 热边界层亮环
      float cmbGlow = exp(-abs(r - 0.546) * 58.0);
      col += vec3(1.0, 0.58, 0.18) * cmbGlow * 0.72;
    } else if (r < 0.991) {
      // 上地幔与软流圈 (35 ~ 660 km)
      float k = (r - 0.896) / (0.991 - 0.896);
      vec3 upperBase = vec3(0.24, 0.05, 0.025);
      vec3 astheno = vec3(0.92, 0.31, 0.07);
      col = mix(upperBase, astheno, smoothstep(0.15, 0.95, k));
      col += vec3(0.35, 0.14, 0.03) * conv;
    } else {
      // 岩石圈硬壳 (0 ~ 35 km)
      col = vec3(0.07, 0.08, 0.11) + vec3(0.18, 0.08, 0.04) * (1.0 - (r - 0.991) / 0.009);
    }

    // 地震波速度不连续面刻度环（莱曼面 5150km / 古登堡面 2891km / 660km 相变面）
    float lehmann = exp(-pow((r - 0.192) / 0.0045, 2.0));
    float gutenberg = exp(-pow((r - 0.546) / 0.0055, 2.0));
    float ring660 = exp(-pow((r - 0.896) / 0.0045, 2.0));
    col += vec3(1.0, 0.92, 0.72) * lehmann * 0.55;
    col += vec3(1.0, 0.72, 0.34) * gutenberg * 0.68;
    col += vec3(0.98, 0.44, 0.16) * ring660 * 0.46;

    // Wall 1 专属：在选中火山正下方叠加地幔热异常晕轮，衬托三维岩浆通道
    if (uWallId < 1.5 && uFocusKind > 0.5 && r > 0.52) {
      float wallAng = atan(vWorldPos.y, max(vU1, 1e-4));
      float angDiff = abs(wallAng - uFocusLatRad);
      float minR = uFocusKind > 2.5 ? 0.54 : (uFocusKind > 1.5 ? 0.76 : 0.84);
      if (r >= minR) {
        float beam = exp(-pow(angDiff / 0.075, 2.0)) * smoothstep(minR - 0.03, minR + 0.08, r);
        float pulse = 0.78 + 0.22 * sin(r * 28.0 - uTime * 3.4);
        vec3 hotCol = uFocusKind < 1.5 ? vec3(1.0, 0.48, 0.14) : vec3(1.0, 0.66, 0.22);
        col += hotCol * beam * pulse * 0.62;
      }
    }

    // 剖面交线微妙立体暗角，增强三个正交切面的空间体积纵深感
    float seam = min(abs(vU1 - uCutS), min(abs(vU2 - uCutS), abs(vU3 - uCutSy)));
    float ao = 0.76 + 0.24 * smoothstep(0.0, 0.09, seam);
    col *= ao;

    // 外缘地壳炽热切口亮边
    float crustRim = smoothstep(0.986, 0.999, r);
    col += vec3(1.0, 0.54, 0.2) * crustRim * 0.35;

    gl_FragColor = vec4(col, 1.0);
  }
`;

const CONDUIT_VERTEX = /* glsl */ `
  varying vec2 vUv;
  varying vec3 vWorldPos;
  void main() {
    vUv = uv;
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldPos = wp.xyz;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const CONDUIT_FRAGMENT = /* glsl */ `
  uniform float uTime;
  uniform vec3 uColorA;
  uniform vec3 uColorB;
  uniform float uSpeed;
  uniform float uOpacity;
  varying vec2 vUv;
  void main() {
    float wave = pow(0.5 + 0.5 * sin(vUv.x * 20.0 - uTime * uSpeed), 3.0);
    vec3 col = mix(uColorA, uColorB, wave * 0.75 + vUv.x * 0.25);
    float edgeFade = smoothstep(0.0, 0.08, vUv.x) * (1.0 - smoothstep(0.94, 1.0, vUv.x));
    gl_FragColor = vec4(col, uOpacity * (0.58 + 0.42 * wave) * (0.45 + 0.55 * edgeFade));
  }
`;

/**
 * 3D 行星内部地核解剖与深部地幔岩浆根系控制器
 */
export class PlanetaryCutaway {
  /** @param {import('./globe.js').Globe} globe */
  constructor(globe) {
    this.globe = globe;
    this.active = false;
    this.progress = 0;
    this.targetProgress = 0;
    this.azimuthDeg = 136;
    this.targetAzimuthDeg = 136;
    this.hemisphere = 1;
    this.focusVolcano = null;
    this.plumbingInfo = null;

    const basis = computeCutawayBasis(this.azimuthDeg, this.hemisphere);
    this.sharedUniforms = {
      uCutActive: { value: 0 },
      uCutS: { value: 1.06 },
      uCutSy: { value: 1.06 },
      uCutHemi: { value: 1 },
      uCutE1: { value: basis.e1.clone() },
      uCutE2: { value: basis.e2.clone() }
    };

    this.group = new THREE.Group();
    this.group.visible = false;
    this.group.renderOrder = 1;
    globe.scene.add(this.group);

    this._conduitMaterials = [];
    this._buildWalls();
    this._buildInnerCore3D();
    this._buildGlobalSuperplumes();
    this.focusGroup = new THREE.Group();
    this.focusGroup.renderOrder = 3;
    this.group.add(this.focusGroup);
  }

  _buildWalls() {
    this.wallUniforms = [];
    const planeGeom = new THREE.PlaneGeometry(2, 2, 1, 1);
    for (let id = 1; id <= 3; id++) {
      const uniforms = {
        ...this.sharedUniforms,
        uWallId: { value: id },
        uTime: { value: 0 },
        uFocusLatRad: { value: 0.3 },
        uFocusKind: { value: 0 }
      };
      this.wallUniforms.push(uniforms);
      const mat = new THREE.ShaderMaterial({
        uniforms,
        vertexShader: WALL_VERTEX,
        fragmentShader: WALL_FRAGMENT,
        side: THREE.DoubleSide
      });
      const mesh = new THREE.Mesh(planeGeom, mat);
      mesh.frustumCulled = false;
      mesh.renderOrder = 1;
      this.group.add(mesh);
    }
  }

  _buildInnerCore3D() {
    // 真实三维突出的白炽铁镍固体内核球体（在三切面交汇顶点立体浮现）
    this.coreUniforms = { uTime: { value: 0 } };
    const coreMat = new THREE.ShaderMaterial({
      uniforms: this.coreUniforms,
      vertexShader: /* glsl */ `
        varying vec3 vNorm;
        varying vec3 vPos;
        varying vec3 vView;
        void main() {
          vPos = position;
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vNorm = normalize(mat3(modelMatrix) * normal);
          vView = normalize(cameraPosition - wp.xyz);
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        varying vec3 vNorm;
        varying vec3 vPos;
        varying vec3 vView;
        float h(vec3 p) {
          p = fract(p * 0.3183 + 0.1);
          p *= 17.0;
          return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
        }
        float n3(vec3 x) {
          vec3 i = floor(x), f = fract(x);
          f = f * f * (3.0 - 2.0 * f);
          return mix(
            mix(mix(h(i), h(i + vec3(1,0,0)), f.x), mix(h(i + vec3(0,1,0)), h(i + vec3(1,1,0)), f.x), f.y),
            mix(mix(h(i + vec3(0,0,1)), h(i + vec3(1,0,1)), f.x), mix(h(i + vec3(0,1,1)), h(i + vec3(1,1,1)), f.x), f.y),
            f.z
          );
        }
        void main() {
          float fres = 1.0 - max(dot(normalize(vNorm), normalize(vView)), 0.0);
          float gran = n3(vPos * 22.0 + vec3(uTime * 0.18, -uTime * 0.12, 0.0));
          vec3 center = vec3(1.0, 0.97, 0.86);
          vec3 limb = vec3(1.0, 0.64, 0.2);
          vec3 col = mix(center, limb, pow(fres, 1.35));
          col += vec3(0.28, 0.18, 0.06) * gran;
          gl_FragColor = vec4(col, 1.0);
        }
      `
    });
    this.innerCoreMesh = new THREE.Mesh(new THREE.SphereGeometry(0.193, 48, 36), coreMat);
    this.innerCoreMesh.renderOrder = 2;
    this.group.add(this.innerCoreMesh);

    // 内核太阳日冕式体积辉光壳
    const haloMat = new THREE.ShaderMaterial({
      uniforms: {},
      vertexShader: /* glsl */ `
        varying vec3 vN;
        varying vec3 vV;
        void main() {
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          vN = normalize(normalMatrix * normal);
          vV = normalize(-mv.xyz);
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: /* glsl */ `
        varying vec3 vN;
        varying vec3 vV;
        void main() {
          float f = pow(max(dot(vN, vV), 0.0), 2.4);
          gl_FragColor = vec4(vec3(1.0, 0.68, 0.24) * f * 0.52, f * 0.52);
        }
      `,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false
    });
    const coreHalo = new THREE.Mesh(new THREE.SphereGeometry(0.245, 32, 24), haloMat);
    coreHalo.renderOrder = 2;
    this.group.add(coreHalo);
  }

  _makeConduitMaterial(colorA, colorB, speed = 3.2, opacity = 0.88) {
    const mat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uColorA: { value: new THREE.Color(colorA) },
        uColorB: { value: new THREE.Color(colorB) },
        uSpeed: { value: speed },
        uOpacity: { value: opacity }
      },
      vertexShader: CONDUIT_VERTEX,
      fragmentShader: CONDUIT_FRAGMENT,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide
    });
    this._conduitMaterials.push(mat);
    return mat;
  }

  _buildGlobalSuperplumes() {
    this.plumesGroup = new THREE.Group();
    this.plumesGroup.renderOrder = 2;
    const mat = this._makeConduitMaterial(0xff4e18, 0xffdf9a, 2.6, 0.76);

    for (const sp of MANTLE_SUPERPLUMES) {
      const dir = latLonToUnit(sp.lat, sp.lon, 1);
      const tangent = new THREE.Vector3(0, 1, 0).cross(dir);
      if (tangent.lengthSq() < 1e-4) tangent.set(1, 0, 0);
      tangent.normalize();
      const pts = [];
      const segs = 14;
      for (let i = 0; i <= segs; i++) {
        const t = i / segs;
        const r = THREE.MathUtils.lerp(0.546, 0.996, t);
        const bend = Math.sin(t * Math.PI) * 0.025;
        pts.push(dir.clone().multiplyScalar(r).addScaledVector(tangent, bend));
      }
      const curve = new THREE.CatmullRomCurve3(pts);
      const geom = new THREE.TubeGeometry(curve, 20, 0.011, 8, false);
      const mesh = new THREE.Mesh(geom, mat);
      mesh.renderOrder = 2;
      this.plumesGroup.add(mesh);
    }
    this.group.add(this.plumesGroup);
  }

  _clearFocusGroup() {
    while (this.focusGroup.children.length) {
      const child = this.focusGroup.children.pop();
      child.geometry?.dispose();
      // 独立材质销毁
      if (child.material && !this._conduitMaterials.includes(child.material)) {
        child.material.dispose();
      }
    }
  }

  /** 将剖切面锁定到指定火山经线，并在切面上构建该火山专属的三维深部俯冲板片/岩浆通道 */
  setFocusVolcano(volcano, { fly = false } = {}) {
    this.focusVolcano = volcano || null;
    this._clearFocusGroup();

    if (!volcano) {
      this.plumbingInfo = null;
      for (const u of this.wallUniforms) u.uFocusKind.value = 0;
      return;
    }

    this.hemisphere = volcano.la < -8 ? -1 : 1;
    // 让火山位于保留地壳侧距切面 2.0° 的悬崖唇边，既不裁掉火山标点，又让主剖面紧贴火山正下方直插地核
    this.targetAzimuthDeg = volcano.lo + 2.0;
    if (!this.active) this.azimuthDeg = this.targetAzimuthDeg;

    const info = classifyDeepPlumbing(volcano);
    this.plumbingInfo = info;
    const kindCode = info.kind === 'subduction' ? 1 : info.kind === 'rift' ? 2 : 3;
    const latRad = THREE.MathUtils.degToRad(volcano.la);
    for (const u of this.wallUniforms) {
      u.uFocusLatRad.value = latRad;
      u.uFocusKind.value = kindCode;
    }

    const surfPos = latLonToUnit(volcano.la, volcano.lo, 1.0);
    const radial = surfPos.clone().normalize();
    // 沿切面经线方向的南北切向单位向量
    const northTangent = new THREE.Vector3(0, 1, 0)
      .addScaledVector(radial, -radial.y)
      .normalize();
    if (northTangent.lengthSq() < 1e-4) northTangent.set(1, 0, 0);

    if (info.kind === 'subduction') {
      // 1) 俯冲大洋岩石圈板片（深渊青发光板带，从海沟斜插至 ~1,100 km 深部地幔）
      const slabPts = [
        radial.clone().multiplyScalar(0.998).addScaledVector(northTangent, 0.13),
        radial.clone().multiplyScalar(0.965).addScaledVector(northTangent, 0.05),
        radial.clone().multiplyScalar(0.905).addScaledVector(northTangent, -0.02),
        radial.clone().multiplyScalar(0.81).addScaledVector(northTangent, -0.11)
      ];
      const slabCurve = new THREE.CatmullRomCurve3(slabPts);
      const slabGeom = new THREE.TubeGeometry(slabCurve, 24, 0.013, 8, false);
      const slabMat = this._makeConduitMaterial(0x1685ff, 0x62f4ff, 2.0, 0.85);
      this.focusGroup.add(new THREE.Mesh(slabGeom, slabMat));

      // 2) 板片脱水诱发的上升岩浆通道 + 地壳岩浆房
      const magmaPts = [
        radial.clone().multiplyScalar(0.885).addScaledVector(northTangent, -0.005),
        radial.clone().multiplyScalar(0.94).addScaledVector(northTangent, 0.006),
        radial.clone().multiplyScalar(1.004)
      ];
      const magmaCurve = new THREE.CatmullRomCurve3(magmaPts);
      const magmaMat = this._makeConduitMaterial(0xff511a, 0xfff0b8, 4.2, 0.96);
      this.focusGroup.add(new THREE.Mesh(new THREE.TubeGeometry(magmaCurve, 18, 0.012, 8, false), magmaMat));

      const chamber = new THREE.Mesh(
        new THREE.SphereGeometry(0.024, 16, 12),
        new THREE.MeshBasicMaterial({ color: 0xff9d42, transparent: true, opacity: 0.88 })
      );
      chamber.position.copy(radial).multiplyScalar(0.945);
      this.focusGroup.add(chamber);
    } else if (info.kind === 'rift') {
      // 裂谷减压熔融上涌楔体与双分支裂隙通道
      const riftMat = this._makeConduitMaterial(0xff4a18, 0xffe49c, 3.6, 0.94);
      for (const offset of [-0.025, 0.025]) {
        const pts = [
          radial.clone().multiplyScalar(0.77).addScaledVector(northTangent, offset * 2.2),
          radial.clone().multiplyScalar(0.90).addScaledVector(northTangent, offset * 0.9),
          radial.clone().multiplyScalar(1.004)
        ];
        const curve = new THREE.CatmullRomCurve3(pts);
        this.focusGroup.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 20, 0.013, 8, false), riftMat));
      }
    } else {
      // 板内热点：自 2,891 km 核幔边界直达火山口的超级地幔柱与蘑菇状柱头
      const plumeMat = this._makeConduitMaterial(0xff4514, 0xfff3c4, 3.8, 0.96);
      const pts = [
        radial.clone().multiplyScalar(0.546),
        radial.clone().multiplyScalar(0.72).addScaledVector(northTangent, 0.018),
        radial.clone().multiplyScalar(0.89).addScaledVector(northTangent, -0.01),
        radial.clone().multiplyScalar(1.004)
      ];
      const curve = new THREE.CatmullRomCurve3(pts);
      this.focusGroup.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 28, 0.016, 10, false), plumeMat));

      const plumeHead = new THREE.Mesh(
        new THREE.SphereGeometry(0.032, 18, 14),
        new THREE.MeshBasicMaterial({ color: 0xff8533, transparent: true, opacity: 0.82 })
      );
      plumeHead.position.copy(radial).multiplyScalar(0.935);
      this.focusGroup.add(plumeHead);
    }

    if (fly && this.active) {
      this.flyToOptimalCutawayView();
    }
  }

  /** 飞往正对三维八分剖切腔体的黄金立体观测视角 */
  flyToOptimalCutawayView(duration = 1450) {
    const viewLon = this.targetAzimuthDeg + 42;
    const viewLat = this.hemisphere * 24;
    this.globe.flyTo(viewLat, viewLon, { distance: 2.52, duration });
  }

  setEnabled(on, { volcano = this.focusVolcano, fly = true } = {}) {
    this.active = Boolean(on);
    this.targetProgress = this.active ? 1 : 0;
    if (this.active) {
      this.group.visible = true;
      if (volcano) {
        this.setFocusVolcano(volcano, { fly: false });
      }
      if (fly) {
        this.flyToOptimalCutawayView();
      }
    }
  }

  setAzimuth(deg) {
    const num = Number(deg);
    if (!Number.isFinite(num)) return;
    this.targetAzimuthDeg = num;
    this.azimuthDeg = num;
  }

  isVectorClipped(vec3) {
    if (this.progress <= 0.02) return false;
    const s = this.sharedUniforms.uCutS.value;
    const sy = this.sharedUniforms.uCutSy.value;
    const hemi = this.sharedUniforms.uCutHemi.value;
    const e1 = this.sharedUniforms.uCutE1.value;
    const e2 = this.sharedUniforms.uCutE2.value;
    return vec3.dot(e1) > s && vec3.dot(e2) > s && vec3.y * hemi > sy;
  }

  /** 返回供屏幕投影的内部圈层三维锚点坐标 */
  getCalloutAnchors() {
    if (this.progress < 0.55) return [];
    const e1 = this.sharedUniforms.uCutE1.value;
    const e2 = this.sharedUniforms.uCutE2.value;
    const hemi = this.sharedUniforms.uCutHemi.value;
    const bisector = e1.clone().add(e2).normalize();

    const items = [
      {
        id: 'inner-core',
        title: '固体内核 · 5,400°C',
        sub: '固态铁镍结晶 · 半径 1,221 km',
        pos: e1.clone().multiplyScalar(0.13).add(new THREE.Vector3(0, 0.08 * hemi, 0))
      },
      {
        id: 'outer-core',
        title: '液态外核 · 地磁发电机',
        sub: '液态铁镍对流 · 2,891–5,150 km',
        pos: e2.clone().multiplyScalar(0.41).add(new THREE.Vector3(0, 0.25 * hemi, 0))
      },
      {
        id: 'cmb',
        title: '古登堡面 · 核幔边界',
        sub: '2,891 km · D″ 热柱发源层',
        pos: e1.clone().multiplyScalar(0.48).add(e2.clone().multiplyScalar(0.24)).add(new THREE.Vector3(0, -0.09 * hemi, 0))
      },
      {
        id: 'asthenosphere',
        title: '上地幔软流圈',
        sub: '660 km 相变面以上 · 岩浆源区',
        pos: e2.clone().multiplyScalar(0.84).add(new THREE.Vector3(0, 0.42 * hemi, 0))
      }
    ];

    if (this.focusVolcano && this.plumbingInfo) {
      const surf = latLonToUnit(this.focusVolcano.la, this.focusVolcano.lo, 0.84);
      items.push({
        id: 'focus-plumbing',
        isFocus: true,
        title: `${this.focusVolcano.zh || this.focusVolcano.n} · ${this.plumbingInfo.label}`,
        sub: `源区深度 ~${this.plumbingInfo.sourceDepthKm.toLocaleString('en-US')} km`,
        pos: surf
      });
    }
    return items;
  }

  update(dt, elapsed) {
    // 平滑推进或闭合三维剖切楔体
    if (Math.abs(this.targetProgress - this.progress) > 0.001) {
      this.progress += (this.targetProgress - this.progress) * Math.min(1, dt * 5.2);
    } else {
      this.progress = this.targetProgress;
    }

    if (this.progress <= 0.002 && !this.active) {
      this.group.visible = false;
      this.sharedUniforms.uCutActive.value = 0;
      this.sharedUniforms.uCutS.value = 1.06;
      this.sharedUniforms.uCutSy.value = 1.06;
      return;
    }

    this.group.visible = true;

    // 方位角最短圆弧插值
    let diff = ((this.targetAzimuthDeg - this.azimuthDeg + 540) % 360) - 180;
    if (Math.abs(diff) > 0.05) {
      this.azimuthDeg += diff * Math.min(1, dt * 5.5);
    } else {
      this.azimuthDeg = this.targetAzimuthDeg;
    }

    const eased = 1 - Math.pow(1 - Math.min(1, Math.max(0, this.progress)), 3);
    const basis = computeCutawayBasis(this.azimuthDeg, this.hemisphere);
    this.sharedUniforms.uCutActive.value = eased;
    this.sharedUniforms.uCutS.value = THREE.MathUtils.lerp(1.06, 0.0, eased);
    this.sharedUniforms.uCutSy.value = THREE.MathUtils.lerp(1.06, -0.10, eased);
    this.sharedUniforms.uCutHemi.value = basis.hemi;
    this.sharedUniforms.uCutE1.value.copy(basis.e1);
    this.sharedUniforms.uCutE2.value.copy(basis.e2);

    this.coreUniforms.uTime.value = elapsed;
    for (const u of this.wallUniforms) u.uTime.value = elapsed;
    for (const m of this._conduitMaterials) m.uniforms.uTime.value = elapsed;
  }
}

