/**
 * 将 dist/ 上传到腾讯云 COS（用于静态网站托管），只上传变化的文件。
 *
 * 环境变量：
 *   COS_SECRET_ID      必填，腾讯云密钥 ID
 *   COS_SECRET_KEY     必填，腾讯云密钥 Key
 *   COS_BUCKET         必填，存储桶名称（含 appid 后缀）
 *   COS_REGION         必填，地域（如 ap-nanjing）
 *   COS_UPLOAD_PREFIX  可选，上传前缀，为空时上传到存储桶根目录
 *   COS_UPLOAD_ONLY    可选，逗号分隔的相对路径，只补传这些文件（强制上传）
 *   COS_FORCE_UPLOAD   可选，1/true/yes 时忽略比对，上传全部文件
 *
 * 用法：npm run build && npm run deploy:cos
 */
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { createHash } from 'node:crypto';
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
const forceUpload = /^(1|true|yes)$/i.test(env('COS_FORCE_UPLOAD'));
const onlySet = new Set(
  env('COS_UPLOAD_ONLY')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
);

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.jpg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.webm': 'video/webm',
  '.svg': 'image/svg+xml'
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

const allFiles = collect(distDir).sort((a, b) => a.relative.localeCompare(b.relative));
if (onlySet.size) {
  const unknown = [...onlySet].filter((key) => !allFiles.some((f) => f.relative === key));
  if (unknown.length) console.warn(`警告：COS_UPLOAD_ONLY 中不存在于 dist 的文件：${unknown.join(', ')}`);
}
const files = onlySet.size ? allFiles.filter((f) => onlySet.has(f.relative)) : allFiles;

const cos = new COS({
  SecretId: env('COS_SECRET_ID'),
  SecretKey: env('COS_SECRET_KEY'),
  ChunkSize: CHUNK_SIZE,
  ChunkParallelLimit: 1,
  ChunkRetryTimes: 10,
  FileParallelLimit: 1
});

function sha256(absolute) {
  return createHash('sha256').update(fs.readFileSync(absolute)).digest('hex');
}

async function remoteMeta(file) {
  try {
    const data = await cos.headObject({ Bucket: bucket, Region: region, Key: keyFor(file.relative) });
    const headers = data.headers || {};
    return {
      exists: true,
      sha: headers['x-cos-meta-sha256'] || null,
      sizeMeta: Number(headers['x-cos-meta-size'] || NaN),
      contentLength: Number(headers['content-length'] || NaN)
    };
  } catch (err) {
    if (err?.statusCode === 404 || /NotFound|NoSuchKey/i.test(err?.message || '')) {
      return { exists: false, sha: null, sizeMeta: NaN, contentLength: NaN };
    }
    throw err;
  }
}

async function needsUpload(file) {
  if (forceUpload || onlySet.has(file.relative)) return true;
  const remote = await remoteMeta(file);
  if (!remote.exists) return true;
  if (remote.sha) return remote.sha !== sha256(file.absolute);
  if (Number.isFinite(remote.sizeMeta)) return remote.sizeMeta !== file.size;
  // 兼容旧对象（无 sha/size 元数据）：JSON 以 gzip 上传，需对比压缩后大小；
  // 其他文件对比源文件大小。无法判断时保守上传，避免内容变化被误跳过。
  if (file.relative.endsWith('.json')) {
    const gzSize = zlib.gzipSync(fs.readFileSync(file.absolute)).length;
    return !Number.isFinite(remote.contentLength) || remote.contentLength !== gzSize;
  }
  return !Number.isFinite(remote.contentLength) || remote.contentLength !== file.size;
}

function uploadOne(file) {
  const params = {
    Bucket: bucket,
    Region: region,
    Key: keyFor(file.relative),
    ContentType: MIME[path.extname(file.relative).toLowerCase()] || 'application/octet-stream',
    ContentDisposition: 'inline',
    CacheControl: cacheControl(file.relative),
    'x-cos-meta-sha256': sha256(file.absolute),
    'x-cos-meta-size': String(file.size)
  };
  if (file.relative.endsWith('.json')) {
    return cos.putObject({ ...params, Body: zlib.gzipSync(fs.readFileSync(file.absolute)), ContentEncoding: 'gzip' });
  }
  return cos.uploadFile({ ...params, FilePath: file.absolute, SliceSize: CHUNK_SIZE });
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
let uploaded = 0;
let skipped = 0;
async function worker() {
  while (cursor < files.length) {
    const file = files[cursor++];
    let changed;
    try {
      changed = await needsUpload(file);
    } catch (err) {
      throw new Error(`${file.relative} 远端状态检查失败：${err?.message || String(err)}`);
    }
    if (!changed) {
      skipped += 1;
      continue;
    }
    await upload(file);
    uploaded += 1;
    console.log(`[上传 ${uploaded}] ${keyFor(file.relative)}（${(file.size / 1024 / 1024).toFixed(2)} MB）`);
  }
}

console.log(`检查 ${files.length} 个文件，目标 cos://${bucket}/${prefix || '(根目录)'}（地域 ${region}）`);
try {
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, files.length) }, worker));
  console.log(`完成：上传 ${uploaded} 个，跳过 ${skipped} 个未变化文件。`);
  if (!uploaded) console.log('如需强制重传全部文件，可设置 COS_FORCE_UPLOAD=1。');
} catch (err) {
  console.error(err?.message || String(err));
  process.exitCode = 1;
}
