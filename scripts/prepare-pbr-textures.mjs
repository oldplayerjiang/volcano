/**
 * 生成尔塔阿雷写实渲染所需的无缝 PBR 贴图（albedo / normal / roughness）。
 * 纯程序化多尺度噪声 + 真实照片色调校准，输出 1024×1024 PNG。
 */
import sharp from 'sharp';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = path.join(root, 'public', 'models', 'specimens', 'textures');
fs.mkdirSync(out, { recursive: true });
const S = 1024;

function hash(ix, iy, seed) {
  let h = Math.imul(ix, 374761393) + Math.imul(iy, 668265263) + Math.imul(seed, 1442695041);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
function noise(x, y, seed) {
  const ix = Math.floor(x), iy = Math.floor(y);
  let fx = x - ix, fy = y - iy;
  fx = fx * fx * (3 - 2 * fx); fy = fy * fy * (3 - 2 * fy);
  const a = hash(ix, iy, seed), b = hash(ix + 1, iy, seed);
  const c = hash(ix, iy + 1, seed), d = hash(ix + 1, iy + 1, seed);
  return (a * (1 - fx) + b * fx) * (1 - fy) + (c * (1 - fx) + d * fx) * fy;
}
// 周期性噪声保证纹理可无缝平铺
function tileNoise(u, v, freq, seed) {
  const x = u * freq, y = v * freq;
  const ix = Math.floor(x), iy = Math.floor(y);
  let fx = x - ix, fy = y - iy;
  fx = fx * fx * (3 - 2 * fx); fy = fy * fy * (3 - 2 * fy);
  const m = (n) => ((n % freq) + freq) % freq;
  const a = hash(m(ix), m(iy), seed), b = hash(m(ix + 1), m(iy), seed);
  const c = hash(m(ix), m(iy + 1), seed), d = hash(m(ix + 1), m(iy + 1), seed);
  return (a * (1 - fx) + b * fx) * (1 - fy) + (c * (1 - fx) + d * fx) * fy;
}
function fbm(u, v, base, oct, seed) {
  let sum = 0, amp = 0.5, norm = 0, f = base;
  for (let i = 0; i < oct; i++) {
    sum += amp * tileNoise(u, v, f, seed + i * 17);
    norm += amp; amp *= 0.52; f *= 2;
  }
  return sum / norm;
}
function writePng(name, buf) {
  return sharp(buf, { raw: { width: S, height: S, channels: 3 } }).png().toFile(path.join(out, name));
}
function normalFromHeight(h, strength) {
  const out = Buffer.alloc(S * S * 3);
  const at = (x, y) => h[(((y + S) % S) * S + ((x + S) % S))];
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const dx = (at(x + 1, y) - at(x - 1, y)) * strength;
    const dy = (at(x, y + 1) - at(x, y - 1)) * strength;
    let nx = -dx, ny = -dy, nz = 1;
    const l = Math.hypot(nx, ny, nz); nx /= l; ny /= l; nz /= l;
    const i = (y * S + x) * 3;
    out[i] = Math.round((nx * 0.5 + 0.5) * 255);
    out[i + 1] = Math.round((ny * 0.5 + 0.5) * 255);
    out[i + 2] = Math.round((nz * 0.5 + 0.5) * 255);
  }
  return out;
}

// 1. 玄武岩：块状节理、气孔、氧化锈斑
const bh = new Float32Array(S * S);
const ba = Buffer.alloc(S * S * 3), br = Buffer.alloc(S * S * 3);
for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
  const u = x / S, v = y / S;
  const macro = fbm(u, v, 4, 5, 11);
  const grain = fbm(u, v, 32, 4, 29);
  const vesicle = Math.pow(tileNoise(u, v, 96, 47), 6); // 气孔
  const rust = Math.max(0, fbm(u, v, 6, 4, 71) - 0.56) * 2.2;
  const h = macro * 0.55 + grain * 0.35 - vesicle * 0.42;
  bh[y * S + x] = h;
  const base = 0.12 + macro * 0.16 + grain * 0.10 - vesicle * 0.10;
  const i = (y * S + x) * 3;
  ba[i] = Math.min(255, Math.round((base * 1.05 + rust * 0.30) * 255));
  ba[i + 1] = Math.min(255, Math.round((base * 0.96 + rust * 0.13) * 255));
  ba[i + 2] = Math.min(255, Math.round((base * 0.92 + rust * 0.04) * 255));
  const rough = Math.min(255, Math.round((0.74 + grain * 0.22 + vesicle * 0.12) * 255));
  br[i] = br[i + 1] = br[i + 2] = rough;
}
await Promise.all([writePng('basalt-albedo.png', ba), writePng('basalt-normal.png', normalFromHeight(bh, 9)), writePng('basalt-rough.png', br)]);

// 2. 沉积/凝灰岩地层：细密水平层理 + 颗粒
const sh = new Float32Array(S * S);
const sa = Buffer.alloc(S * S * 3), sr = Buffer.alloc(S * S * 3);
for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
  const u = x / S, v = y / S;
  const warp = (fbm(u, v, 4, 3, 91) - 0.5) * 0.035;
  const lam = 0.5 + 0.5 * Math.sin((v + warp) * Math.PI * 2 * 18);
  const fine = 0.5 + 0.5 * Math.sin((v + warp) * Math.PI * 2 * 72);
  const grain = fbm(u, v, 48, 3, 103);
  const h = lam * 0.55 + fine * 0.18 + grain * 0.27;
  sh[y * S + x] = h;
  const band = 0.34 + lam * 0.30 + fine * 0.08 + grain * 0.14;
  const i = (y * S + x) * 3;
  sa[i] = Math.min(255, Math.round(band * 1.18 * 255));
  sa[i + 1] = Math.min(255, Math.round(band * 0.90 * 255));
  sa[i + 2] = Math.min(255, Math.round(band * 0.67 * 255));
  const rough = Math.min(255, Math.round((0.82 + grain * 0.16) * 255));
  sr[i] = sr[i + 1] = sr[i + 2] = rough;
}
await Promise.all([writePng('strata-albedo.png', sa), writePng('strata-normal.png', normalFromHeight(sh, 6))]);

// 3. 达纳基尔盐碱荒漠：Voronoi 多边形龟裂盐壳 + 盐粒
const CELLS = 26;
const sites = [];
for (let cy = 0; cy < CELLS; cy++) for (let cx = 0; cx < CELLS; cx++) {
  sites.push([cx + 0.15 + hash(cx, cy, 131) * 0.7, cy + 0.15 + hash(cx, cy, 157) * 0.7]);
}
const kh = new Float32Array(S * S);
const ka = Buffer.alloc(S * S * 3);
for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
  const u = x / S, v = y / S;
  const wu = (fbm(u, v, 8, 3, 211) - 0.5) * 0.022;
  const wv = (fbm(u, v, 8, 3, 223) - 0.5) * 0.022;
  const gx = (u + wu) * CELLS, gy = (v + wv) * CELLS;
  const ix = Math.floor(gx), iy = Math.floor(gy);
  let d1 = 99, d2 = 99;
  for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
    const cx = ((ix + dx) % CELLS + CELLS) % CELLS;
    const cy = ((iy + dy) % CELLS + CELLS) % CELLS;
    const s = sites[cy * CELLS + cx];
    const px = s[0] + Math.floor((ix + dx) / CELLS) * CELLS;
    const py = s[1] + Math.floor((iy + dy) / CELLS) * CELLS;
    const d = Math.hypot(gx - px, gy - py);
    if (d < d1) { d2 = d1; d1 = d; } else if (d < d2) d2 = d;
  }
  const edge = Math.max(0, Math.min(1, (d2 - d1) / 0.13));
  const plate = edge * edge * (3 - 2 * edge); // 0=裂缝, 1=盐壳板块
  const grain = fbm(u, v, 64, 3, 179);
  const macro = fbm(u, v, 5, 3, 191);
  kh[y * S + x] = plate * 0.62 + grain * 0.26 + macro * 0.12;
  const base = 0.30 + plate * 0.24 + grain * 0.10 + macro * 0.10;
  const i = (y * S + x) * 3;
  ka[i] = Math.min(255, Math.round(base * 1.16 * 255));
  ka[i + 1] = Math.min(255, Math.round(base * 1.02 * 255));
  ka[i + 2] = Math.min(255, Math.round(base * 0.86 * 255));
}
await Promise.all([writePng('salt-albedo.png', ka), writePng('salt-normal.png', normalFromHeight(kh, 7))]);
console.log('PBR textures ready');