/**
 * 3D 地形模式配置。
 * 默认使用 Esri / ArcGIS 提供的公开服务，无需 token，国内可访问性较好。
 * 如需更高精度，可在 Ionic 控制台申请 token 后填入 ionToken，并把 preferIon 设为 true。
 */
export const TERRAIN_CONFIG = {
  // Cesium Ion 访问令牌。留空则使用下方的公开服务。
  ionToken: '',
  // 为 true 且 ionToken 非空时，使用 Cesium World Terrain（高精度）；否则用 ArcGIS 公开地形
  preferIon: false,

  // 影像底图：Esri World Imagery（免 token，全球卫星影像）
  imageryUrl: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/',
  imageryCredit: '影像 © Esri, Maxar, Earthstar Geographics',

  // 地形：Esri WorldElevation3D（免 token）
  arcgisTerrainUrl: 'https://elevation3d.arcgis.com/arcgis/rest/services/WorldElevation3D/Terrain3D/ImageServer',

  // Cesium Ion 的地形资源 ID（preferIon 时使用）
  ionTerrainAssetId: 1,

  // 相机飞向火山后的默认参数
  flyHeight: 2600,
  flyRange: 5200,

  // 喷发特效参数（Cesium 原生粒子系统）
  eruption: {
    smokeRate: 45,       // 每秒烟粒子数
    fireRate: 30,        // 每秒火光粒子数
    smokeLifetime: 5.5,  // 烟粒子寿命（秒）
    fireLifetime: 1.8,
    plumeHeight: 900,    // 烟柱上升高度（米）
    shockEvery: 2.4      // 地面冲击波间隔（秒）
  },

  // 地形分析工具开关，均可在低性能场景关闭
  tools: {
    replay: true,
    profile: true,
    measure: true,
    compare: true
  },

  replay: {
    duration: 14,        // 一轮历史事件回放的秒数
    defaultPlaying: true
  },

  profile: {
    length: 12000,       // 剖面样线长度（米）
    samples: 48,         // 采样点数
    heading: 90          // 从火口向正东方向取样
  },

  // 视角预设：heading/pitch 为相对火口的相机角度，range 为距离（米）
  viewPresets: {
    overview: { heading: 30, pitch: -35, range: 6500, label: '全景' },
    side: { heading: 90, pitch: -12, range: 5200, label: '侧视' },
    top: { heading: 0, pitch: -89, range: 4200, label: '俯视' }
  }
};
