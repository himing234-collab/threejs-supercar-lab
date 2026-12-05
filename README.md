# F8 数字性能实验室

一个基于 Three.js 的单页 3D 汽车展厅，围绕一台 Ferrari 458 Italia 数字模型构建。界面称谓为 **F8 TRIBUTO**，命名仍可调整。项目包含四态材质切换、屏幕空间扫描揭示、BVH 精确剖切、合成 V8 声浪、灯光与车门控制、零件聚焦、引擎 / 轮毂研究台、电影相机与自动演示，以及实验性的跃马入场动画（v16 开发中）。

## 对外展示版本：v15-reel

**正式展示以 [v15-reel](versions/v15-reel/) 为准**：13 镜 / 8 章 / 52.93 秒电影级自动演示。

**v16-running-horse 仍在修正中，暂不作为正式展示版本。** 它包含 11.25 秒跃马入场动画等后续实验功能，仅供开发、测试与内部对比。仓库根目录目前保留的是 v16 开发代码，**不代表 v16 已通过正式发布验收**；观看或评审请以 `versions/v15-reel/` 为基准。

## 功能概览

- **四态切换**：实体、工程蓝图、工程透视、全息扫描，带屏幕空间 stencil 揭示特效。
- **车身交互**：车门开合、引擎盖拆解、车身部件抽取、大灯三档、尾翼与内饰细节。
- **BVH 剖切**：基于 `three-mesh-bvh` 的精确求交与切线显示。
- **零件聚焦**：点击车身零件进入专属机位、参数面板与动作演示。
- **单件研究台**：程序化 F154 双涡轮 V8 与锻造轮毂，各五层拆解。
- **电影相机**：CameraRig + 镜头库 + 随镜头布光 + HUD 安全区构图。
- **四体验空间**：展厅 / 工程 / 座舱 / 风洞，含各自环境与默认机位。
- **四档氛围**：画廊 / 夜战 / 影棚 / 熔炉，统一由 `applyCinemaLight()` 管理。
- **自动演示**：13 镜 / 8 章 / 52.93s，支持章节跳转与拖动交还。
- **跃马入场（v16 开发中，非正式展示）**：`?intro=horse` 专用入口，烈马奔袭、跃起化光、粒子汇聚成车；也可从控制台「开场」按钮重播。
- **沉浸模式**：`H` 键或控制台「界面」按钮收起全部 HUD，右上角可恢复。

## 技术栈

**Vite 7 + three.js r180 + three-mesh-bvh + lil-gui**。无框架、无 TypeScript，源码为手写 ES Modules。

## 快速开始

```bash
npm install
npm run dev       # http://127.0.0.1:5173
npm run build     # 产出 dist/
npm run preview   # http://127.0.0.1:4173
```

本仓库按第三方素材审计只发布源码与文档，**不包含 GLB / HDR / PNG / WASM 等运行时二进制素材**。要在本地运行，请将已确认授权的素材放回 `public/models/`、`public/env/`、`public/intro/`、`public/draco/`，再执行上述命令。`npm run model:opt` 仅在持有源模型并需要重建时使用。

建议使用支持 WebGL2 的桌面版 Chrome / Edge。移动端可做视觉预览，但复杂交互仍以桌面端为主。

## 页面入口

| 地址 | 说明 |
| --- | --- |
| `/` | 默认展厅，直接进入电影开场镜头 |
| `/?nointro` | 跳过电影开场镜头，常用于验收脚本 |
| `/?intro=horse` | v16 开发预览：11.25s 跃马入场，非正式展示 |
| `/?trace` | 打开导演相关 trace 输出 |

## 操作

| 操作 | 说明 |
| --- | --- |
| 拖动 / 滚轮 | 环绕 / 缩放 |
| 点击车身零件 | 进入该零件聚焦特写 |
| `ESC` | 退出聚焦 / 研究台 / 导演 / 入场动画 |
| `1`–`4` 或点击转盘 | 实体 / 蓝图 / 透视 / 全息 |
| `G` / `X` | 实体↔蓝图 / 实体↔透视 |
| `L` | 车灯：关 → 近光 → 远光 |
| `START` / 按住 `空格` / `E` | 点火 / 轰油门 / 熄火 |
| `Shift` 或 `B` | Boost |
| `O` | 零件聚焦 |
| `I` | 聚焦构件后进入单件研究台 |
| `1`–`5`（研究台内） | 抽出第 N 层总成 |
| `M` | 切换四档光照氛围 |
| `D` | 开关调参台 |
| `H` | 收起 / 展开全部界面 |
| `R` / `F` | 全局复位 / 全屏 |

## 目录结构

```text
index.html            单页骨架与 HUD / 控制台 / 面板结构
src/                  核心源码：场景、车辆、UI、粒子开场、BVH、音频、导演等
src/cinema/           电影相机系统：轨迹、镜头库、构图求解、导演工作台
src/intro/            跃马入场骨架形变场
public/models/        运行时模型目录（素材未随仓库发布，需自行补齐）
public/intro/         开场粒子素材目录（素材未随仓库发布）
public/env/           HDR 环境目录（素材未随仓库发布）
public/draco/         Draco 解码器目录（素材未随仓库发布）
assets-src/           源模型目录（素材未随仓库发布）
tools/                Playwright 验收 / 抽帧 / 调试脚本
docs/                 交接卡、策划稿与远端审计文档
versions/             版本快照，仓库内仅保留 v15-reel 与 v16-running-horse
AGENTS.md             给 AI 协作者的项目地图与雷区清单
```

## 验收脚本

`tools/` 内含 80 余个 Playwright 脚本。常用脚本示例：

```bash
node tools/accept.mjs
node tools/_qa-behavior.mjs
node tools/_qa-replay.mjs
node tools/_qa-hud.mjs
node tools/_qa-door.mjs
```

这些脚本使用 `playwright-core`，运行前需要本地具备可用的 Chromium。

## 上传前注意

- 本项目未附带 `LICENSE`。公开仓库前请自行选择并添加许可证。
- 按远端 `docs/THIRD_PARTY_ASSET_AUDIT.md` 的结论，GLB / HDR / PNG / WASM 等二进制素材**不随本仓库发布**；请自行确认授权后再放到本地运行时目录。
- `.gitignore` 已排除依赖、构建产物、临时截图、WorkBuddy 数据，以及上述二进制素材；仓库只保留源码、文档与 v15/v16 版本快照。
- 远端既有审计文档 `PUBLISHING.md`、`docs/THIRD_PARTY_ASSET_AUDIT.md`、`docs/SOURCE_UPLOAD_STATUS.md`、`docs/BUILD_TEST_2026-12-05.md`、`docs/VERSION_INDEX.md` 均予保留。
- 更细的实现决策与历史踩坑见 `AGENTS.md`、`docs/HANDOFF-CARD.md` 与 `versions/README.md`。
