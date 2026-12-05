# 交接卡 · F8 TRIBUTO 数字性能实验室

> 生成时间：2026-12-02 17:57 · 交接状态：**策划完成，终审未过，未动工**

## 1. 项目速览

- 根目录：仓库根目录（相对路径运行）
- 预览：dev `http://127.0.0.1:5173/` · prod `http://127.0.0.1:4173/`（当前为 v14-moods，未含新演示）
- 当前归档：`versions/v14-moods/`（完整源码 + 工具 + 截图 + AGENTS.md）
- 任务：**重做「自动演示」**（旧 15 镜 / 62s 功能罗列，用户要求达到顶奢跑车宣发片水准）
- 硬约束：先策划、反复审计，≥85/100 才动工；不提前改产品代码

## 2. 已存档内容

- `versions/v14-moods/`：引擎轮 + 四档光照氛围 + 镜面倒影的完整快照
- `versions/v14-moods/docs/TOUR-TREATMENT-v1.md`：初版策划（审计 60/100）
- `versions/v14-moods/docs/TOUR-TREATMENT-v2.md`：修订版策划（审计 78/100 → 已修 6 条 fatal）
- `versions/v14-moods/TOUR-PLAN-STATUS.md`：暂停点与下一步
- `versions/README.md`、`.workbuddy/memory/2026-12-02.md` 已更新

## 3. 专家团与审计

| 角色 | 产出 |
| --- | --- |
| 设计工程师 | 模块接口、fromTour 安全路径、TourDirector 架构、4 处代码改动、验收断言 |
| 顶奢跑车宣发 | 克制暴力基调、7 章情绪弧、8 条 rubric、顶奢克制红线 |
| 赛车摄影运镜 | 13 镜/52.93s 锁定表、逐镜 keys、26 条 cue、3 个关键转场、穿模/漂移 gate |
| 独立审计委员会 | v1.2 **60/100 不能动工**；v2.0 **78/100 不能动工**；v2.0 修订后待复评 |

## 4. 当前推荐方案（v2.0，待终审）

- **7 章 / 9 个相机镜头 + 2s 片尾卡 / 52.0s / 单一绝对时钟 / 全硬切**
- 章节：初光 0–6 · 点火 6–11.5 · 光与门 11.5–23 · 心脏 23–35.5 · 解剖 35.5–41.5 · 风洞 41.5–45.5 · 归位 45.5–52
- 镜头：`reelOpen` → `reelTail` → `reelBeam` → `reelEntry`（7s 合并门/座舱/方向盘）→ `reelEngine`（7s 合并出舱/引擎/涡轮）→ `reelExplode` → `reelXray`（xray→blueprint）→ `aero` → `reelHero`
- 覆盖：四空间、画廊/影棚两档氛围、点火/声浪、大灯/体积光、门/座舱/换挡灯、Lexan/双涡轮、整车拆解、透视/蓝图/全息、风洞流线、英雄收尾
- 不进片：研究台、轮毂台、聚焦 P0、夜战/熔炉氛围（后者与电影预设 redRim 4 倍过曝）、车漆/标注/调参
- 备选：摄影侧 **13 镜 / 52.93s / 26 cue** 锁定表（keys/gates 齐全，更细更碎），在 `docs/TOUR-TREATMENT-v1.md` 与专家交付记录中

## 5. 审计 fatal 与修复状态

| v1.2 fatal | v2.0 修法 |
| --- | --- |
| 双时钟、实测 60–62s | 单一绝对时钟 + 9 镜全硬切，52.0s |
| 拆解无回装 | 39.80 `explode false`，41.5 断言 `explodeAmount < 0.01` |
| 工程默认 xray | 拆解放展厅 solid；工程只做 xray→blueprint |
| 出舱 out-in-out | 首帧门外；引擎镜硬切车外 |
| 蓝图俯视亏损 | 删除，工程高角 3/4 完成蓝图 |
| 影棚氛围被门禁禁用 | 影棚只在车外/展厅，19.45 进门后让位 |

| v2.0 fatal | 修法 |
| --- | --- |
| 18.60 空间切换在车外 | 挪到 **19.45**（机位已进门） |
| 夜战×排气 / 熔炉×引擎 redRim 4 倍 | 影片只用画廊/影棚，夜战/熔炉保留交互 |
| `exploded` 布尔断言空转 | 改断言 `explodeAmount < 0.01` |
| 非 fatal | `mode solid` 44.10→44.60；hero 左前文案；移动端 xray/blueprint 预热 |

## 6. 暂停点（精确）

- **停在 v2.0 修订后的终审复评前**：审计尚未给出 ≥85/100，未获“可以动工”结论。
- **产品代码未动**：`src/`、`index.html`、`style.css` 仍是 v14-moods 归档的那一份。

## 7. 恢复工作的顺序

1. 让 audit-panel 复评 `docs/TOUR-TREATMENT-v2.md` 修订版，目标 ≥85/100。
2. 若未过，按 fatal 再改一轮；过了先交用户确认。
3. 动工清单：
   - 重写 `src/director.js` 为 TourDirector（章节 7 / 镜头 9 / 绝对时钟 / 跳过 / handoff / ESC 复位）
   - `runCue` 加 `mode` 分支（1 行）
   - `cinema.playShot` 透传 `cut` / `panelsHidden` / `framing`（3 行）
   - `rig.snap()`（约 11 行，硬切用，`jump()` 会被 minDistance 夹半径）
   - `enterSpace(id,{silent:true,fromTour:true})` 跳过 `stopTour()`（1 行）
   - 新增/改写 5–6 条镜头数据（reelOpen/reelTail/reelBeam/reelEntry/reelEngine/reelExplode/reelXray）
   - `tools/reel.mjs`：52.0±1s、7 章、9 镜、8 硬切、峰值 ≤3.7m/s、`explodeAmount<0.01`、终点全复位、零 console
4. 验收：`accept` / `focus-p0` / `isolate` / `space-responsive` 不回归；`npm run build`。

## 8. 雷区（改之前先读）

- `shot.light` 字段是**死数据**，全仓无代码读取；布光只能靠 `cue`，否则 18.5s 挂着旧布光。
- `space` 不能进 `runCue`：`enterSpace()` 内部会 `stopTour()`，`silent` 不跳过；放章节层在 `playShot` 前执行。
- 换态镜必须 `framing:0` + 机位冻结 0.9s，否则屏幕空间扫描光带与车错位。
- 情绪/氛围是变量：`abort` 必须显式 `setLightMood('gallery')`，否则回展厅仍留夜战/熔炉灯比。
- `rig.dolly()` 在播放期返回 null；拆解幅度要烘焙进镜头关键帧。
- 座舱→方向盘两端都在车内，硬切；座舱→引擎首帧在车外，连续接，两种接法不要统一。
- 风洞回展厅时地面 9/s 淡入；前 0.45s 用 `silhouette` 压暗再 `stage`，否则地面“浮起来”。

## 9. 当前可交付状态

- 可用的最新构建：`dist/`（v14-moods，四氛围、点火、倒影等全部在线）
- 新演示：**仅有策划文档与归档，无代码交付**
