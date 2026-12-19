# 全球火山 · three.js 3D 地球

基于 three.js 的全球火山可视化：在 3D 地球上展示 1209 座全新世火山，点击任意火山即可飞向该地、查看详情，并在详情中播放火山喷发影像。

## 功能

- **3D 地球**：地球贴图、云层、大气辉光、星空，可拖拽旋转与缩放。
- **火山标记**：按最近一次喷发时间分为四级配色，悬停显示名称，点击选中。
- **定位**：选中后镜头沿大圆飞向该火山，地址栏写入 `#v=火山编号`，可直接分享深链。
- **详情面板**：实拍照片、中文简介、海拔、最近喷发、火山类型、经纬度、构造背景、岩石类型等信息，并提供高德地图、OpenStreetMap、Google 地图与 GVP 原始页面链接。
- **对比**：详情面板“对比”按钮直接进入数据洞察，自动把当前火山设为对比对象，并计算两座火山之间的球面大圆距离。
- **知识词典**：顶部“知识词典”或按 `?` 打开术语表与快捷键说明；按 `/` 聚焦搜索框。
- **随机发现**：顶部“随机发现”一键跳到一座精选火山，并弹出发现卡；每次探索都会记入护照。
- **火山护照**：本地保存探索足迹、国家/地区与海拔统计，7 枚成就徽章随探索逐步解锁，无需登录。
- **侦探挑战**：根据所在地区、火山类型、海拔、最近喷发等线索猜火山，5 题一轮，即时反馈并可跳转到地图查看；最佳成绩写入护照。
- **深度档案**：12 座火山的 cinematic 长文档案（多章叙事、第一人称独白、未解之谜），内容模块点击后才加载，不占首屏。
- **每日发现**：侧栏每日更新一条火山冷知识与一道未解之谜，点击谜题直接翻开对应档案。
- **相似火山与探索价值**：详情页给出 0–100 探索价值分和 4 座相似火山，可一键跳转。
- **沉浸氛围**：可开关的合成环境音（低频轰鸣与风噪）与视觉特效（流星、灰烬、发现爆发、飞行微震），均尊重 reduced-motion。
- **响应式**：桌面端控件与时间轴分区摆放；窄屏顶栏改为两行横向滚动，控件移到时间轴上方，不再互相遮挡。
- **全中文**：1209 座火山全部有中文名称，火山区、火山亚区、国家/地区、火山类型、岩石类型等字段均为中文。
- **搜索与筛选**：按中文名、拼音/首字母、英文名或国家/地区搜索，可按国家和活动时段筛选，提供“著名火山 / 近期喷发 / 全部”三个标签页。
- **影像**：详情面板只播放**该火山自己的实拍视频**（带封面海报）；没有视频的火山只展示实拍照片，不会播放其他火山的视频。右上角“火山影像”可浏览全部片段。视频文件不进入构建产物，统一托管在 COS 同桶的 `media/videos/` 前缀下；清单 `src` 使用绝对 URL，加载失败时会自动回退旧路径。
- **性能**：首屏只加载 2K 地表、基础数据与必要脚本（约 0.5 MB，gzip 口径）；4K 地表、法线、水体、2K 云层与夜间灯光在首帧后渐进补齐。详情数据、板块边界和 Cesium 样式表改为按需加载，8K 地表仅在用户开启“高清地表”后加载。渲染分辨率按实测帧耗时动态升降，持续过慢时自动关闭后处理。
- **其他**：板块边界开关、高清地表开关、自动旋转开关、重置视角、站点图标。

## 运行

需要 Node.js 18 及以上。

```bash
npm install
npm run dev      # 开发服务器，默认 http://localhost:5173
npm run build    # 构建到 dist/
npm run preview  # 预览构建结果
npm test         # 运行坐标、术语、护照、侦探题、叙事、冷知识、指标与数据完整性测试
npm run data         # 从 GVP 原始数据重新生成 public/data/*.json
npm run textures:lite # 由 4K 贴图生成 2K 首屏贴图
npm run posters      # 重新生成视频封面（需本地安装 Python 包 imageio-ffmpeg）
npm run fetch:videos # 从维基共享资源重新下载视频到 media/videos/（本地）
npm run upload:media # 把 media/videos/*.webm 上传到 COS 同桶 media/videos/（本地）
```

贴图 WebP 由 `python scripts/convert-textures.py` 生成，2K 首屏贴图由 `npm run textures:lite` 从现有 4K 贴图生成，视频封面由 `npm run posters` 生成；两者都只需在修改素材时本地执行，生成的产物随源码提交，CI 不依赖 Python。视频大文件放在被 Git 忽略的 `media/videos/`，不进入仓库和 `dist/`，需通过 `npm run upload:media` 单独上传。

## 线上部署（腾讯云 COS 静态网站）

项目是纯静态站点，不需要服务器或后端。视频大文件不进入构建产物，构建产物约 26 MB（含 Cesium 静态资源、8K/4K/2K 贴图、JSON 数据、封面与清单），首屏实际传输约 0.5 MB。首次部署和后续更新分两部分：网页产品用下面第 5 步部署，6 段视频用第 5.1 步在本地一次性上传。

### 1. 创建 COS 存储桶

1. 登录腾讯云控制台 → 对象存储 COS → 创建存储桶。
2. 地域选择离访客近的地域，例如 `ap-guangzhou`；权限选择「公有读私有写」。
3. 记下存储桶名称（带 appid 后缀，如 `volcano-1234567890`）和地域代码（如 `ap-guangzhou`）。
4. 进入存储桶 → 基础配置 → 静态网站，开启静态网站功能：
   - 索引文档：`index.html`
   - 错误文档：可填 `index.html`（本项目使用 hash 深链，不强依赖）
5. 复制「静态网站访问域名」（形如 `https://volcano-1234567890.cos-website.ap-guangzhou.myqcloud.com`）。**不要**使用默认下载域名（`cos.ap-guangzhou.myqcloud.com`），后者可能触发下载而不是渲染网页。

### 2. 创建仅用于部署的腾讯云密钥

1. 控制台 → 访问管理 CAM → 用户 → 新建子用户，勾选「编程访问」，不要开通控制台登录。
2. 只授予当前存储桶的上传/读取/列举权限，例如自定义策略：

```json
{
  "version": "2.0",
  "statement": [
    {
      "effect": "allow",
      "action": ["cos:PutObject", "cos:GetObject"],
      "resource": ["qcs::cos:ap-guangzhou:uid/<APPID>:<BucketName>/*"]
    },
    {
      "effect": "allow",
      "action": ["cos:ListBucket"],
      "resource": ["qcs::cos:ap-guangzhou:uid/<APPID>:<BucketName>"]
    }
  ]
}
```

将 `<APPID>`、`<BucketName>` 和地域替换为实际值。密钥只需保存在 GitHub Secrets 或本地环境变量中，不要提交到仓库或发给他人。

### 3. 推送代码到 GitHub

当前目录还不是 Git 仓库，先初始化并推送到自己的 GitHub 仓库：

```bash
git init
git remote add origin https://github.com/<你的用户名>/<仓库名>.git
git add .
git commit -m "Initial commit"
git branch -M main
git push -u origin main
```

`node_modules/`、`dist/` 和 `media/videos/*.webm` 已加入 `.gitignore`，无需上传；CI 会重新安装依赖并构建，也不会包含被忽略的大视频。

### 4. 配置 GitHub Secrets

进入 GitHub 仓库 → Settings → Secrets and variables → Actions → New repository secret，添加：

| Secret | 说明 | 示例 |
| --- | --- | --- |
| `COS_SECRET_ID` | 子用户密钥 ID | `AKID...` |
| `COS_SECRET_KEY` | 子用户密钥 Key | `...` |
| `COS_BUCKET` | 存储桶名称（含 appid） | `volcano-1234567890` |
| `COS_REGION` | 地域代码 | `ap-guangzhou` |
| `COS_UPLOAD_PREFIX` | 可选，子目录前缀 | 留空表示根目录 |

### 5. 触发部署

推送到 `main` 分支会自动执行 `.github/workflows/deploy-cos.yml`；也可以在仓库 Actions 页面点击「Run workflow」手动触发。工作流会依次执行 `npm ci` → `npm run build` → `npm run deploy:cos`。

上传脚本会先通过 `headObject` 比对远端对象的 SHA-256 元数据，只上传变化的文件；JSON 会以 gzip 预压缩上传，浏览器自动解压。历史对象没有 SHA-256 元数据时按大小判断，因此首次改造后的常规部署通常全部跳过。若只需要补传个别文件，在仓库 **Settings → Secrets and variables → Actions → Variables** 中新建：

| Variable | 示例 | 说明 |
| --- | --- | --- |
| `COS_UPLOAD_ONLY` | `data/volcanoes.json` | 只强制上传列出的文件（相对 `dist/` 路径），用完后清空；视频已不在 `dist/`，不能用它补传 |
| `COS_FORCE_UPLOAD` | `1` | 忽略比对，强制上传全部文件 |

也可以在本地设置同名环境变量后手动上传（先构建）：

```powershell
$env:COS_SECRET_ID="..."
$env:COS_SECRET_KEY="..."
$env:COS_BUCKET="volcano-1234567890"
$env:COS_REGION="ap-guangzhou"
npm run build
npm run deploy:cos
```

部署脚本会为 `.json` 设置 `application/json`，所有对象设置 `Content-Disposition: inline`（避免浏览器把 HTML 当成附件下载），并按文件类型设置缓存时间（HTML 不缓存、JSON 5 分钟、带 hash 的构建资源长期缓存）。超过 512 KB 的文件会按 512 KB 分片串行上传，分片失败重试 10 次、单文件最多重试 8 次，适合 GitHub Actions 到 COS 网络较慢的环境；失败时返回非零退出码，且不会删除存储桶中的旧文件。环境变量值会自动去掉首尾空白。由于视频已移出 `dist/`，网页部署不再传输这 6 段视频。

### 5.1 一次性上传媒体视频（本地手动执行）

6 段视频保存在本地 `media/videos/`（被 Git 忽略，不进仓库、不进 CI），需单独上传到同桶的 `media/videos/` 前缀。密钥只在本地命令行临时设置，不写入任何文件：

```powershell
$env:COS_SECRET_ID="..."
$env:COS_SECRET_KEY="..."
$env:COS_BUCKET="volcano-1257122540"
$env:COS_REGION="ap-nanjing"
npm run upload:media
```

上传脚本 `scripts/upload-media.mjs` 只遍历 `media/videos/*.webm`，通过 `headObject` 比对 SHA-256 做增量上传；设置 `ContentType: video/webm`、`ContentDisposition: inline`、`Cache-Control: public, max-age=31536000, immutable`，超过 512 KB 按 512 KB 分片串行上传并有限重试，全程不打印密钥、不做删除。可用 `COS_MEDIA_PREFIX` 覆盖默认前缀 `media/videos`，用 `COS_FORCE_UPLOAD=1` 强制重传。上传后用静态网站域名验证 `media/videos/kilauea.webm` 等 6 个地址返回 200 且响应头为 `video/webm`，再提交推送代码。旧的 `/videos/*.webm` 对象不自动删除，UI 已内置旧路径回退，确认迁移稳定后可手动清理。

### 6. 验证线上站点

打开第 1 步记录的静态网站域名，确认：

- 地球与火山标记正常显示，无浏览器控制台报错；
- Network 中首屏只请求 `assets/*.js`、`assets/*.css`、`data/volcanoes.json`、`data/meta.json`、`textures/earth_2k.jpg`；4K/2K 细节贴图、`data/details-core.json`、`videos/manifest.json` 在首帧后加载，`data/plates.json` 与 Cesium 样式表在首次打开对应功能时才加载；6 段视频请求指向静态网站域名下的 `media/videos/*.webm` 绝对地址并返回 200；
- 点击火山后详情面板和视频可正常加载；若绝对地址暂时不可用，会自动回退到旧的 `/videos/*.webm` 路径。
- 访问 `https://<静态网站域名>/#v=332010` 会自动定位到基拉韦厄火山。

### 7. 验证清单补充

- `data/details-core.json`、`data/details-summary.json` 返回 200，展开“地质摘要”时能加载英文原文；
- `textures/earth_clouds_4k.webp`、`textures/earth_water_4k.webp`、`videos/posters/*.webp`、`favicon.svg` 返回 200；
- 底部“高清地表”默认关闭；支持 8K 的设备开启后才会加载 8K，失败自动回退 4K，不支持的设备会自动禁用该开关；
- 拼音搜索（如输入 `lasikaer` 或 `lskehs`）和国家/活动筛选可用；
- 只播放本火山自有视频，没有视频的火山仍只展示实拍照片。

### 8. 费用、CDN 与运维安全

COS 按存储容量、请求次数和公网流量计费；当前首屏约 0.5 MB（JSON 已 gzip 预压缩，图片按实际体积计），6 段视频约 46 MB 存放在同桶 `media/videos/` 前缀并按需加载，不计入网页构建产物。访问量增大后建议：

1. 在腾讯云 CDN 控制台添加 COS 静态网站源站，启用 HTTPS 和 gzip/brotli 压缩；注意若 CDN 已压缩，不要再让源站重复压缩。
2. 缓存规则：HTML 不缓存，JSON 短缓存，图片/视频长缓存；与上传脚本设置的 `Cache-Control` 保持一致。`media/videos/` 的视频设置为长期不可变缓存（`max-age=31536000, immutable`），清单 `videos/manifest.json` 保持短缓存便于替换地址。
3. 若绑定自有域名并使用国内节点，需要完成 ICP 域名备案。

安全清单：

- 在 CAM 中复核子用户权限，只保留目标桶的上传、读取、列举权限，资源范围限定为 `volcano-1257122540` 及其对象；
- 此前在对话中泄露过的旧密钥必须确认已吊销，如未吊销请立即在 CAM 中禁用并更新 GitHub Secrets；
- 不要把任何 SecretId/SecretKey 写进代码、日志或提交记录。

## 目录结构

```
index.html
src/
  main.js          入口：加载数据、指针交互、渲染循环
  globe.js         地球、云层、大气、星空、板块边界、飞行定位
  volcanoLayer.js  火山标记、拾取、选中高亮、喷发羽流
  ui.js            列表、搜索、详情面板、视频弹窗
  i18n.js          字段中英文对照与格式化
  coords.js        WGS-84 → GCJ-02 转换与高德地图链接
  style.css
data/
  raw/gvp.json     GVP 原始数据
  curated-zh.json  77 座著名火山的中文名称与简介
  names-zh/        其余火山的中文名称（按批次拆分的 JSON）
public/
  data/            前端使用的数据（由脚本生成，含拆分后的详情）
  textures/        地球贴图（含 WebP 云层与水体）
  videos/          仅封面与清单：manifest.json（src 为绝对 URL）、posters/*.webp
  favicon.svg      站点图标
media/
  videos/          本地大视频源文件 *.webm（Git 忽略，不进 dist；保留 .gitkeep）
scripts/
  build-data.mjs   由原始数据生成 public/data/*.json（npm run data）
  fetch-videos.mjs 重新下载视频到 media/videos/（npm run fetch:videos）
  convert-textures.py 将云层/水体贴图转换为 WebP
  generate-lite-textures.mjs 由 4K 贴图生成 2K 首屏贴图
  generate-posters.mjs 从 media/videos/ 读取视频生成封面（npm run posters）
  upload-media.mjs 增量上传 media/videos/*.webm 到 COS media/videos/（npm run upload:media）
  deploy-cos.mjs   增量上传 dist/ 到腾讯云 COS（npm run deploy:cos）
.github/workflows/
  deploy-cos.yml   推送 main 或手动触发时自动构建并部署
```

## 数据来源

- **火山数据**：史密森尼全球火山计划（GVP）全新世火山数据库，通过其 WFS 服务导出：
  `https://webservices.volcano.si.edu/geoserver/GVP-VOTW/ows?service=WFS&version=1.0.0&request=GetFeature&typeName=GVP-VOTW:Smithsonian_VOTW_Holocene_Volcanoes&outputFormat=json`
  详情中的照片与地质摘要同样来自该数据集，照片版权归各自署名者所有。
- **地球贴图**：NASA GIBS 的 Blue Marble 地形与海底地形影像（`BlueMarble_ShadedRelief_Bathymetry`，公有领域），经 WMS 导出为 8192×4096、4096×2048 与 2048×1024 三种分辨率；首屏先加载 2K，首帧后异步升级到 4K，支持 8K 的设备可通过“高清地表”开关再加载 8K，加载失败自动回退。云层与水体掩膜来自 `turban/webgl-earth` 仓库的 4K 贴图并转换为 WebP，首屏云层由 4K 云图降采样为 2K，两层云共用同一张贴图；法线贴图来自 three.js 示例仓库。
- **板块边界**：PB2002 板块边界数据（`fraxen/tectonicplates` 仓库，许可信息见该仓库）。
- **中文名称**：`data/curated-zh.json` 为人工整理的 77 座著名火山；`data/names-zh/*.json` 覆盖其余全部火山，`scripts/build-data.mjs` 会校验是否 1209 座全部覆盖。
- **中文简介**：著名火山使用人工撰写的简介；其余火山由 `scripts/build-data.mjs` 依据 GVP 字段（位置、类型、海拔、最近喷发、构造背景）拼装一句中文概述。GVP 的地质摘要为英文原文，界面中默认折叠，可展开查看。
- **地图跳转**：高德地图使用 GCJ-02 坐标系，`src/coords.js` 会把 GVP 的 WGS-84 坐标转换为 GCJ-02（仅中国大陆范围内转换，境外坐标保持不变）。

说明：国家/地区字段沿用 GVP 原始标注。存在争议或标注特殊的条目（如 `Japan - administered by Russia`、`France - claimed by Vanuatu`、`Taiwan`）保留英文原文，未做翻译。

## 视频来源与许可

视频均来自维基共享资源（Wikimedia Commons），为 480p VP9 WebM 文件。作者、许可与原始页面信息同时记录在 `public/videos/manifest.json` 中，并在界面里展示。

| 文件 | 内容 | 作者 | 许可 |
| --- | --- | --- | --- |
| `kilauea.webm` | 基拉韦厄火山熔岩喷泉（2025） | USGS，H. Winslow、M. Patrick | 公有领域 |
| `kanlaon.webm` | 坎拉翁火山爆炸式喷发（2025） | PHIVOLCS | 公有领域 |
| `taal.webm` | 塔尔火山喷发（2021） | PHIVOLCS | 公有领域 |
| `erta-ale.webm` | 尔塔阿雷火山熔岩湖 | Alton Chang | CC BY 3.0 |
| `yasur.webm` | 亚苏尔火山喷发 | roland lubiger | CC BY 3.0 |
| `tonga.webm` | 汤加火山海啸传播动画（2022） | NOAA PMEL | 公有领域 |

## 添加或替换视频

1. 把视频文件放入本地 `media/videos/`（可用 `npm run fetch:videos` 重新下载）。
2. 本地设置 COS 环境变量后执行 `npm run upload:media`，把视频上传到同桶 `media/videos/` 前缀。
3. 在 `public/videos/manifest.json` 的 `clips` 中登记：
   - `src`：静态网站域名下的绝对 HTTPS URL，即 `https://volcano-1257122540.cos-website.ap-nanjing.myqcloud.com/media/videos/<文件名>`；相对文件名仍可兼容，但新视频一律用绝对地址；
   - `poster`：`posters/<id>.webp` 相对路径，可用 `npm run posters` 重新生成封面；
   - `title`、`desc`：标题与说明；
   - `volcanoIds`：该影像对应的火山编号（可多座），只有登记了编号的火山才会在详情面板中播放这段视频；
   - `credit`、`license`、`licenseUrl`、`source`：作者、许可与来源页面。
4. 重新执行 `npm run build` 部署网页；视频已上传则无需再传 `dist/`。

火山编号即 GVP 的 `Volcano_Number`，可在 `public/data/volcanoes.json` 中按名称查找。
