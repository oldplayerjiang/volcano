/**
 * 火脉观测报告 · 把探索足迹生成可分享的海报
 * 纯 canvas 绘制，不依赖 WebGL 截图，稳定可导出。
 */

import { passportStats, evaluateBadges } from './passport.js';

const W = 900;
const H = 1200;

/** 等距圆柱投影：经纬度 → 海报中地球圆盘内的像素 */
function project(lat, lon, cx, cy, r) {
  const phi = (lat * Math.PI) / 180;
  const lambda = (lon * Math.PI) / 180;
  // 简易正射投影，呈现半球感
  const x = Math.cos(phi) * Math.sin(lambda);
  const y = -Math.sin(phi);
  const visible = Math.cos(phi) * Math.cos(lambda) >= -0.15;
  return { x: cx + x * r, y: cy + y * r, visible };
}

/** 生成报告并返回 canvas，调用方可 toDataURL 导出 */
export function renderReport(passport, list, { title = '火脉观测报告', subtitle = 'TERRA IGNEA · FIELD REPORT' } = {}) {
  const canvas = typeof document !== 'undefined' ? document.createElement('canvas') : null;
  if (!canvas) return null;
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');

  // 背景
  const bg = ctx.createLinearGradient(0, 0, 0, H);
  bg.addColorStop(0, '#0b1220');
  bg.addColorStop(0.5, '#0a0f1c');
  bg.addColorStop(1, '#050810');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  // 星点
  let seed = 2026;
  const rnd = () => { seed = (seed * 9301 + 49297) % 233280; return seed / 233280; };
  for (let i = 0; i < 160; i += 1) {
    ctx.beginPath();
    ctx.arc(rnd() * W, rnd() * H * 0.62, rnd() * 1.4 + 0.3, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(200,220,255,' + (rnd() * 0.5 + 0.1) + ')';
    ctx.fill();
  }

  // 标题
  ctx.textAlign = 'center';
  ctx.fillStyle = '#ff9a5c';
  ctx.font = '600 20px sans-serif';
  ctx.fillText(subtitle, W / 2, 78);
  ctx.fillStyle = '#f2f6fc';
  ctx.font = '700 52px serif';
  ctx.fillText(title, W / 2, 140);
  ctx.fillStyle = '#8c95a6';
  ctx.font = '18px sans-serif';
  const date = new Date();
  const dateStr = date.getFullYear() + '.' + String(date.getMonth() + 1).padStart(2, '0') + '.' + String(date.getDate()).padStart(2, '0');
  ctx.fillText('生成于 ' + dateStr + ' · 全球火山空间观测站', W / 2, 176);

  // 地球圆盘
  const cx = W / 2;
  const cy = 470;
  const r = 250;
  const ocean = ctx.createRadialGradient(cx - r * 0.3, cy - r * 0.3, r * 0.1, cx, cy, r);
  ocean.addColorStop(0, '#1a3a5c');
  ocean.addColorStop(0.6, '#0e2038');
  ocean.addColorStop(1, '#07101f');
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fillStyle = ocean;
  ctx.fill();
  ctx.strokeStyle = 'rgba(120,180,255,0.35)';
  ctx.lineWidth = 2;
  ctx.stroke();
  // 经纬网
  ctx.strokeStyle = 'rgba(120,180,255,0.08)';
  ctx.lineWidth = 1;
  for (let lat = -60; lat <= 60; lat += 30) {
    const yy = cy - Math.sin((lat * Math.PI) / 180) * r;
    const ww = Math.cos((lat * Math.PI) / 180) * r;
    ctx.beginPath();
    ctx.ellipse(cx, yy, ww, 12, 0, 0, Math.PI * 2);
    ctx.stroke();
  }
  for (let lon = -150; lon <= 150; lon += 30) {
    ctx.beginPath();
    ctx.ellipse(cx, cy, Math.abs(Math.cos((lon * Math.PI) / 180)) * r, r, 0, 0, Math.PI * 2);
    ctx.stroke();
  }

  // 火环光带（示意）
  ctx.beginPath();
  for (let lon = -180; lon <= 180; lon += 3) {
    const lat = -8 + 18 * Math.sin(((lon + 120) * Math.PI) / 180) + 22 * Math.sin(((lon - 60) * Math.PI) / 90);
    const p = project(lat, lon, cx, cy, r);
    if (lon === -180) ctx.moveTo(p.x, p.y); else if (p.visible) ctx.lineTo(p.x, p.y);
  }
  ctx.strokeStyle = 'rgba(255,110,60,0.45)';
  ctx.lineWidth = 3;
  ctx.stroke();

  // 访问过的火山点
  const stats = passportStats(passport, list);
  const ids = new Set((passport.visited || []).map(String));
  for (const v of list) {
    if (!ids.has(String(v.id))) continue;
    const p = project(v.la, v.lo, cx, cy, r);
    if (!p.visible) continue;
    ctx.beginPath();
    ctx.arc(p.x, p.y, 4, 0, Math.PI * 2);
    ctx.fillStyle = '#ffb46b';
    ctx.fill();
    ctx.beginPath();
    ctx.arc(p.x, p.y, 9, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(255,150,80,0.4)';
    ctx.lineWidth = 1;
    ctx.stroke();
  }

  // 统计数字
  const statsY = 800;
  const items = [
    [String(stats.count), '座火山'],
    [String(stats.countries), '个国家'],
    [String(stats.highest), 'm 最高'],
    ['Lv.' + stats.level, '勘测等级']
  ];
  const gap = W / 4;
  items.forEach(([num, label], i) => {
    const x = gap * i + gap / 2;
    ctx.textAlign = 'center';
    ctx.fillStyle = '#ffd3a0';
    ctx.font = '700 38px sans-serif';
    ctx.fillText(num, x, statsY);
    ctx.fillStyle = '#8c95a6';
    ctx.font = '16px sans-serif';
    ctx.fillText(label, x, statsY + 28);
  });

  // 徽章
  const badges = evaluateBadges(passport, list).filter((b) => b.unlocked);
  const by = 900;
  ctx.textAlign = 'left';
  ctx.fillStyle = '#8c95a6';
  ctx.font = '14px sans-serif';
  ctx.fillText('已点亮徽章  ' + badges.length + ' / 7', 70, by);
  badges.forEach((b, i) => {
    const x = 70 + (i % 4) * 200;
    const y = by + 40 + Math.floor(i / 4) * 54;
    ctx.fillStyle = 'rgba(255,140,70,0.12)';
    ctx.strokeStyle = 'rgba(255,140,70,0.5)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    // Safari 16.4 以下无 roundRect，退化为普通矩形，避免整个报告生成失败
    if (typeof ctx.roundRect === 'function') ctx.roundRect(x, y, 180, 40, 8);
    else ctx.rect(x, y, 180, 40);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#ffd3a0';
    ctx.font = '15px sans-serif';
    ctx.fillText('★ ' + b.name, x + 14, y + 26);
  });

  // 文案
  ctx.textAlign = 'center';
  ctx.fillStyle = '#cbd5e6';
  ctx.font = '18px serif';
  const line = stats.count === 0
    ? '旅程才刚刚开始，地球的心跳等待你聆听。'
    : stats.count < 10
      ? '已踏勘 ' + stats.count + ' 座火山，每一次接近都是与地球深处的对话。'
      : '跨越 ' + stats.countries + ' 个国家，' + stats.count + ' 座火山的火脉已成你的地图。'
  ctx.fillText(line, W / 2, 1060);
  ctx.fillStyle = '#5c6a80';
  ctx.font = '13px sans-serif';
  ctx.fillText('TERRA IGNEA · 全球火山空间观测站 · 数据来自 GVP', W / 2, 1140);

  return canvas;
}

/** 导出为 PNG 并触发下载 */
export function downloadReport(canvas, filename = '火脉观测报告.png') {
  if (!canvas) return false;
  try {
    const url = canvas.toDataURL('image/png');
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    return true;
  } catch { return false; }
}
