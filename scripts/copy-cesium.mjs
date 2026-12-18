import { cpSync, existsSync, mkdirSync, rmSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const src = join(root, 'node_modules', 'cesium', 'Build', 'Cesium');
const dest = join(root, 'public', 'cesium');

if (!existsSync(src)) {
  console.error('未找到 Cesium 构建资源，请先执行 npm install');
  process.exit(1);
}

// 先尝试清空目标，避免旧版本残留文件被一并部署；
// 某些受限文件系统禁止删除目录，此时退化为覆盖拷贝，不阻断构建。
try {
  if (existsSync(dest)) rmSync(dest, { recursive: true, force: true });
} catch {
  console.warn('无法清空 public/cesium/，将直接覆盖拷贝。');
}
mkdirSync(dest, { recursive: true });

for (const sub of ['Assets', 'ThirdParty', 'Widgets', 'Workers']) {
  cpSync(join(src, sub), join(dest, sub), { recursive: true, force: true });
}

console.log('Cesium 静态资源已复制到 public/cesium/');
