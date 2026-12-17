/**
 * 将本地 media/videos/*.webm 上传到腾讯云 COS 同桶的 media/videos/ 前缀。
 * 媒体与网页分离托管：大视频不进仓库、不进 dist/，由本脚本一次性上传。
 *
 * 环境变量：
 *   COS_SECRET_ID      必填，腾讯云密钥 ID
 *   COS_SECRET_KEY     必填，腾讯云密钥 Key
 *   COS_BUCKET         必填，存储桶名称（含 appid 后缀）
 *   COS_REGION         必填，地域（如 ap-nanjing）
 *   COS_MEDIA_PREFIX   可选，媒体前缀，默认 media/videos
 *   COS_FORCE_UPLOAD   可选，1/true/yes 时忽略比对，强制上传全部媒体
 *
 * 用法：npm run upload:media
 */
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import COS from 'cos-nodejs-sdk-v5';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const mediaDir = path.join(root, 'media/videos');
const REQUIRED = ['COS_SECRET_ID', 'COS_SECRET_KEY', 'COS_BUCKET', 'COS_REGION'];
const CONCURRENCY = 1;
const MAX_RETRIES = 8;
const CHUNK_SIZE = 512 * 1024;
const CACHE_CONTROL = 'public, max-age=31536000, immutable';

// 环境变量粘贴时可能带入换行或空格，统一去掉；密钥内容不会被打印
const env = (key) => (process.env[key] || '').trim();

const missing = REQUIRED.filter((key) => !env(key));
if (missing.length) {
  console.error(`缺少环境变量：${missing.join('、')}`);
  console.error('请在本地命令行临时设置：COS_SECRET_ID / COS_SECRET_KEY / COS_BUCKET / COS_REGION。');
  process.exit(1);
}

if (!fs.existsSync(mediaDir)) {
  console.error(`未找到媒体目录 ${path.relative(root, mediaDir)}，请先执行 npm run fetch:videos。`);
  process.exit(1);
}

const bucket = env('COS_BUCKET');
const region = env('COS_REGION');
const prefix = (env('COS_MEDIA_PREFIX') || 'media/videos').replace(/^\/+|\/+$/g, '');
const forceUpload = /^(1|true|yes)$/i.test(env('COS_FORCE_UPLOAD'));

const files = fs
  .readdirSync(mediaDir, { withFileTypes: true })
  .filter((entry) => entry.isFile() && entry.name.toLowerCase().endsWith('.webm'))
  .map((entry) => {
    const absolute = path.join(mediaDir, entry.name);
    return {
      name: entry.name,
      absolute,
      size: fs.statSync(absolute).size,
      key: prefix ? `${prefix}/${entry.name}` : entry.name
    };
  })
  .sort((a, b) => a.name.localeCompare(b.name));

if (!files.length) {
  console.warn(`未在 ${path.relative(root, mediaDir)} 找到 .webm 文件，请先执行 npm run fetch:videos。`);
}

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
    const data = await cos.headObject({ Bucket: bucket, Region: region, Key: file.key });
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
  if (forceUpload) return true;
  const remote = await remoteMeta(file);
  if (!remote.exists) return true;
  if (remote.sha) return remote.sha !== sha256(file.absolute);
  if (Number.isFinite(remote.sizeMeta)) return remote.sizeMeta !== file.size;
  return Number.isFinite(remote.contentLength) && remote.contentLength !== file.size;
}

function uploadOne(file) {
  return cos.uploadFile({
    Bucket: bucket,
    Region: region,
    Key: file.key,
    FilePath: file.absolute,
    SliceSize: CHUNK_SIZE,
    ContentType: 'video/webm',
    ContentDisposition: 'inline',
    CacheControl: CACHE_CONTROL,
    'x-cos-meta-sha256': sha256(file.absolute),
    'x-cos-meta-size': String(file.size)
  });
}

async function upload(file) {
  for (let attempt = 1; attempt <= MAX_RETRIES; attempt += 1) {
    try {
      await uploadOne(file);
      return;
    } catch (err) {
      const detail = err?.message || String(err);
      if (attempt === MAX_RETRIES) throw new Error(`${file.name} 上传失败：${detail}`);
      console.warn(`重试 ${file.name}（${attempt}/${MAX_RETRIES - 1}）：${detail}`);
      await new Promise((r) => setTimeout(r, 1000 * attempt));
    }
  }
}

console.log(`检查 ${files.length} 个媒体文件，目标 cos://${bucket}/${prefix}（地域 ${region}）`);
console.log(`媒体公开地址形如：https://${bucket}.cos-website.${region}.myqcloud.com/${prefix}/<文件名>`);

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
      throw new Error(`${file.name} 远端状态检查失败：${err?.message || String(err)}`);
    }
    if (!changed) {
      skipped += 1;
      console.log(`跳过 ${file.name}（远端未变化）`);
      continue;
    }
    await upload(file);
    uploaded += 1;
    console.log(`[上传 ${uploaded}] ${file.key}（${(file.size / 1024 / 1024).toFixed(2)} MB）`);
  }
}

try {
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, files.length) }, worker));
  console.log(`完成：上传 ${uploaded} 个，跳过 ${skipped} 个未变化文件。`);
  if (!uploaded) console.log('如需强制重传全部媒体，可设置 COS_FORCE_UPLOAD=1。');
} catch (err) {
  console.error(err?.message || String(err));
  process.exitCode = 1;
}
