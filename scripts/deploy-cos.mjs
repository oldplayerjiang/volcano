/**
 * 将 dist/ 目录上传到腾讯云 COS（用于静态网站托管）。
 *
 * 环境变量：
 *   COS_SECRET_ID      必填，腾讯云密钥 ID
 *   COS_SECRET_KEY     必填，腾讯云密钥 Key
 *   COS_BUCKET         必填，存储桶名称（含 appid 后缀，如 volcano-1234567890）
 *   COS_REGION         必填，地域（如 ap-guangzhou）
 *   COS_UPLOAD_PREFIX  可选，上传前缀，为空时上传到存储桶根目录
 *
 * 用法：npm run build && npm run deploy:cos
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import COS from 'cos-nodejs-sdk-v5';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const distDir = path.join(root, 'dist');
const REQUIRED = ['COS_SECRET_ID', 'COS_SECRET_KEY', 'COS_BUCKET', 'COS_REGION'];
const CONCURRENCY = 1;
const MAX_RETRIES = 8;
const CHUNK_SIZE = 512 * 1024;

// GitHub Secrets 粘贴时可能带入换行或空格，统一去掉
const env = (key) => (process.env[key] || '').trim();

const missing = REQUIRED.filter((key) => !env(key));
if (missing.length) {
  console.error(`缺少环境变量：${missing.join('、')}`);
  console.error('请在 GitHub 仓库 Settings → Secrets and variables → Actions 中配置，或在本地命令行设置。');
  process.exit(1);
}
if (!fs.existsSync(path.join(distDir, 'index.html'))) {
  console.error('未找到 dist/index.html，请先执行 npm run build。');
  process.exit(1);
}

const bucket = env('COS_BUCKET');
const region = env('COS_REGION');
const prefix = env('COS_UPLOAD_PREFIX').replace(/^\/+|\/+$/g, '');
const keyFor = (relative) => (prefix ? `${prefix}/${relative}` : relative);

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.jpg': 'image/jpeg',
  '.png': 'image/png',
  '.webm': 'video/webm'
};

function cacheControl(relative) {
  if (relative === 'index.html') return 'no-cache';
  if (relative.endsWith('.json')) return 'public, max-age=300';
  if (relative.startsWith('assets/')) return 'public, max-age=31536000, immutable';
  return 'public, max-age=86400';
}

function collect(dir, base = '') {
  const files = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const relative = base ? `${base}/${entry.name}` : entry.name;
    const absolute = path.join(dir, entry.name);
    if (entry.isDirectory()) files.push(...collect(absolute, relative));
    else if (entry.isFile()) files.push({ relative, absolute, size: fs.statSync(absolute).size });
  }
  return files;
}

const files = collect(distDir).sort((a, b) => a.relative.localeCompare(b.relative));
const cos = new COS({
  SecretId: env('COS_SECRET_ID'),
  SecretKey: env('COS_SECRET_KEY'),
  ChunkSize: CHUNK_SIZE,
  ChunkParallelLimit: 1,
  ChunkRetryTimes: 10,
  FileParallelLimit: 1
});

function uploadOne(file) {
  return cos.uploadFile({
    Bucket: bucket,
    Region: region,
    Key: keyFor(file.relative),
    FilePath: file.absolute,
    SliceSize: CHUNK_SIZE,
    ContentType: MIME[path.extname(file.relative).toLowerCase()] || 'application/octet-stream',
    ContentDisposition: 'inline',
    CacheControl: cacheControl(file.relative)
  });
}

async function upload(file) {
  for (let attempt = 1; attempt <= MAX_RETRIES; attempt += 1) {
    try {
      await uploadOne(file);
      return;
    } catch (err) {
      const detail = err?.message || String(err);
      if (attempt === MAX_RETRIES) throw new Error(`${file.relative} 上传失败：${detail}`);
      console.warn(`重试 ${file.relative}（${attempt}/${MAX_RETRIES - 1}）：${detail}`);
      await new Promise((r) => setTimeout(r, 1000 * attempt));
    }
  }
}

let cursor = 0;
let done = 0;
async function worker() {
  while (cursor < files.length) {
    const file = files[cursor++];
    await upload(file);
    done += 1;
    console.log(`[${done}/${files.length}] ${keyFor(file.relative)}（${(file.size / 1024 / 1024).toFixed(2)} MB）`);
  }
}

console.log(`开始上传 ${files.length} 个文件到 cos://${bucket}/${prefix || '(根目录)'}（地域 ${region}）`);
try {
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, files.length) }, worker));
  console.log('上传完成。请通过 COS 静态网站域名访问，并确认资源加载正常。');
} catch (err) {
  console.error(err?.message || String(err));
  process.exitCode = 1;
}
