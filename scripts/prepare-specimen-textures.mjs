/**
 * 从本地真实照片与 8K 卫星影像提取尔塔阿雷标本所需的 PBR 贴图。
 * 来源：public/videos/posters/erta-ale.webp（GVP 熔岩湖实拍）、public/textures/earth_8k.jpg。
 */
import sharp from 'sharp';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outDir = path.join(root, 'public', 'models', 'specimens', 'textures');
fs.mkdirSync(outDir, { recursive: true });

const photo = path.join(root, 'public', 'videos', 'posters', 'erta-ale.webp');
const earth = path.join(root, 'public', 'textures', 'earth_8k.jpg');

// 1. 真实熔岩湖照片（放大并轻度锐化，作为 BaseColor + Emission 贴图）
await sharp(photo).resize(960, 540, { kernel: 'lanczos3' }).sharpen().png().toFile(path.join(outDir, 'lava-photo.png'));

// 2. 从真实照片提取发光强度图：红/橙高亮熔岩裂纹 → 自发光遮罩
const { data, info } = await sharp(photo).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
const emissive = Buffer.alloc(info.width * info.height * 3);
const cracks = Buffer.alloc(info.width * info.height * 3);
for (let i = 0; i < info.width * info.height; i++) {
  const r = data[i * 4], g = data[i * 4 + 1], b = data[i * 4 + 2];
  const heat = Math.max(0, Math.min(1, (r - 60) / 185)) * Math.max(0, Math.min(1, 0.45 + (g - 20) / 140));
  const e = Math.pow(heat, 1.35);
  emissive[i * 3] = Math.min(255, Math.round(255 * e));
  emissive[i * 3 + 1] = Math.min(255, Math.round(150 * e * e));
  emissive[i * 3 + 2] = Math.min(255, Math.round(32 * e * e * e));
  const c = Math.pow(Math.max(0, Math.min(1, (r - 95) / 160)), 2.2);
  cracks[i * 3] = Math.round(255 * c);
  cracks[i * 3 + 1] = Math.round(110 * c * c);
  cracks[i * 3 + 2] = Math.round(20 * c * c * c);
}
await sharp(emissive, { raw: { width: info.width, height: info.height, channels: 3 } }).resize(960, 540, { kernel: 'lanczos3' }).png().toFile(path.join(outDir, 'lava-emission.png'));
await sharp(cracks, { raw: { width: info.width, height: info.height, channels: 3 } }).resize(960, 540, { kernel: 'lanczos3' }).png().toFile(path.join(outDir, 'lava-cracks.png'));

// 3. 裁取尔塔阿雷周边真实卫星影像（13.601N, 40.666E，等距圆柱投影 ±1.2°）
const lat = 13.601, lon = 40.666, span = 1.2;
const latSpan = 1.2, lonSpan = 1.2;
const x = Math.round((lon + 180 - lonSpan) / 360 * 8192);
const y = Math.round((90 - (lat + latSpan)) / 180 * 4096);
const w = Math.round(2 * lonSpan / 360 * 8192);
const h = Math.round(2 * latSpan / 180 * 4096);
await sharp(earth).extract({ left: Math.max(0, x), top: Math.max(0, y), width: Math.max(8, w), height: Math.max(8, h) })
  .resize(512, 512, { kernel: 'lanczos3' }).modulate({ saturation: 1.15 }).sharpen().png()
  .toFile(path.join(outDir, 'afar-satellite.png'));

console.log('textures ready:', fs.readdirSync(outDir).join(', '));