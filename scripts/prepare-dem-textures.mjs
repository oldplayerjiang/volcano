/** 从真实 Copernicus DEM 派生山体阴影、坡度与曲率贴图 */
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dir = path.join(root, 'public', 'models', 'specimens', 'textures');
const dem = JSON.parse(fs.readFileSync(path.join(root, 'public', 'models', 'specimens', 'erta-dem.json'), 'utf8')).points;

function grid(name) {
  const g = Array.from({length:24}, () => new Array(24).fill(0));
  for (const p of dem) if (p.g === name) g[p.j][p.i] = p.z;
  return g;
}
const outer = grid('outer'), inner = grid('inner');
function sample(g, half, lat, lon) {
  const fx = Math.max(0, Math.min(22.999, (lon - (40.666 - half)) / (2 * half) * 23));
  const fy = Math.max(0, Math.min(22.999, (lat - (13.601 - half)) / (2 * half) * 23));
  const i = Math.floor(fx), j = Math.floor(fy), tx = fx - i, ty = fy - j;
  return (g[j][i]*(1-tx) + g[j][i+1]*tx)*(1-ty) + (g[j+1][i]*(1-tx) + g[j+1][i+1]*tx)*ty;
}
const S = 1024;
const h = new Float32Array(S*S);
for (let y=0;y<S;y++) for (let x=0;x<S;x++) {
  const nx = x/(S-1)*2-1, ny = 1-y/(S-1)*2;
  const lat = 13.601 + ny*0.225, lon = 40.666 + nx*0.225;
  h[y*S+x] = Math.abs(lat-13.601)<0.0249 && Math.abs(lon-40.666)<0.0249
    ? sample(inner, 0.025, lat, lon) : sample(outer, 0.225, lat, lon);
}
const shade = Buffer.alloc(S*S*3), data = Buffer.alloc(S*S*3);
const L = [-0.58, 0.52, 0.63], ll = Math.hypot(...L);
for (let y=0;y<S;y++) for (let x=0;x<S;x++) {
  const at=(X,Y)=>h[Math.max(0,Math.min(S-1,Y))*S+Math.max(0,Math.min(S-1,X))];
  const dx=(at(x+1,y)-at(x-1,y))/2, dy=(at(x,y+1)-at(x,y-1))/2;
  const slope=Math.hypot(dx,dy);
  const nx=-dx, ny=-dy, nz=3.2; const nl=Math.hypot(nx,ny,nz);
  const ndl=Math.max(0,(nx*L[0]+ny*L[1]+nz*L[2])/(nl*ll));
  const lum=0.42+0.58*ndl;
  const i=(y*S+x)*3;
  shade[i]=shade[i+1]=shade[i+2]=Math.round(Math.min(1,lum)*255);
  const lap=at(x+1,y)+at(x-1,y)+at(x,y+1)+at(x,y-1)-4*at(x,y);
  data[i]=Math.round(Math.min(1,slope/90)*255);
  data[i+1]=Math.round(Math.max(0,Math.min(1,0.5+lap/120))*255);
  data[i+2]=Math.round(Math.max(0,Math.min(1,(h[y*S+x]+107)/691))*255);
}
await Promise.all([
  sharp(shade,{raw:{width:S,height:S,channels:3}}).png().toFile(path.join(dir,'dem-hillshade.png')),
  sharp(data,{raw:{width:S,height:S,channels:3}}).png().toFile(path.join(dir,'dem-slope.png'))
]);
console.log('DEM textures ready');