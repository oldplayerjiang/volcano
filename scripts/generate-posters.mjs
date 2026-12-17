/**
 * 用 ffmpeg 为 media/videos 中的视频生成 WebP 封面（仅本地运行，不进入 CI）。
 * 视频源在 media/videos/（不进仓库与 dist），封面输出到 public/videos/posters/。
 * 依赖 Python 包 imageio-ffmpeg 提供 ffmpeg 可执行文件。
 *
 * 用法：npm run posters
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const videosDir = path.join(root, 'media/videos');
const posterDir = path.join(root, 'public/videos/posters');
const manifestPath = path.join(root, 'public/videos/manifest.json');
const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));

const localVideoName = (src) => {
  const value = String(src || '');
  if (/^https?:\/\//i.test(value)) {
    try {
      return decodeURIComponent(new URL(value).pathname.split('/').pop() || '');
    } catch {
      return value.split('/').pop() || '';
    }
  }
  return path.basename(value);
};

let ffmpeg;
try {
  ffmpeg = execFileSync(
    'python',
    ['-c', 'import imageio_ffmpeg; print(imageio_ffmpeg.get_ffmpeg_exe())'],
    { encoding: 'utf8' }
  ).trim();
} catch {
  console.error('缺少 imageio-ffmpeg，请先执行：python -m pip install imageio-ffmpeg');
  process.exit(1);
}

fs.mkdirSync(posterDir, { recursive: true });
const times = [1, 3, 5, 10, 20, 40];

for (const clip of manifest.clips) {
  const file = path.join(videosDir, localVideoName(clip.src));
  if (!fs.existsSync(file)) {
    console.warn(`跳过 ${clip.id}：视频文件不存在（media/videos/${localVideoName(clip.src)}）`);
    continue;
  }
  const out = path.join(posterDir, `${clip.id}.webp`);
  let bestTime = 0;
  let bestSize = 0;
  for (const seconds of times) {
    const candidate = path.join(posterDir, `.${clip.id}-${seconds}.webp`);
    try {
      execFileSync(
        ffmpeg,
        [
          '-y', '-loglevel', 'error', '-ss', String(seconds), '-i', file,
          '-frames:v', '1', '-vf', 'scale=480:-2', '-c:v', 'libwebp', '-quality', '82', candidate
        ],
        { stdio: 'ignore' }
      );
    } catch {
      continue;
    }
    if (!fs.existsSync(candidate)) continue;
    const size = fs.statSync(candidate).size;
    if (size > bestSize) {
      bestSize = size;
      bestTime = seconds;
      fs.copyFileSync(candidate, out);
    }
    fs.rmSync(candidate, { force: true });
  }
  if (bestSize) console.log(`${clip.id}: ${(bestSize / 1024).toFixed(0)} KB（取 ${bestTime}s）`);
  else console.warn(`${clip.id}: 未能生成封面`);
}
