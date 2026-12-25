import * as THREE from 'three';
import { latLonToVector3 } from './globe.js';

const EARTH_RADIUS_KM = 6371;

export const VEI_SPECS = {
  4: {
    vei: 4,
    name: 'VEI 4 · 灾难性普林尼喷发',
    ejecta: '0.1 – 1 km³',
    plumeKm: '10 – 25 km',
    radiiKm: [60, 220, 550],
    cooling: '局地微弱（< 0.05°C）',
    analog: '艾雅法拉 (2010) · 默拉皮 (2010)',
    shockStrength: 0.35,
    ashCount: 140,
    ashSpreadDeg: 22
  },
  5: {
    vei: 5,
    name: 'VEI 5 · 特大普林尼式喷发',
    ejecta: '1 – 10 km³',
    plumeKm: '20 – 35 km',
    radiiKm: [110, 380, 950],
    cooling: '约 -0.1°C（半球级气溶胶）',
    analog: '圣海伦斯 (1980) · 维苏威 (79) · 洪阿汤加 (2022)',
    shockStrength: 0.62,
    ashCount: 200,
    ashSpreadDeg: 38
  },
  6: {
    vei: 6,
    name: 'VEI 6 · 巨型平流层喷发',
    ejecta: '10 – 100 km³',
    plumeKm: '30 – 45 km',
    radiiKm: [180, 620, 1600],
    cooling: '约 -0.4°C ~ -0.6°C（持续 1–3 年）',
    analog: '皮纳图博 (1991) · 喀拉喀托 (1883) · 诺瓦拉普塔 (1912)',
    shockStrength: 0.85,
    ashCount: 280,
    ashSpreadDeg: 68
  },
  7: {
    vei: 7,
    name: 'VEI 7 · 超巨型破火山口崩塌',
    ejecta: '100 – 1,000 km³',
    plumeKm: '40 – 52 km',
    radiiKm: [280, 980, 2600],
    cooling: '约 -0.8°C ~ -1.5°C（“无夏之年”级）',
    analog: '坦博拉 (1815) · 长白山千年大喷发 (946) · 圣托里尼米诺斯喷发',
    shockStrength: 1.0,
    ashCount: 360,
    ashSpreadDeg: 115
  },
  8: {
    vei: 8,
    name: 'VEI 8 · 行星级超级火山事件',
    ejecta: '> 1,000 km³',
    plumeKm: '> 50 km（穿透平流层顶）',
    radiiKm: [450, 1500, 3800],
    cooling: '约 -3°C ~ -5°C（火山严冬量级推演）',
    analog: '陶波 Oruanui (约 2.65 万年前) · 多巴 (约 7.4 万年前)',
    shockStrength: 1.25,
    ashCount: 440,
    ashSpreadDeg: 175
  }
};

/** 根据纬度判定行星盛行风带与平流层扩散方向 */
export function getWindBelt(lat) {
  const abs = Math.abs(lat || 0);
  if (abs < 26) {
    return {
      name: '低纬信风 / 赤道平流层风带',
      dirLon: -1, // 向西偏转扩散
      driftLat: lat >= 0 ? 0.08 : -0.08,
      desc: '喷发气溶胶主要随低纬东风急流向西环绕赤道，并缓慢向两极输送'
    };
  }
  if (abs < 62) {
    return {
      name: '中纬盛行西风急流带',
      dirLon: 1, // 向东强劲扩散
      driftLat: lat >= 0 ? 0.05 : -0.05,
      desc: '火山灰羽流受中纬高空西风急流牵引，快速向东跨越大陆与大洋'
    };
  }
  return {
    name: '极地东风环流带',
    dirLon: -0.75,
    driftLat: lat >= 0 ? -0.04 : 0.04,
    desc: '高纬喷发物受极地环流约束，主要在本半球高纬圈层内回旋扩散'
  };
}

/**
 * 3D 地球级火山喷发物理推演器：
 * - 全球兰姆波大气冲击波环（从震中向对跖点球面传播）
 * - 三级测地线灾害影响圈（碎屑流高危圈 / 厚层火山灰圈 / 航空灰云警戒圈）
 * - 随行星风带漂移的平流层气溶胶灰云粒子
 */
export class EruptionSimulator {
  /** @param {import('./globe.js').Globe} globe */
  constructor(globe) {
    this.globe = globe;
    this.active = false;
    this.volcano = null;
    this.vei = 6;
    this.time = 0;

    this.group = new THREE.Group();
    this.group.visible = false;
    this.group.renderOrder = 7;
    globe.scene.add(this.group);

    this._buildShockSphere();
    this._buildRingsGroup();
    this._buildAshSystem();
  }

  _buildShockSphere() {
    // 支持最多 5 座火山同时爆发的多震中球面兰姆波干涉着色器
    const emptyCenters = Array.from({ length: 5 }, () => new THREE.Vector3(0, 1, 0));
    const mat = new THREE.ShaderMaterial({
      uniforms: {
        uEpicenters: { value: emptyCenters },
        uWaveAngles: { value: [-1, -1, -1, -1, -1] },
        uWave2Angles: { value: [-1, -1, -1, -1, -1] },
        uStrengths: { value: [1, 0, 0, 0, 0] },
        uEpicenterCount: { value: 1 }
      },
      vertexShader: /* glsl */ `
        varying vec3 vUnitPos;
        varying float vFacing;
        void main() {
          vUnitPos = normalize(position);
          vec4 world = modelMatrix * vec4(position, 1.0);
          vec3 v = normalize(cameraPosition - world.xyz);
          vFacing = smoothstep(-0.05, 0.18, dot(normalize(world.xyz), v));
          gl_Position = projectionMatrix * viewMatrix * world;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 uEpicenters[5];
        uniform float uWaveAngles[5];
        uniform float uWave2Angles[5];
        uniform float uStrengths[5];
        uniform int uEpicenterCount;
        varying vec3 vUnitPos;
        varying float vFacing;

        float waveBand(float ang, float center, float width) {
          if (center < 0.0 || center > 3.25) return 0.0;
          float d = ang - center;
          float front = exp(-pow(max(d, 0.0) / (width * 0.42), 2.0));
          float wake = exp(-pow(max(-d, 0.0) / (width * 1.65), 2.0));
          float mask = step(abs(d), width * 2.5);
          float atten = 1.0 - center / 3.35;
          return (front * 0.7 + wake * 0.5) * mask * max(atten, 0.0);
        }

        void main() {
          if (vFacing <= 0.01) discard;
          vec3 unitP = normalize(vUnitPos);
          float total = 0.0;
          float warmAcc = 0.0;
          for (int i = 0; i < 5; i++) {
            if (i >= uEpicenterCount) break;
            float ang = acos(clamp(dot(unitP, normalize(uEpicenters[i])), -1.0, 1.0));
            float w1 = waveBand(ang, uWaveAngles[i], 0.055);
            float w2 = waveBand(ang, uWave2Angles[i], 0.045) * 0.65;
            float coreGlow = exp(-ang * 14.0) * 0.42;
            float contrib = (w1 + w2 + coreGlow) * uStrengths[i];
            total += contrib;
            warmAcc += clamp(coreGlow * 2.2 + w1 * 0.45, 0.0, 1.0) * uStrengths[i];
          }
          if (total < 0.006) discard;
          vec3 shockCol = mix(vec3(0.32, 0.85, 1.0), vec3(1.0, 0.64, 0.28), clamp(warmAcc, 0.0, 1.0));
          gl_FragColor = vec4(shockCol, clamp(total * vFacing, 0.0, 0.94));
        }
      `,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false
    });

    this.shockMesh = new THREE.Mesh(new THREE.SphereGeometry(1.0075, 96, 96), mat);
    this.shockMesh.renderOrder = 7;
    this.group.add(this.shockMesh);
  }

  _buildRingsGroup() {
    this.ringsGroup = new THREE.Group();
    this.group.add(this.ringsGroup);
  }

  _clearRings() {
    while (this.ringsGroup.children.length) {
      const c = this.ringsGroup.children.pop();
      c.geometry?.dispose();
      c.material?.dispose();
    }
  }

  _rebuildGeodesicRings(lat, lon, radiiKm, append = false) {
    if (!append) this._clearRings();
    const center = latLonToVector3(lat, lon, 1).normalize();
    const u = new THREE.Vector3(0, 1, 0).cross(center);
    if (u.lengthSq() < 1e-5) u.set(1, 0, 0).cross(center);
    u.normalize();
    const w = new THREE.Vector3().copy(center).cross(u).normalize();

    const colors = [0xff4b2b, 0xffa63d, 0x4de1ff];
    const opacities = [0.85, 0.62, 0.46];
    const segs = 96;

    radiiKm.forEach((km, idx) => {
      const angRad = Math.min(Math.PI * 0.92, km / EARTH_RADIUS_KM);
      const sinA = Math.sin(angRad);
      const cosA = Math.cos(angRad);
      const R = 1.0045 + idx * 0.0006;
      const pts = [];
      for (let s = 0; s <= segs; s++) {
        const theta = (s / segs) * Math.PI * 2;
        const p = new THREE.Vector3()
          .copy(center)
          .multiplyScalar(cosA)
          .addScaledVector(u, Math.cos(theta) * sinA)
          .addScaledVector(w, Math.sin(theta) * sinA)
          .multiplyScalar(R);
        pts.push(p);
      }
      const geom = new THREE.BufferGeometry().setFromPoints(pts);
      const mat = new THREE.LineBasicMaterial({
        color: colors[idx % colors.length],
        transparent: true,
        opacity: opacities[idx % opacities.length],
        depthWrite: false
      });
      const line = new THREE.Line(geom, mat);
      line.renderOrder = 7;
      this.ringsGroup.add(line);
    });
  }

  _buildAshSystem() {
    const maxCount = 460;
    this.maxAsh = maxCount;
    this.ashPos = new Float32Array(maxCount * 3);
    this.ashCol = new Float32Array(maxCount * 3);
    this.ashSize = new Float32Array(maxCount);
    this.ashAlpha = new Float32Array(maxCount);

    const geom = new THREE.BufferGeometry();
    geom.setAttribute('position', new THREE.BufferAttribute(this.ashPos, 3));
    geom.setAttribute('aColor', new THREE.BufferAttribute(this.ashCol, 3));
    geom.setAttribute('aSize', new THREE.BufferAttribute(this.ashSize, 1));
    geom.setAttribute('aAlpha', new THREE.BufferAttribute(this.ashAlpha, 1));

    this.ashMat = new THREE.ShaderMaterial({
      uniforms: {
        uPixelRatio: { value: this.globe.renderer.getPixelRatio() }
      },
      vertexShader: /* glsl */ `
        attribute vec3 aColor;
        attribute float aSize;
        attribute float aAlpha;
        uniform float uPixelRatio;
        varying vec3 vColor;
        varying float vAlpha;
        void main() {
          vec4 world = modelMatrix * vec4(position, 1.0);
          vec3 n = normalize(world.xyz);
          vec3 v = normalize(cameraPosition - world.xyz);
          float facing = smoothstep(-0.04, 0.16, dot(n, v));
          vColor = aColor;
          vAlpha = aAlpha * facing;
          gl_Position = projectionMatrix * viewMatrix * world;
          gl_PointSize = aSize * uPixelRatio;
          if (vAlpha <= 0.002) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        varying vec3 vColor;
        varying float vAlpha;
        void main() {
          float d = length(gl_PointCoord - 0.5) * 2.0;
          float soft = exp(-d * d * 2.8) * (1.0 - smoothstep(0.75, 1.0, d));
          float a = soft * vAlpha;
          if (a < 0.004) discard;
          gl_FragColor = vec4(vColor, a);
        }
      `,
      transparent: true,
      depthWrite: false
    });

    this.ashPoints = new THREE.Points(geom, this.ashMat);
    this.ashPoints.frustumCulled = false;
    this.ashPoints.renderOrder = 8;
    this.group.add(this.ashPoints);

    this.ashSeeds = Array.from({ length: maxCount }, () => ({
      phase: Math.random(),
      speed: 0.55 + Math.random() * 0.75,
      latJitter: (Math.random() - 0.5) * 2,
      altJitter: Math.random(),
      size: 10 + Math.random() * 20
    }));
  }

  /** 启动或切换单座火山的 VEI 推演 */
  start(volcano, vei = 6) {
    if (!volcano) return;
    this.setChain([{ volcano, vei, startMonth: 0 }]);
  }

  /** 启动多火山并发/连锁引爆推演（最多 5 座震中同时产生兰姆冲击波干涉与跨风带灰羽） */
  setChain(entries = []) {
    const valid = (entries || []).filter((e) => e && e.volcano).slice(0, 5);
    if (!valid.length) {
      this.stop();
      return;
    }
    this.chain = valid.map((e, idx) => {
      const spec = VEI_SPECS[e.vei] || VEI_SPECS[6];
      return {
        volcano: e.volcano,
        vei: spec.vei,
        spec,
        wind: getWindBelt(e.volcano.la),
        phaseOffset: idx * 1.15
      };
    });
    const primary = this.chain[this.chain.length - 1];
    this.volcano = primary.volcano;
    this.vei = primary.vei;
    this.spec = primary.spec;
    this.wind = primary.wind;
    this.time = 0;
    this.active = true;
    this.group.visible = true;

    const u = this.shockMesh.material.uniforms;
    u.uEpicenterCount.value = this.chain.length;
    this._clearRings();
    this.chain.forEach((item, idx) => {
      const epi = latLonToVector3(item.volcano.la, item.volcano.lo, 1).normalize();
      u.uEpicenters.value[idx].copy(epi);
      u.uStrengths.value[idx] = item.spec.shockStrength;
      this._rebuildGeodesicRings(item.volcano.la, item.volcano.lo, item.spec.radiiKm, true);
    });
  }

  /** 重新触发一次冲击波脉冲 */
  triggerPulse() {
    this.time = 0;
  }

  stop() {
    this.active = false;
    this.chain = [];
    this.group.visible = false;
    this._clearRings();
  }

  update(dt) {
    if (!this.active || !this.chain?.length) return;
    this.time += dt;
    this.ashMat.uniforms.uPixelRatio.value = this.globe.renderer.getPixelRatio();

    const cycle = 7.2;
    const u = this.shockMesh.material.uniforms;
    for (let c = 0; c < this.chain.length; c++) {
      const localT = Math.max(0, this.time - this.chain[c].phaseOffset * 0.45);
      const t1 = (localT % cycle) / cycle;
      const t2 = ((localT + cycle * 0.45) % cycle) / cycle;
      u.uWaveAngles.value[c] = t1 * Math.PI * 1.05;
      u.uWave2Angles.value[c] = localT > 1.5 ? t2 * Math.PI * 1.05 : -1;
    }

    // 多震中分配平流层火山灰粒子池
    const perSourceCap = Math.floor(this.maxAsh / this.chain.length);
    const tmp = new THREE.Vector3();
    let cursor = 0;

    for (let c = 0; c < this.chain.length; c++) {
      const item = this.chain[c];
      const activeCount = Math.min(perSourceCap, item.spec.ashCount);
      const spreadLon = item.spec.ashSpreadDeg;
      const spreadLat = Math.min(28, 4 + spreadLon * 0.16);
      const windDir = item.wind.dirLon;
      const baseLat = item.volcano.la;
      const baseLon = item.volcano.lo;
      const altMax = 0.015 + (item.vei - 3) * 0.009;

      for (let k = 0; k < activeCount && cursor < this.maxAsh; k++, cursor++) {
        const s = this.ashSeeds[cursor];
        const age = (this.time * 0.16 * s.speed + s.phase) % 1;
        const lonOffset = windDir * Math.pow(age, 0.85) * spreadLon;
        const waveLat = Math.sin(age * 7.0 + s.phase * 6.28) * spreadLat * age * 0.45;
        const latOffset = s.latJitter * spreadLat * Math.pow(age, 0.65) + waveLat + item.wind.driftLat * age * 24;
        const lat = THREE.MathUtils.clamp(baseLat + latOffset, -86, 86);
        const lon = baseLon + lonOffset;
        const alt = 1.008 + Math.sin(Math.min(1, age * 3.2) * Math.PI * 0.5) * altMax * (0.65 + 0.35 * s.altJitter);
        latLonToVector3(lat, lon, alt, tmp);

        this.ashPos[cursor * 3] = tmp.x;
        this.ashPos[cursor * 3 + 1] = tmp.y;
        this.ashPos[cursor * 3 + 2] = tmp.z;

        const hotFactor = Math.max(0, 1 - age * 5.2);
        this.ashCol[cursor * 3] = 0.62 + hotFactor * 0.38;
        this.ashCol[cursor * 3 + 1] = 0.66 - hotFactor * 0.18;
        this.ashCol[cursor * 3 + 2] = 0.74 - hotFactor * 0.52;

        this.ashSize[cursor] = s.size * (0.45 + age * 1.35) * (0.7 + (item.vei - 4) * 0.14);
        this.ashAlpha[cursor] = Math.min(1, age * 9) * Math.pow(1 - age, 1.15) * 0.36;
      }
    }

    for (let i = cursor; i < this.maxAsh; i++) {
      this.ashAlpha[i] = 0;
    }

    const g = this.ashPoints.geometry;
    g.attributes.position.needsUpdate = true;
    g.attributes.aColor.needsUpdate = true;
    g.attributes.aSize.needsUpdate = true;
    g.attributes.aAlpha.needsUpdate = true;
  }
}

/**
 * 基于火山真实 GVP 字段（ts 构造背景、el 海拔、t 火山类型、rock 主要岩石）
 * 动态生成地壳-地幔岩浆通道观测站级 SVG 剖面图
 */
export function buildTectonicSvg(v, nearestPlate = null) {
  const ts = v.ts || '';
  const isSubduction = /Subduction/i.test(ts);
  const isRift = /Rift/i.test(ts);
  const isOceanic = /Oceanic crust/i.test(ts);
  const isIntermediate = /Intermediate crust/i.test(ts);
  const isSubmarine = typeof v.el === 'number' && v.el < 0;
  const isCaldera = /Caldera/i.test(v.t || '');
  const isShield = /Shield/i.test(v.t || '');

  // 地壳厚度视觉比例
  const crustLabel = isOceanic ? '大洋地壳 (<15 km)' : isIntermediate ? '过渡型地壳 (15–25 km)' : '大陆地壳 (>25 km)';
  const crustDepth = isOceanic ? 26 : isIntermediate ? 36 : 48;
  const surfaceY = 64;
  const mohoY = surfaceY + crustDepth;

  // 岩石化学成分 → 硅质/黏度特征
  const rock = v.rock || '';
  let magmaChemistry = '中基性岩浆 · 中等黏度';
  let magmaColor = '#ff7b3a';
  if (/Rhyolite|Dacite/i.test(rock)) {
    magmaChemistry = '高硅质长英岩浆 · 高黏度易储气爆破';
    magmaColor = '#ff4b3e';
  } else if (/Basalt|Picro/i.test(rock)) {
    magmaChemistry = '玄武质基性岩浆 · 高温低黏度溢流';
    magmaColor = '#ff9a2e';
  } else if (/Foidite|Phonolite|Trachy/i.test(rock)) {
    magmaChemistry = '碱性/过碱性特种岩浆 · 裂谷/板内富挥发分';
    magmaColor = '#ff6392';
  }

  // 火山地表轮廓
  let edificePath = '';
  if (isCaldera) {
    edificePath = `M 146 ${surfaceY} L 166 ${surfaceY - 16} L 173 ${surfaceY - 9} L 187 ${surfaceY - 9} L 194 ${surfaceY - 16} L 214 ${surfaceY} Z`;
  } else if (isShield) {
    edificePath = `M 126 ${surfaceY} Q 160 ${surfaceY - 13} 180 ${surfaceY - 14} Q 200 ${surfaceY - 13} 234 ${surfaceY} Z`;
  } else {
    edificePath = `M 152 ${surfaceY} L 177 ${surfaceY - 24} L 183 ${surfaceY - 24} L 208 ${surfaceY} Z`;
  }
  const ventTopY = isCaldera ? surfaceY - 9 : isShield ? surfaceY - 14 : surfaceY - 24;

  // 构造深部机制图形
  let mechanismSvg = '';
  let mechanismTitle = '';
  if (isSubduction) {
    mechanismTitle = '俯冲带流体交代部分熔融';
    mechanismSvg = `
      <!-- 俯冲大洋板片 -->
      <path d="M 12 ${surfaceY + 4} L 96 ${surfaceY + 6} L 245 ${mohoY + 52} L 228 ${mohoY + 64} L 88 ${surfaceY + 22} L 12 ${surfaceY + 20} Z"
            fill="url(#slabGrad)" stroke="rgba(98,220,255,0.42)" stroke-width="1.2" />
      <!-- 海沟标识 -->
      <path d="M 88 ${surfaceY} Q 96 ${surfaceY + 11} 106 ${surfaceY}" fill="rgba(22,88,160,0.65)" />
      <text x="95" y="${surfaceY - 5}" fill="#7ad7ff" font-size="8.5" text-anchor="middle">俯冲海沟</text>
      <!-- 板片脱水箭头 -->
      <line x1="158" y1="${mohoY + 16}" x2="172" y2="${mohoY - 2}" stroke="#4de1ff" stroke-width="1.2" stroke-dasharray="2,2" />
      <line x1="172" y1="${mohoY + 24}" x2="180" y2="${mohoY + 2}" stroke="#4de1ff" stroke-width="1.2" stroke-dasharray="2,2" />
      <text x="132" y="${mohoY + 34}" fill="#8fd8ff" font-size="8.5" transform="rotate(25 132 ${mohoY + 34})">俯冲板片脱水熔融</text>
    `;
  } else if (isRift) {
    mechanismTitle = '裂谷拉张减压上涌';
    mechanismSvg = `
      <!-- 软流圈上拱脊 -->
      <path d="M 118 168 Q 180 ${mohoY - 14} 242 168 Z" fill="url(#plumeGrad)" opacity="0.72" />
      <!-- 两侧拉张箭头 -->
      <path d="M 122 ${surfaceY + 16} L 86 ${surfaceY + 16} M 93 ${surfaceY + 12} L 86 ${surfaceY + 16} L 93 ${surfaceY + 20}"
            stroke="#4de1ff" stroke-width="1.5" fill="none" stroke-linecap="round" />
      <path d="M 238 ${surfaceY + 16} L 274 ${surfaceY + 16} M 267 ${surfaceY + 12} L 274 ${surfaceY + 16} L 267 ${surfaceY + 20}"
            stroke="#4de1ff" stroke-width="1.5" fill="none" stroke-linecap="round" />
      <text x="104" y="${surfaceY + 30}" fill="#8fd8ff" font-size="8.5" text-anchor="middle">岩石圈拉张</text>
      <text x="256" y="${surfaceY + 30}" fill="#8fd8ff" font-size="8.5" text-anchor="middle">裂谷扩张</text>
    `;
  } else {
    mechanismTitle = '板内深部地幔热柱（热点）';
    mechanismSvg = `
      <!-- 深源地幔热柱 -->
      <path d="M 156 168 Q 168 ${mohoY + 16} 166 ${mohoY - 4} L 194 ${mohoY - 4} Q 192 ${mohoY + 16} 204 168 Z"
            fill="url(#plumeGrad)" opacity="0.82" />
      <text x="236" y="${mohoY + 36}" fill="#ffb37a" font-size="8.5">深源地幔热柱上涌</text>
    `;
  }

  const oceanLayer = isSubmarine
    ? `<rect x="0" y="${ventTopY - 12}" width="360" height="${surfaceY - (ventTopY - 12)}" fill="rgba(22, 118, 198, 0.34)" />
       <line x1="0" y1="${ventTopY - 12}" x2="360" y2="${ventTopY - 12}" stroke="#4de1ff" stroke-width="1" stroke-dasharray="4,3" />
       <text x="14" y="${ventTopY - 16}" fill="#7ce8ff" font-size="8.5">海平面 (0 m) · 海底水深 ${Math.abs(v.el)} m</text>`
    : '';

  const plateTag = nearestPlate
    ? `距最近板块边界 ${nearestPlate.distanceKm} km${nearestPlate.subduction ? '（俯冲带）' : '（洋脊/断层）'}`
    : crustLabel;

  return `
    <div class="tectonic-diagram-card">
      <div class="tectonic-diagram-head">
        <span>构造与岩浆通道剖面</span>
        <small>${mechanismTitle}</small>
      </div>
      <svg viewBox="0 0 360 172" class="tectonic-svg" role="img" aria-label="${mechanismTitle}地质剖面示意">
        <defs>
          <linearGradient id="mantleGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="#3a1714" />
            <stop offset="100%" stop-color="#16090b" />
          </linearGradient>
          <linearGradient id="crustGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="#23324a" />
            <stop offset="100%" stop-color="#152033" />
          </linearGradient>
          <linearGradient id="slabGrad" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stop-color="#1d3552" />
            <stop offset="100%" stop-color="#0e1b2c" />
          </linearGradient>
          <linearGradient id="plumeGrad" x1="0" y1="1" x2="0" y2="0">
            <stop offset="0%" stop-color="${magmaColor}" stop-opacity="0.18" />
            <stop offset="100%" stop-color="${magmaColor}" stop-opacity="0.85" />
          </linearGradient>
        </defs>

        <!-- 天空背景 -->
        <rect x="0" y="0" width="360" height="${surfaceY}" fill="#070d18" />
        ${oceanLayer}

        <!-- 上地幔 / 软流圈 -->
        <rect x="0" y="${mohoY}" width="360" height="${172 - mohoY}" fill="url(#mantleGrad)" />

        <!-- 地壳层 -->
        <rect x="0" y="${surfaceY}" width="360" height="${crustDepth}" fill="url(#crustGrad)" stroke="rgba(255,255,255,0.12)" stroke-width="0.8" />
        <line x1="0" y1="${mohoY}" x2="360" y2="${mohoY}" stroke="rgba(255,158,106,0.38)" stroke-width="1" stroke-dasharray="3,3" />
        <text x="348" y="${surfaceY + 13}" fill="#9ab0cc" font-size="8.5" text-anchor="end">${crustLabel}</text>
        <text x="348" y="${mohoY + 13}" fill="#d88c6c" font-size="8.5" text-anchor="end">莫霍面 · 上地幔</text>

        ${mechanismSvg}

        <!-- 火山锥体 -->
        <path d="${edificePath}" fill="#2c3e5a" stroke="rgba(255,255,255,0.28)" stroke-width="1" />

        <!-- 地壳浅部岩浆房与上升通道 -->
        <ellipse cx="180" cy="${surfaceY + crustDepth * 0.56}" rx="20" ry="9" fill="${magmaColor}" opacity="0.88" class="magma-pulse" />
        <path d="M 180 ${mohoY + 18} Q 178 ${surfaceY + crustDepth * 0.7} 180 ${surfaceY + crustDepth * 0.56} L 180 ${ventTopY}"
              stroke="${magmaColor}" stroke-width="3.2" stroke-linecap="round" fill="none" class="magma-conduit" />
        <circle cx="180" cy="${ventTopY}" r="3.2" fill="#fff3d1" class="magma-pulse" />

        <!-- 喷发烟羽示意 -->
        <path d="M 180 ${ventTopY - 2} Q 174 ${ventTopY - 16} 194 ${ventTopY - 22}"
              stroke="rgba(255,196,150,0.62)" stroke-width="2" fill="none" stroke-dasharray="2,2" />
      </svg>
      <div class="tectonic-diagram-foot">
        <span>${magmaChemistry}</span>
        <em>${plateTag}</em>
      </div>
    </div>
  `;
}

