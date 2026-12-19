import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const dir = resolve(root, 'public', 'textures');
const jobs = [
  ['earth_4k.jpg', 'earth_2k.jpg', (img) => img.resize(2048, 1024).jpeg({ quality: 80, mozjpeg: true })],
  ['earth_clouds_4k.webp', 'earth_clouds_2k.webp', (img) => img.resize(2048, 1024).webp({ quality: 76, effort: 6 })]
];

for (const [source, target, transform] of jobs) {
  await transform(sharp(resolve(dir, source))).toFile(resolve(dir, target));
  console.log(`${source} -> ${target}`);
}
