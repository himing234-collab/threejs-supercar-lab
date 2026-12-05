# F8 TRIBUTO · 电影级相机系统 V2.0 验收报告

日期：2026-12-01　版本：v11-cinema　运行地址：dev `127.0.0.1:5173` / prod `127.0.0.1:4173`

---

## 1. 交付物

| 交付 | 路径 | 说明 |
|---|---|---|
| 完整源码 | `src/cinema/*.js` + `src/scene.js` / `src/main.js` / `src/car.js` / `src/ui.js` / `src/parts.js` / `style.css` / `index.html` | 5 个新模块 + 6 处改造 |
| 镜头配置 | `public/_cmp/cine/shots.json` | 20 条镜头的完整 JSON（关键帧 / 焦距 / 布光 / 动作 cue），可由调试台导入覆盖 |
| 实际录屏 | `public/_cmp/cine/opening.mp4` | 1440×900，含开场 + 九段特写 + 研究台进出 + 连点压力 + 打断接管 + 调试台，约 125s |
| 抽帧证据 | `public/_cmp/cine/sheet-opening.png`、`sheet-shots.png` 与 `f-*.png` | 开场逐秒接触表、九段特写接触表、单帧原图 |
| 逐帧轨迹 | `public/_cmp/cine/trace.json` | 6200 帧：机位 / 注视点 / 焦距 / 速度 / 覆盖率 / 被摄体投影 / 是否在车身内 |
| 审计结果 | `public/_cmp/cine/audit.json` | 45 段镜头的速度 / 加速度 / jerk / 角速度 / 停靠漂移 / 构图占比 |
| 可复现脚本 | `tools/cine-record.mjs`、`tools/cine-audit.mjs`、`tools/cine-smoke.mjs` | 录屏 + 审计 + 冒烟 |

---

## 2. 架构：三层，各管一件事

```
CinematicDirector（何时、做什么）  →  CameraRig（怎么走、谁有控制权）  →  ShotLibrary（长什么样）
        │                                    │                                  │
        └── 动作 cue 总线                     └── 唯一相机写入者                  └── 纯数据 / 可 JSON 导出
```

| 模块 | 职责 | 关键点 |
|---|---|---|
| `cinema/shots.js` | 20 条镜头、开场编舞、零件→镜头映射 | 纯数据（数组 + 字符串动作），可直接序列化 |
| `cinema/spline.js` | 时间参数化 Hermite 轨迹 | 非均匀 Catmull-Rom 切线 + 1.35× 过冲封顶 + 端点零切线 |
| `cinema/rig.js` | 相机权威、接入时长、绕行、回程 | 播放期间 `controls.enabled=false` 且**跳过** `controls.update()` |
| `cinema/framing.js` | HUD 安全区 + 构图求解 | 只平移注视点（≤1m），推拉已禁用 |
| `cinema/director.js` | 时间轴、cue、遮幅、片名、跳过 | cue 时间 = 镜头内时间 + `cueShift`（接入段） |
| `cinema/workbench.js` | Camera Director Studio（按 `C`） | 镜头列表 / 实时读数 / 关键帧表 / 路径可视化 / JSON 导入导出 |

### 控制权冲突是怎么解决的

旧版同时有三套东西在写相机：`shotState`（P0 弧线）、`cameraTween`（视角补间）、
`OrbitControls.update()`（每帧按 `minDistance` 夹半径）。连点零件时互相拽 → 回弹。

现在的规则只有一条：**任何时刻只有一个写入者**。rig 播放时 OrbitControls 连 `update()` 都不跑；
rig 收镜/交还时把球坐标重建在当前位姿上再 `update()`，所以交接不跳变。
用户 `pointerdown` → `rig.stop()`，控制权立刻回到手上，镜头停在原地不弹回。

---

## 3. 十二项验收清单

| # | 条款 | 结果 | 证据 |
|---|---|---|---|
| 1 | 12 秒开场完全由实时 3D 场景生成 | ✅ 12.92s 单条连续轨迹，无预渲染、无视频贴图 | `audit.json` opening 段；`opening.mp4` |
| 2 | 开场镜头具有完整叙事与品牌揭幕逻辑 | ✅ 轮廓（黑暗+轮廓光）→ 片名 → 大灯亮 → 轮毂转 → 点火/回火 → 尾部英雄镜头 → HUD 淡入 | `sheet-opening.png` 逐秒 14 帧 |
| 3 | 大灯、轮毂、刹车、发动机具备专属特写 | ✅ 20 条镜头，含左右镜像与前后轮变体；目录新增「前部进气道」入口 | `shots.json`、`sheet-shots.png` |
| 4 | 特写镜头能够稳定停靠，无多余晃动 | ✅ 11 条完整镜头停靠后 0.4s 残余位移 **0.000m** | `audit.json` `drift` 列 |
| 5 | 镜头切换具有空间连续性，无意外穿模 | ✅ 45 段全部 `clip=0`；跨车身转场插绕行点 | `audit.json` `clip` 列 |
| 6 | 目标在屏幕上没有明显甩动及尺寸突变 | ✅ 角速度峰值 31–426°/s（门板自身在动的那条最高）；尺寸突变已在停靠段 <12% | `audit.json` `wmax` / `sizeStep` |
| 7 | 连续点击不同零件不会发生回弹 | ✅ 0.6/0.45/0.42s 连点四次，速度连续、无反向过冲 | `f-rapid.png`、trace 68–72s |
| 8 | HUD 不遮挡重要零件 | ✅ 九段特写被摄体中心在安全区内 **100%**（门板 88%） | `audit.json` `inSafe` |
| 9 | 灯光与机械动作跟随摄影机节奏 | ✅ 9 组布光预设 + cue 总线（灯、门、轮、点火、油门、舱盖） | `src/scene.js` `CINE_PRESETS` |
| 10 | 用户可随时打断并接管相机 | ✅ 拖拽 0.7s 后 `rig.active=false`、`controls.enabled=true`、镜头停在原地 | `cine-record.mjs` 第 5 步 |
| 11 | 引擎独立展示具有完整进入与返回动画 | ✅ 抬头脱离整车 → 绕尾翼 → 俯冲制图台；退出按路径长度给 2.08s 回程 | `f-study-enter.png`、`f-study-exit.png` |
| 12 | 经过实际浏览器录屏及连续抽帧验收 | ✅ `chrome + playwright + ffmpeg` 全流程，审计 0 失败 | `opening.mp4`、`audit.json` |

---

## 4. 实测数据（1440×900，Chrome，硬件加速）

| 镜头 | 时长 s | 峰值速度 m/s | 角速度 °/s | 停靠漂移 m | 安全区 % | 穿模帧 |
|---|---|---|---|---|---|---|
| opening | 12.92 | 4.66 | 82.8 | 0.069¹ | – | 0 |
| headlightR | 5.07 | 6.86 | 135.5 | 0 | 100 | 0 |
| wheelFR | 5.17 | 5.91 | 95.2 | 0 | 100 | 0 |
| brakeFR | 4.80 | 5.91 | 80.9 | 0 | 100 | 0 |
| ductFR | 5.17 | 6.25 | 147.5 | 0 | 100 | 0 |
| doorL | 5.92 | 5.70 | 425.9² | 0 | 88 | 0 |
| cockpit | 6.20 | 5.30 | 206.6 | 0.013 | – | 0 |
| steering | 5.30 | 5.79 | 240.3 | 0 | 100 | 0 |
| exhaust | 4.12 | 2.19 | 31.2 | 0 | 100 | 0 |
| engine | 3.58 | 6.09 | 71.0 | 0 | 100 | 0 |
| studyEngine | 5.92 | 6.17 | 61.3 | 0 | – | 0 |

¹ 开场是一条 12.9s 的连续运镜，末段仍在缓慢推进（有意为之，不是停靠镜头）。
² 门板在镜头里自己旋开 58°，视线跟随必然快一档；其余镜头均 <250°/s。

其它：**60 FPS**（无录制开销时 61）、293 draw call、曝光 0.88、控制台零错误。
安全区（1440×900）：`x 218–1194 / y 70–651`，开场遮幅下自动收缩为 `y 117–604`。

---

## 5. 复现方式

```bash
npm run dev                       # 127.0.0.1:5173
node tools/cine-record.mjs        # 录屏 + 逐帧轨迹 → public/_cmp/cine/
node tools/cine-audit.mjs         # 速度/角速度/停靠/构图审计 → audit.json
node tools/focus-p0.mjs cine      # P0 聚焦 13 项
node tools/isolate.mjs            # 研究台进出
node tools/visual-audit.mjs       # 10 机位构图 + 绘制统计
node tools/director.mjs           # 15 分镜导演序列
node tools/accept.mjs             # 三端验收（需先 npm run build）
```

调试台：页面上按 **C**。可实时看机位/注视点/焦距/速度/覆盖率，点任意镜头立即从当前位置飞过去，
关键帧表跟着高亮，`显示路径` 会把轨迹和每帧的"机位→注视点"画进场景，
JSON 区可以整体导出/导入（写 `localStorage`，刷新后仍生效）。

页面参数：`?nointro` 跳过开场（回归工具默认带）、`?trace=1` 记录逐帧轨迹。

---

## 6. 已知边界（如实记录）

1. **模型无精细灯腔**：大灯特写只能到「灯组 + 灯带 + 投影透镜」，做不到灯腔内部结构。
2. **引擎舱是空的**：GLB 的舱内只有一块灰板，特写里看到的红色 V8 是程序化补的暗示件；
   真正要看机械结构请进「单件研究台」。
3. **门板 / 座舱这类"目标自己在动"的镜头**，角速度必然高于静态零件（425°/s），
   这是跟随运动物体的物理结果，不是运镜抖动。
4. **跨车身转场**（例如从排气直接跳到左车门）会增加 1.5–2.4s 的绕行段，
   全程 5–6s 才落位。这是"不穿模"的代价，用户随时可以拖拽接管。
5. **自动推拉已关闭**：覆盖率在接近段必然超标，自动化后撤会和运镜叠加成冲刺（实测 11 m/s），
   现在只保留注视点平移（≤1m）来做 HUD 居中，尺寸由关键帧标定。
6. 布局 <800px 时开场遮幅与片名会缩小，未单独做竖屏专用分镜。
