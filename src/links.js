import { wgs84ToGcj02 } from './coords.js';

/**
 * 国内平台链接生成。
 * - 搜索链接：按火山中文名自动跳转到百度图片/B站/微博，覆盖全部火山。
 * - 卫星图：高德/百度/天地图的卫星影像或街景。
 * - 精选直链：人工整理的著名火山资料页，覆盖有限但更精准。
 */

const enc = (s) => encodeURIComponent(s || '火山');

/** 按中文名生成各平台的搜索/图片/视频链接 */
export function platformLinks(v) {
  const name = v.zh || v.n;
  const query = enc(name);
  const baiduImage = `https://image.baidu.com/search/index?tn=baiduimage&word=${query}`;
  const bilibili = `https://search.bilibili.com/all?keyword=${query}`;
  const weibo = `https://s.weibo.com/weibo?q=${query}`;
  const baike = `https://baike.baidu.com/item/${query}`;
  return [
    { label: '百度图片', url: baiduImage },
    { label: 'B 站视频', url: bilibili },
    { label: '微博', url: weibo },
    { label: '百度百科', url: baike }
  ];
}

/** 生成国内地图的卫星影像/街景链接（坐标转换为各平台所需坐标系） */
export function satelliteLinks(v) {
  const gcj = wgs84ToGcj02(v.lo, v.la);
  const lat = gcj.lat.toFixed(6);
  const lon = gcj.lon.toFixed(6);
  const name = enc(v.zh || v.n);

  // 高德：web 端 URI，卫星图通过 ltype 切换
  const amap = `https://uri.amap.com/marker?position=${lon},${lat}&name=${name}&src=volcano-globe&coordinate=gaode&callnative=0&layer=satellite`;
  // 百度：BD-09 近似（直接在 GCJ-02 基础上再偏移），这里用更简单的高德/天地图组合
  const tianditu = `https://map.tianditu.gov.cn/#?latlon=${lat},${lon}&zoom=12&layer=img`;
  // 腾讯地图：使用 GCJ-02 坐标
  const qq = `https://apis.map.qq.com/uri/v1/marker?marker=coord:${lat},${lon};title:${name}&referer=volcano-globe`;
  return [
    { label: '高德卫星图', url: amap },
    { label: '天地图影像', url: tianditu },
    { label: '腾讯地图', url: qq }
  ];
}

/**
 * 人工整理的著名火山资料直链（百度百科词条 / 权威媒体页面）。
 * 只覆盖部分火山，键为 GVP Volcano_Number。
 */
const CURATED = {
  '332010': { label: '基拉韦厄 · 百度百科', url: 'https://baike.baidu.com/item/%E5%9F%BA%E6%8B%89%E9%9F%A6%E5%8E%84%E7%81%AB%E5%B1%B1' },
  '332020': { label: '冒纳罗亚 · 百度百科', url: 'https://baike.baidu.com/item/%E5%86%92%E7%BA%B3%E7%BD%97%E4%BA%9A%E7%81%AB%E5%B1%B1' },
  '211040': { label: '斯特龙博利 · 百度百科', url: 'https://baike.baidu.com/item/%E6%96%AF%E7%89%B9%E9%BE%99%E5%8D%9A%E5%88%A9%E7%81%AB%E5%B1%B1' },
  '211020': { label: '维苏威 · 百度百科', url: 'https://baike.baidu.com/item/%E7%BB%B4%E8%8B%8F%E5%A8%81%E7%81%AB%E5%B1%B1' },
  '211060': { label: '埃特纳 · 百度百科', url: 'https://baike.baidu.com/item/%E5%9F%83%E7%89%B9%E7%BA%B3%E7%81%AB%E5%B1%B1' },
  '212040': { label: '圣托里尼 · 百度百科', url: 'https://baike.baidu.com/item/%E5%9C%A3%E6%89%98%E9%87%8C%E5%B0%BC' },
  '283030': { label: '富士山 · 百度百科', url: 'https://baike.baidu.com/item/%E5%AF%8C%E5%A3%AB%E5%B1%B1' },
  '282080': { label: '樱岛火山 · 百度百科', url: 'https://baike.baidu.com/item/%E6%A8%B1%E5%B2%9B%E7%81%AB%E5%B1%B1' },
  '305060': { label: '长白山 · 百度百科', url: 'https://baike.baidu.com/item/%E9%95%BF%E7%99%BD%E5%B1%B1' },
  '305030': { label: '五大连池 · 百度百科', url: 'https://baike.baidu.com/item/%E4%BA%94%E5%A4%A7%E8%BF%9E%E6%B1%A0' },
  '275110': { label: '腾冲火山 · 百度百科', url: 'https://baike.baidu.com/item/%E8%85%BE%E5%86%B2%E7%81%AB%E5%B1%B1' },
  '305040': { label: '镜泊湖火山 · 百度百科', url: 'https://baike.baidu.com/item/%E9%95%9C%E6%B3%8A%E6%B9%96%E7%81%AB%E5%B1%B1%E7%BE%A4' },
  '273083': { label: '皮纳图博 · 百度百科', url: 'https://baike.baidu.com/item/%E7%9A%AE%E7%BA%B3%E5%9B%BE%E5%8D%9A%E7%81%AB%E5%B1%B1' },
  '264040': { label: '坦博拉 · 百度百科', url: 'https://baike.baidu.com/item/%E5%9D%A6%E5%8D%9A%E6%8B%89%E7%81%AB%E5%B1%B1' },
  '262000': { label: '喀拉喀托 · 百度百科', url: 'https://baike.baidu.com/item/%E5%96%80%E6%8B%89%E5%96%80%E6%89%98%E7%81%AB%E5%B1%B1' },
  '321050': { label: '圣海伦斯 · 百度百科', url: 'https://baike.baidu.com/item/%E5%9C%A3%E6%B5%B7%E4%BC%A6%E6%96%AF%E7%81%AB%E5%B1%B1' },
  '243040': { label: '汤加火山 · 百度百科', url: 'https://baike.baidu.com/item/%E6%B4%AA%E9%98%BF%E5%93%88%E9%98%BF%E5%B8%95%E4%BC%8A%E5%B2%9B%E7%81%AB%E5%B1%B1' },
  '311240': { label: '克利夫兰 · 百度百科', url: 'https://baike.baidu.com/item/%E5%85%8B%E5%88%A9%E5%A4%AB%E5%85%B0%E7%81%AB%E5%B1%B1' },
  '257100': { label: '亚苏尔 · 百度百科', url: 'https://baike.baidu.com/item/%E4%BA%9A%E8%8B%8F%E5%B0%94%E7%81%AB%E5%B1%B1' }
};

export function curatedLinks(v) {
  return CURATED[v.id] ? [CURATED[v.id]] : [];
}
