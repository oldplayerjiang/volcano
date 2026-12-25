import * as THREE from 'three';
import { haversineKm } from './coords.js';
import { latLonToVector3, vector3ToLatLon } from './globe.js';

/**
 * 极低轨火环地平线掠飞巡航系统 (Low-Orbit Horizon-Tilted Fire-Belt Autopilot)
 *
 * 与普通俯视球心镜头不同，航天器沿板块火链大圆样条在 ~1,520 km 极低轨道掠飞，
 * 镜头沿飞行切线向前倾斜凝视弯曲发光的地球大气边缘（Atmospheric Limb），
 * 并在过弯时叠加微倾侧滚转角（Roll Banking）与实时航电遥测读数。
 */

export const CRUISE_ROUTES = [
  {
    id: 'ring-of-fire',
    name: '环太平洋俯冲火环',
    en: 'CIRCUM-PACIFIC ARC',
    lens: 'orbit',
    visualStyle: 'spikes',
    desc: '自日本九州与富士山南下菲律宾、巽他弧，跨越西南太平洋海沟直抵汤加与新西兰陶波',
    volcanoIds: ['282110', '283030', '273083', '262000', '257100', '243040', '241070']
  },
  {
    id: 'east-african-rift',
    name: '东非大裂谷熔岩走廊',
    en: 'EAST AFRICAN RIFT',
    lens: 'magma',
    visualStyle: 'spikes',
    desc: '沿阿法尔三角永久熔岩湖尔塔阿雷向南掠过尼拉贡戈、碳酸盐奇观伦盖伊与印度洋热点',
    volcanoIds: ['221080', '223030', '222120', '233020']
  },
  {
    id: 'tethys-arc',
    name: '地中海—特提斯火链',
    en: 'MEDITERRANEAN – TETHYS',
    lens: 'orbit',
    visualStyle: 'markers',
    desc: '从大西洋拉帕尔马进入那不勒斯湾维苏威、埃奥利灯塔斯特龙博利、埃特纳、爱琴海圣托里尼至西亚高峰',
    volcanoIds: ['383010', '211020', '211040', '211060', '212040', '213040', '232010']
  },
  {
    id: 'ocean-hotspots',
    name: '大洋地幔柱与美洲火脊',
    en: 'MANTLE PLUMES & CORDILLERA',
    lens: 'relief',
    visualStyle: 'spikes',
    desc: '起飞于冰岛冰火洋脊，横跨夏威夷双子盾状巨山，掠入喀斯喀特圣海伦斯与赤道安第斯科托帕希',
    volcanoIds: ['372020', '373010', '332010', '332020', '321050', '352050']
  }
];

/** 计算从坐标 A 飞向坐标 B 的真航向角 (0..359°) */
export function computeHeadingDeg(lat1, lon1, lat2, lon2) {
  const toRad = Math.PI / 180;
  const p1 = lat1 * toRad;
  const p2 = lat2 * toRad;
  const dLon = (lon2 - lon1) * toRad;
  const y = Math.sin(dLon) * Math.cos(p2);
  const x = Math.cos(p1) * Math.sin(p2) - Math.sin(p1) * Math.cos(p2) * Math.cos(dLon);
  const brng = (Math.atan2(y, x) * 180) / Math.PI;
  return Math.round((brng + 360) % 360);
}

/**
 * 根据球面样条与归一化进度 u ∈ [0, 1] 计算低轨倾侧地平线相机姿态
 */
export function computeHorizonPose(curve, u, orbitRadius = 1.235) {
  const t = ((u % 1) + 1) % 1;
  const dt = 0.008;
  const tAhead = (t + dt) % 1;
  const tFurther = (t + dt * 2.2) % 1;

  const nadir = curve.getPointAt(t).normalize();
  const nextPt = curve.getPointAt(tAhead).normalize();
  const farPt = curve.getPointAt(tFurther).normalize();

  // 单位球面切向飞行速度向量
  const forward = nextPt.clone().sub(nadir);
  forward.addScaledVector(nadir, -forward.dot(nadir));
  if (forward.lengthSq() < 1e-8) forward.set(0, 1, 0).cross(nadir);
  forward.normalize();

  // 过弯横向曲率 → 细微滚转倾侧角 (banking)
  const forward2 = farPt.clone().sub(nextPt);
  forward2.addScaledVector(nextPt, -forward2.dot(nextPt)).normalize();
  const right = forward.clone().cross(nadir).normalize();
  const turnRate = THREE.MathUtils.clamp(forward2.dot(right) * 3.2, -0.22, 0.22);

  // 相机位于当前地面目标点略后上方，向前倾角约 56° 望向地球发光大气弧线
  const eye = nadir
    .clone()
    .multiplyScalar(orbitRadius)
    .addScaledVector(forward, -0.15);

  const lookAt = nadir
    .clone()
    .addScaledVector(forward, 0.66)
    .normalize()
    .multiplyScalar(0.99);

  const up = nadir.clone().addScaledVector(right, turnRate * 0.45).normalize();

  const curGeo = vector3ToLatLon(nadir);
  const aheadGeo = vector3ToLatLon(nextPt);
  const headingDeg = computeHeadingDeg(curGeo.lat, curGeo.lon, aheadGeo.lat, aheadGeo.lon);
  const altitudeKm = Math.round((eye.length() - 1) * 6371);

  return {
    eye,
    lookAt,
    up,
    lat: curGeo.lat,
    lon: curGeo.lon,
    headingDeg,
    altitudeKm
  };
}

export class OrbitalCruise {
  /**
   * @param {import('./globe.js').Globe} globe
   * @param {Array<object>} volcanoList
   * @param {{ onWaypoint?: (volcano: object, index: number, total: number) => void, onTelemetry?: (data: object) => void, onStop?: () => void }} [hooks]
   */
  constructor(globe, volcanoList, hooks = {}) {
    this.globe = globe;
    this.list = volcanoList || [];
    this.hooks = hooks;
    this.active = false;
    this.paused = false;
    this.route = null;
    this.waypoints = [];
    this.curve = null;
    this.u = 0;
    this.speed = 1;
    this.lapDurationSec = 42;
    this.currentWaypointIdx = -1;
  }

  start(routeId = 'ring-of-fire') {
    const def = CRUISE_ROUTES.find((r) => r.id === routeId) || CRUISE_ROUTES[0];
    const wps = def.volcanoIds
      .map((id) => this.list.find((v) => v.id === id))
      .filter(Boolean);
    if (wps.length < 2) return null;

    this.route = def;
    this.waypoints = wps;
    const pts = wps.map((v) => latLonToVector3(v.la, v.lo, 1));
    this.curve = new THREE.CatmullRomCurve3(pts, true, 'centripetal', 0.5);
    this.u = 0;
    this.lapDurationSec = Math.max(28, wps.length * 6.4);
    this.active = true;
    this.paused = false;
    this.currentWaypointIdx = -1;

    // 在地球上绘制闭合金色低轨航线导引弧
    const arcs = [];
    for (let i = 0; i < wps.length; i++) {
      const a = wps[i];
      const b = wps[(i + 1) % wps.length];
      arcs.push({
        from: [a.la, a.lo],
        to: [b.la, b.lo],
        color: '#f5b971',
        lift: 0.022
      });
    }
    this.globe.setConnectionArcs(arcs);

    this._applyFrame();
    return def;
  }

  togglePause() {
    if (!this.active) return false;
    this.paused = !this.paused;
    return this.paused;
  }

  setSpeed(mult = 1) {
    this.speed = THREE.MathUtils.clamp(Number(mult) || 1, 0.5, 2.5);
  }

  stop() {
    if (!this.active) return;
    this.active = false;
    this.paused = false;
    this.globe.clearExternalCameraPose();
    this.globe.clearConnectionArcs();
    this.hooks.onStop?.();
  }

  update(dt) {
    if (!this.active || !this.curve) return;
    if (!this.paused) {
      this.u = (this.u + (dt * this.speed) / this.lapDurationSec) % 1;
    }
    this._applyFrame();
  }

  _applyFrame() {
    const pose = computeHorizonPose(this.curve, this.u);
    this.globe.setExternalCameraPose(pose.eye, pose.lookAt, pose.up);

    // 计算当前最近与下一目标火山航点
    const n = this.waypoints.length;
    const exactIdx = this.u * n;
    const activeIdx = Math.floor(exactIdx + 0.12) % n;
    const nextIdx = (activeIdx + 1) % n;

    if (activeIdx !== this.currentWaypointIdx) {
      this.currentWaypointIdx = activeIdx;
      this.hooks.onWaypoint?.(this.waypoints[activeIdx], activeIdx, n);
    }

    const nextWp = this.waypoints[nextIdx];
    const distNextKm = Math.round(haversineKm(pose.lat, pose.lon, nextWp.la, nextWp.lo));

    this.hooks.onTelemetry?.({
      route: this.route,
      lat: pose.lat,
      lon: pose.lon,
      headingDeg: pose.headingDeg,
      altitudeKm: pose.altitudeKm,
      currentVolcano: this.waypoints[activeIdx],
      nextVolcano: nextWp,
      distNextKm,
      waypointIndex: activeIdx + 1,
      waypointTotal: n,
      paused: this.paused,
      speed: this.speed
    });
  }
}

