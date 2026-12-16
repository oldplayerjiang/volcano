# 全球火山 · three.js 3D 地球

基于 three.js 的全球火山可视化：在 3D 地球上展示 1209 座全新世火山，点击任意火山即可飞向该地、查看详情，并在详情中播放火山喷发影像。

## 功能

- **3D 地球**：地球贴图、云层、大气辉光、星空，可拖拽旋转与缩放。
- **火山标记**：按最近一次喷发时间分为四级配色，悬停显示名称，点击选中。
- **定位**：选中后镜头沿大圆飞向该火山，地址栏写入 `#v=火山编号`，可直接分享深链。
- **详情面板**：实拍照片、中文简介、海拔、最近喷发、火山类型、经纬度、构造背景、岩石类型等信息，并提供高德地图、OpenStreetMap、Google 地图与 GVP 原始页面链接。
- **全中文**：1209 座火山全部有中文名称，火山区、火山亚区、国家/地区、火山类型、岩石类型等字段均为中文。
- **搜索与筛选**：按中英文名称或国家/地区搜索，提供“著名火山 / 近期喷发 / 全部”三个标签页。
- **影像**：详情面板只播放**该火山自己的实拍视频**；没有视频的火山只展示实拍照片，不会播放其他火山的视频。右上角“火山影像”可浏览全部片段。
- **其他**：板块边界开关、自动旋转开关、重置视角。

## 运行

需要 Node.js 18 及以上。

```bash
npm install
npm run dev      # 开发服务器，默认 http://localhost:5173
npm run build    # 构建到 dist/
npm run preview  # 预览构建结果
```

## 线上部署（腾讯云 COS 静态网站）

项目是纯静态站点，不需要服务器或后端。构建产物约 57 MB（含 8K/4K 贴图、6 段视频、JSON 数据），首次部署和后续更新按下面的步骤操作。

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

`node_modules/` 和 `dist/` 已加入 `.gitignore`，无需上传；CI 会重新安装依赖并构建。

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

推送到 `main` 分支会自动执行 `.github/workflows/deploy-cos.yml`；也可以在仓库 Actions 页面点击「Run workflow」手动触发。工作流会依次执行 `npm ci` → `npm run build` → `npm run deploy:cos`，把 `dist/` 全部文件上传到存储桶根目录。

也可以在本地手动上传（先构建）：

```powershell
$env:COS_SECRET_ID="..."
$env:COS_SECRET_KEY="..."
$env:COS_BUCKET="volcano-1234567890"
$env:COS_REGION="ap-guangzhou"
npm run build
npm run deploy:cos
```

上传脚本会为 `.webm` 设置 `video/webm`、为 `.json` 设置 `application/json`，所有对象设置 `Content-Disposition: inline`（避免浏览器把 HTML 当成附件下载），并按文件类型设置缓存时间（HTML 不缓存、JSON 5 分钟、带 hash 的构建资源长期缓存）。超过 512 KB 的文件会按 512 KB 分片串行上传，分片失败重试 10 次、单文件最多重试 8 次，适合 GitHub Actions 到 COS 网络较慢的环境；失败时返回非零退出码，且不会删除存储桶中的旧文件。环境变量值会自动去掉首尾空白。

### 6. 验证线上站点

打开第 1 步记录的静态网站域名，确认：

- 地球与火山标记正常显示，无浏览器控制台报错；
- Network 中 `assets/*.js`、`assets/*.css`、`data/volcanoes.json`、`data/details.json`、`data/plates.json`、`videos/manifest.json`、贴图和 `.webm` 均返回 200；
- 点击火山后详情面板和视频可正常加载；
- 访问 `https://<静态网站域名>/#v=332010` 会自动定位到基拉韦厄火山。

### 7. 费用与后续

COS 按存储容量、请求次数和公网流量计费；本项目单个访客可能下载约 57 MB 资源，访问量增大后建议接入 CDN 并为图片/视频设置更长缓存。若以后要绑定自有域名，国内节点还需要完成 ICP 域名备案。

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
  data/            前端使用的数据（由脚本生成）
  textures/        地球贴图
  videos/          视频文件与 manifest.json
scripts/
  build-data.mjs   由原始数据生成 public/data/*.json（npm run data）
  fetch-videos.mjs 重新下载视频文件
  deploy-cos.mjs   将 dist/ 上传到腾讯云 COS（npm run deploy:cos）
.github/workflows/
  deploy-cos.yml   推送 main 或手动触发时自动构建并部署
```

## 数据来源

- **火山数据**：史密森尼全球火山计划（GVP）全新世火山数据库，通过其 WFS 服务导出：
  `https://webservices.volcano.si.edu/geoserver/GVP-VOTW/ows?service=WFS&version=1.0.0&request=GetFeature&typeName=GVP-VOTW:Smithsonian_VOTW_Holocene_Volcanoes&outputFormat=json`
  详情中的照片与地质摘要同样来自该数据集，照片版权归各自署名者所有。
- **地球贴图**：NASA GIBS 的 Blue Marble 地形与海底地形影像（`BlueMarble_ShadedRelief_Bathymetry`，公有领域），经 WMS 导出为 8192×4096 与 4096×2048 两种分辨率，显卡不支持 8K 贴图时自动使用 4K。云层与水体掩膜来自 `turban/webgl-earth` 仓库的 4K 贴图，法线贴图来自 three.js 示例仓库。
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

1. 把视频文件放入 `public/videos/`。
2. 在 `public/videos/manifest.json` 的 `clips` 中登记：
   - `src`：文件名；
   - `title`、`desc`：标题与说明；
   - `volcanoIds`：该影像对应的火山编号（可多座），只有登记了编号的火山才会在详情面板中播放这段视频；
   - `credit`、`license`、`licenseUrl`、`source`：作者、许可与来源页面。
3. 重新执行 `npm run build`。

火山编号即 GVP 的 `Volcano_Number`，可在 `public/data/volcanoes.json` 中按名称查找。
