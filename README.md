# TERRA IGNEA · 地球火脉 — 全球火山空间观测站（three.js & Cesium）

基于 three.js 与 Cesium 构建的大师级空间仪器美学 3D 火山观测站：在深空三维环境中呈现史密森尼全球火山计划（GVP）1209 座全新世火山，融合 **三大星球视觉透镜（苍穹写实 / 黑曜地幔 X-Ray / 全域科考地形）**、**2K→4K→8K 首屏极速渐进渲染**、**一键奇观直达多图层镜头编排**、**3D 海拔岩浆光柱 / 火环热力场**、**俯冲带与洋脊双色流光板块**、**VEI 全球冲击波与行星风带扩散推演**、**行星火山 × 人类地标真实比例尺天际线**，以及 **火山护照、侦探挑战、12 篇深度档案与多维科学实验室**。

## 设计范式：影院 → 观测台

默认进入**影院模式**：全屏行星与极简顶栏、5 章节底部叙事轨，选中火山以克制的「肖像卡」呈现，地球始终是绝对主角；点右上角「观测台」或按 `V` 一键展开完整目录、时间轴、控制坞与档案面板。所有既有功能完整保留，只在需要时呈现。开场幕与行星推近镜头同步，移动端采用全屏地球 + 底部肖像抽屉。

## 功能

- **三维行星地核解剖与深部岩浆根系（`X` 键）**：实时在三维地球上切开 90° 八分楔体，直视 **5,400°C 固态铁镍内核**、**液态外核地磁发电机流场**、**古登堡核幔边界（2,891 km）D″ 热边界层**、**660 km 相变面与软流圈热对流**，以及全球 **8 大深部超级地幔柱**；点击任意火山可自动沿其经线对齐剖面，动态生成专属三维**俯冲大洋板片脱水熔融通道**、**裂谷减压上涌带**或**地幔热柱**，并投射三维空间圈层引线标注（`src/planetaryCutaway.js`）。
- **多火山连锁引爆与「无夏之年 / 火山严冬」气候沙盒**：支持最多 **5 座火山同时/序列连锁爆发**（多震中球面兰姆冲击波干涉与跨风带双向灰羽），内置 `1815 坦博拉·无夏之年`、`环太平洋火环三连爆`、`陶波 VEI 8·行星火山严冬`、`北半球高纬封锁` 四大情景；基于平流层 SO₂ 注入、布鲁尔—多布森南北半球环流分配与海洋混合层热惯性，推演 **0–60 个月全球地表均温距平曲线（ΔT）**，实时驱动三维地球**平流层硫酸盐气溶胶帷幕、火山紫霞晨昏线与大陆冰雪反照率推进着色器**（`src/climateSandbox.js`）。
- **实时火脉地震声纳台（60fps 波形示波鼓 + WebAudio 声化）**：详情页「深部构造与推演」内置 60fps 实时地震记录鼓与 16 频段能量谱，依据每座火山岩石 SiO₂ 黏度与构造体制自动推演**连续谐波岩浆颤动（Harmonic Tremor）**、**斯特龙博利气泡脉冲（Gas-Slug Burst）**或**构造微破裂与长周期群震（VT/LP Swarm）**，支持开启**声纳监听**实时聆听地下脉搏或点击**激发深部脉动**（`src/seismic.js`、`src/audio.js`）。
- **极低轨火环地平线掠飞自动巡航（`C` 键）**：突破传统垂直俯视球心视角，以 ~1,500 km 极低轨道航天器前倾地平线视角与过弯微滚转姿态，沿**环太平洋俯冲火环**、**东非大裂谷熔岩走廊**、**地中海—特提斯火链**、**大洋地幔柱与美洲火脊**四大航线自动掠飞，弯曲发光大气边缘与 3D 火山海拔光柱迎面升起，配齐实时航向 `HDG`、高度与下一航点测距航电 HUD（`src/orbitalCruise.js`）。
- **三大星球视觉透镜与次世代深空光学**：支持一键切换 **苍穹写实**（2K→4K→8K 渐进贴图、海洋太阳金辉反射走廊 Sun-Glint、瑞利/米氏晨昏大气散射、双层流云与夜间城市灯火）、**黑曜地幔**（暗黑玄武岩地壳 + 实时 3D FBM 地幔热对流发光脉络 X-Ray 透视）与 **全域地形**（退去黑夜与厚云，清晰审视全球海沟洋脊与山脉）；辅以程序化银河星云穹顶、闪烁星群、太阳日冕星芒与深空流星（`effects.js`）。
- **空间仪器级交互架构与一键奇观直达**：彻底告别传统后台按钮堆砌，采用三区建筑感顶栏、可收起左侧目录抽屉（快捷键 `[`，含海拔比例微火花条）、底部双透镜控制台与「光学舱」参数浮层；内置 **5 大奇观直达胶囊**（环太平洋火环地幔透视、2022 汤加 VEI 5 海底巨爆、庞贝·维苏威、东非熔岩湖、长白山天池），单次点击同步编排飞行镜头、星球透镜、板块流光与物理推演；实时回传鼠标射线经纬度与轨道高度遥测。
- **三种 3D 火山图层形态**：支持一键切换 **星火标点**（`1`）、**3D 海拔岩浆光柱**（`2`，按真实海拔立体生长，海底火山以深渊青标识）与 **火环热力场**（`3`，球面地热密度叠加）。
- **流光板块构造与球面雷达**：区分俯冲消亡边界（橙红流光脉冲）与洋中脊/转换断层（深渊青脉冲）；自动计算火山距最近板块边界的大圆距离，扫描 650 km 邻近火山群并绘制三维大圆流光飞线。
- **地球物理剖面与 VEI 全球推演台**：根据每座火山真实的 GVP 构造背景、地壳厚度、海拔与主要岩石实时生成**地壳—岩浆通道动态 SVG 剖面图**；支持 VEI 4–8 级**兰姆大气冲击波球面传播**、三级测地线灾害圈与随纬度盛行风带扩散的平流层火山灰云模拟（教学推演）。
- **行星尺度科学实验室与跨洋飞线对比**：内置**行星火山 × 人类地标真实比例尺天际线**（同比例对比东太平洋海隆 `-2500m`、洪阿汤加水下基座、哈利法塔 `828m`、维苏威、长白山、富士山、冒纳罗亚海底起算 `~9170m` 巨型山体、萨拉多山 `6879m` 与珠峰基准线，动态高亮当前选中火山，点击山体剪影直接飞越）；配齐「纬度 × 高程」全息散点图、「构造背景 × 主要岩石」交叉热力矩阵与双火山跨洋大圆飞线对比。
- **全局 `Ctrl+K` 命令舱与知识词典**：按 `Ctrl+K` 打开观测站命令舱（速查 1209 座火山、切换星球透镜与快捷指令）；按 `?` 打开火山学术语知识词典与快捷键手册；按 `/` 聚焦搜索框。
- **随机奇遇、火山护照与侦探挑战**：「随机奇遇」（`R`）从可见特色火山池抽取目标、激发火花粒子爆发并自动记入本地**火山护照**（顶栏实时同步 `Lv.X` 等级与 7 枚成就徽章）；支持 **5 题火山侦探挑战** 与**星标收藏**标签页。
- **熔岩逃生街机小游戏**：顶栏「逃生」按钮或命令面板搜索「熔岩」进入，驾驶观测车躲避坠落的火山弹、接住蓝色科考样本累积连击（最高 8 倍）；含生命、威胁等级递增、粒子与声景反馈，最高分存于本地。支持 `← →` / `A D` 键盘、空格开始与触摸/鼠标拖动，移动端自适应；游戏核心逻辑为纯函数并有单元测试覆盖。
- **行星编年史 · 时间机器**：顶栏「编年史」按钮或命令面板开启。把时间变成一部可播放的地球纪录片：11 个标志性喷发节点（从公元 79 年庞贝到当代熔岩湖），播放时自动飞抵现场、切换星球透镜、触发喷发特效与声景、展开事件旁白，支持上/下一站、0.5×/1×/2× 速度与事件深链。编年史控制器为纯状态机并有单元测试覆盖。
- **昼夜巡航**：光学舱内「昼夜巡航」让晨昏线自动环绕地球，夜灯点亮、大气染色、海面金辉随之流动；双击太阳经度滑块恢复自动日照。
- **火脉观测报告**：护照页「生成报告」把探索足迹、徽章与统计绘制成 900×1200 海报并导出 PNG，可保存分享。
- **电影化视觉引擎**：四阶段喷发羽流（喷射柱→对流柱→平流层伞盖→灰烬沉降，按盛行风带弯曲、随 VEI 驱动）、夜侧高纬极光椭圆环（与昼夜巡航联动）、单 pass 电影级调色（冷暖分离、暗角、微色差与动态颗粒），随性能档位自动降级。
- **岩浆工厂 · 成因推理机**：详情面板新增「岩浆工厂」标签，把构造背景×地壳厚度×主要岩石串成因果链，生成岩浆指纹（SiO₂ 倾向、黏度、含气量、喷发风格与地貌），明确标注为教学推断；可一键在地球上高亮全球同成因组合。
- **主题星群 · 策展探索**：科学实验室按 GVP 主题标签聚合 6 组气质星群（熔岩湖、破火山口、冰与火之歌、历史大喷发、持续心跳、火山口湖），一键点亮同类火山并飞抵首站。
- **火脉观测站 · 双模式互动实验室**：「火脉急报」是基于等高线地形与熔岩流元胞扩散的应急指挥推演，包含平静→扰动→裂隙→主喷发→漫流→衰减六阶段、实时测震波形/SO₂/形变遥测、航空预警色码，以及疏散聚落、导流屏障、测震网点三类决策，不干预会伤亡、合理调度可达零伤亡 S 级；「熔岩逃生」升级为弹道落点预警、Shift 冲刺闪避、冲击波、样本/电池/热盾补给与分层视差夜景，两者均保留独立最高分与完整键盘/指针操作（`src/commandSim.js`、`src/commandGame.js`、`src/game.js`）。
- **3D 火山体标本**：77 座主要火山各有一份由本地 Blender 4.5 依据 GVP 参数生成的 GLB 地貌模型（批量占位级）。其中**尔塔阿雷火山（221080）**已升级为博物馆级精细标本：严格依据 GVP 描述重建 50 km 盾状山体、0.7×1.6 km 椭圆破火山口与坑中坑、东南 1.8×3.1 km 弧形断层凹陷、南缘熔岩流与北坡裂隙；熔岩湖、熔岩流与地表色调分别融合 GVP 实拍照片、照片提取发光裂纹与阿法尔真实卫星影像；剖切 70° 楔形展示 10 层地质剖面与岩浆房、主通道、岩脉、过渡型地壳（15–25 km）。查看器提供「完整外观 / 俯视火口 / 剖面」视角预设与 7 处 GVP 地质热点标注。按需加载，不影响首屏。

精细标本重建命令：`node scripts/prepare-specimen-textures.mjs && "/d/Blender/blender.exe" -b -P scripts/build-erta-ale-specimen.py`。

写实标本采用**单 WebGL 上下文 + 公共 PBR 贴图池 + DEM 贴图按标本缓存**；切换外观/剖面或关闭弹窗时显式释放旧场景的几何、材质、阴影与渲染目标，不会随标本数量累积显存。新增精细标本只需在 `src/specimenRenderer.js` 的 `SPECIMENS` 注册表登记 GVP ID、外观/剖面 GLB 路径与 DEM 贴图，并在 `src/volcanoModel.js` 的 `SPECIMEN_HOTSPOTS` 补充热点。
- **编辑级深度档案、每日发现与相似火山**：详情面板采用高对比衬线标题、0–100 圆形 SVG 探索价值仪表与全出血影像卡片；提供 12 座标志性火山的多章叙事长文档案（按需加载）、侧栏每日冷知识与每日一谜，以及 4 座相似火山推荐。
- **Cesium 3D 真实地形**：火山口喷发特效、**360° 自动环绕航拍**、**8 方位多向火口—山脚地形剖面**（含高差与平均坡度）、测距测面与截图保存。
- **沉浸声景与响应式无遮挡布局**：纯 Web Audio API 合成地幔低频轰鸣、风噪、微震颤与飞行/锁定/喷发声纳（`audio.js`，零外部音频体积）；统一 `.bottom-dock` 居中观测控制坞与窄屏双行横向滚动顶栏，任意分辨率下零遮挡。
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
  main.js          入口：加载数据、星球透镜与奇观编排、轨道遥测、命令舱与渲染循环
  globe.js         三大星球视觉透镜（写实/地幔透视/全域地形）、大气日冕、银河星云、流光板块与大圆飞线
  volcanoLayer.js  火山星火标点、3D 海拔岩浆光柱、火环热力场、VEI 全球冲击波与风带灰云
  geophysics.js    动态地壳—岩浆通道 SVG 剖面生成、球面距离与邻近火山雷达、VEI 物理参数模型
  skyline.js       行星火山 × 人类地标真实比例尺天际线 SVG（含深海火山基座与动态高亮）
  terrain.js       Cesium 3D 真实地形、火山口喷发粒子、360° 环绕航拍、8 方位火口剖面与测距测面
  ui.js            编辑级详情面板、目录高程微火花条、科学实验室、护照、侦探挑战、熔岩逃生小游戏与深度档案弹窗
  game.js          熔岩逃生街机小游戏：可测试的状态机核心 + canvas 渲染/输入/粒子控制器
  chronicle.js     行星编年史时间机器：事件年表 + 可测试的播放状态机（镜头/透镜/特效编排）
  report.js        火脉观测报告：canvas 海报生成与 PNG 导出
  petrology.js     岩浆工厂：构造×地壳×岩石成因推理（纯函数，可测试）
  themes.js        主题星群：按 GVP 主题标签策展火山集合
  audio.js         纯 Web Audio API 合成地幔低频轰鸣、风噪与交互声纳
  effects.js       深空流星、随机奇遇粒子火花与数字滚动动效（按需加载）
  storyScroll.js   火山与人类文明滚动叙事长卷
  tour.js          6 条地球科学主题故事导览路线
  narrative.js     12 座殿堂级火山多章深度档案（按需加载）
  trivia.js        每日火山冷知识与每日一谜题库（按需加载）
  passport.js      本地探索护照、等级与 7 枚成就徽章体系
  quiz.js          5 题火山侦探线索推理挑战生成器
  metrics.js       0–100 探索价值评分与多维相似火山匹配算法
  insights.js      数据统计口径说明与十年期分布计算
  glossary.js      火山学术语知识词典与全局快捷键定义
  links.js         Hash 深链解析与生成（#v= / #story= / #lens= / #mode=present）
  i18n.js          字段中英文对照与格式化
  coords.js        WGS-84 → GCJ-02 转换与高德地图链接
  style.css        TERRA IGNEA 黑曜熔金空间仪器视觉系统样式
data/
  raw/gvp.json     GVP 原始数据
  curated-zh.json  77 座著名火山的中文名称与简介
  names-zh/        其余火山的中文名称（按批次拆分的 JSON）
public/
  data/            前端使用的数据（由脚本生成，含拆分后的详情）
  textures/        地球贴图（含 WebP 云层与水体）
  videos/          仅封面与清单：manifest.json（src 为相对路径 media/videos/*.webm）、posters/*.webp
  models/volcanoes/  77 座主要火山的 GLB 标本模型与 manifest.json（Blender 生成，约 17 MB）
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
   - `src`：相对路径 `media/videos/<文件名>`（运行时按站点 BASE 拼接，换桶/换域名无需改清单）；若使用其它 CDN，也可填绝对 HTTPS URL；
   - `poster`：`posters/<id>.webp` 相对路径，可用 `npm run posters` 重新生成封面；
   - `title`、`desc`：标题与说明；
   - `volcanoIds`：该影像对应的火山编号（可多座），只有登记了编号的火山才会在详情面板中播放这段视频；
   - `credit`、`license`、`licenseUrl`、`source`：作者、许可与来源页面。
4. 重新执行 `npm run build` 部署网页；视频已上传则无需再传 `dist/`。

火山编号即 GVP 的 `Volcano_Number`，可在 `public/data/volcanoes.json` 中按名称查找。
