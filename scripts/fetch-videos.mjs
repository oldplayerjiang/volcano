/**
 * 下载维基共享资源（Wikimedia Commons）上的火山喷发影像转码文件到 public/videos/。
 * 逐个下载并限速，遇到 429 时按 Retry-After 退避。
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outDir = path.join(root, 'public/videos');
fs.mkdirSync(outDir, { recursive: true });

const base = 'https://upload.wikimedia.org/wikipedia/commons/transcoded';
const jobs = [
  ['kilauea.webm', `${base}/6/62/April_22%2C_2025_%E2%80%94_K%C4%ABlauea_Episode_18_Lava_Fountaining_Video.webm/April_22%2C_2025_%E2%80%94_K%C4%ABlauea_Episode_18_Lava_Fountaining_Video.webm.480p.vp9.webm`],
  ['kanlaon.webm', `${base}/b/be/An_explosive_eruption_occurred_at_Kanlaon_Volcano_on_April_8%2C_2025_%28full_view%29.webm/An_explosive_eruption_occurred_at_Kanlaon_Volcano_on_April_8%2C_2025_%28full_view%29.webm.480p.vp9.webm`],
  ['taal.webm', `${base}/7/7a/Taal_volcano_2021_eruption_captured_using_IP_camera.webm/Taal_volcano_2021_eruption_captured_using_IP_camera.webm.480p.vp9.webm`],
  ['erta-ale.webm', `${base}/c/cd/Erta_Ale_Volcano%2C_Ethiopia.webm/Erta_Ale_Volcano%2C_Ethiopia.webm.480p.vp9.webm`],
  ['yasur.webm', `${base}/8/82/Morgengrauen_am_Yasur_Vulkan.webm/Morgengrauen_am_Yasur_Vulkan.webm.480p.vp9.webm`],
  ['tonga.webm', `${base}/1/17/January_15%2C_2022_Tonga_volcano-generated_tsunami_propagation.webm/January_15%2C_2022_Tonga_volcano-generated_tsunami_propagation.webm.480p.vp9.webm`]
];

const UA = 'VolcanoGlobeDemo/1.0 (local educational project; one-off media fetch)';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function download(name, url) {
  const file = path.join(outDir, name);
  if (fs.existsSync(file) && fs.statSync(file).size > 100000) {
    console.log(`跳过 ${name}（已存在）`);
    return;
  }
  for (let attempt = 1; attempt <= 5; attempt++) {
    const res = await fetch(url, { headers: { 'User-Agent': UA } });
    if (res.ok) {
      const buf = Buffer.from(await res.arrayBuffer());
      fs.writeFileSync(file, buf);
      console.log(`完成 ${name} ${(buf.length / 1048576).toFixed(1)}MB`);
      return;
    }
    const retryAfter = Number(res.headers.get('retry-after') || 0);
    const wait = Math.max(retryAfter * 1000, attempt * 15000);
    console.log(`${name} HTTP ${res.status}，${wait / 1000}s 后重试（第 ${attempt} 次）`);
    await sleep(wait);
  }
  console.log(`失败 ${name}`);
}

await sleep(20000);
for (const [name, url] of jobs) {
  try {
    await download(name, url);
  } catch (e) {
    console.log(`失败 ${name}：${e.message}`);
  }
  await sleep(8000);
}
