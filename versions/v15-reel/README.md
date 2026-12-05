# v15-reel · 正式展示版（13 镜 / 8 章 / 52.93s）

> **展示状态：正式展示基准版本。** 目前对外展示和视觉评审均以本版本为准；v16 的烈马开场仍在修正中，暂不对外展示。

第二十一轮全量快照（2026-12-03）。在 `v14-moods/` 之上重写了「自动演示」：
从旧 15 个功能镜头 / 62s，改成 **13 个叙事镜头 / 8 章 / 52.93s**，章节可跳过、拖动可交还、
片尾有独立收束。产品 UI 全片隐藏，只留左下角章节字幕、顶部章节点、进度与片尾卡。

> 本仓库按第三方素材审计只发布源码与文档。模型、HDR、Draco 解码器与截图等二进制素材未随仓库发布；本地快照需补齐授权素材后运行。

## 本轮做了什么

- **重写 `src/director.js`**：绝对时钟 + 章节数据 + cue 调度；每个切点 `fromCurrent:false` +
  `rig.snap()` 硬切，不再依赖 rig 的 0.34–2.2s 接入段把 52s 撑成 60s+。
- **`src/cinema/rig.js`**：新增 `snap(key)`（硬切、不调 `controls.update()`，避免 minDistance 夹半径）
  与 `settle(0.28)`（拖动交还时沿当前切线指数减速）。
- **`src/main.js`**：
  - `playTourShot()`：相机只经 `rig.play` 写入；移动端同一机位自动后撤 1.40×、竖直视角 +20°。
  - `softTourReset()` / `prepareTourChapter()`：演示软复位与 8 章跳转状态重建；
    章节跳转不会调用 `stopTour()` 把自己停掉。
  - `enterSpace(id,{silent,fromTour})`：`fromTour` 跳过 `exitFocus/exitIsolate/stopTour`。
  - `runCue` 新增 `mode`；演示期间画布 pointerdown 先 `director.handoff()`，不再直接冻相机。
  - 收尾补 `stopEngine + 关门 + 关灯 + explode false + solid + showroom + gallery`。
- **`index.html` / `src/style.css`**：章节点、跳过本章、片尾卡、黑场；字幕移到左下角；
  隐藏产品 UI、toast、模式切换的调试大字/数据流（保留扫描与色调）。
- **`tools/reel.mjs` / `tools/reel-shots.mjs`**：起播 / 跳章 / 拖动交还 / 自然收尾 / 关键帧。

## 13 镜 / 8 章

| # | 章节 | 起点 | 镜头 |
| --- | --- | --- | --- |
| 01 | 初光 FIRST LIGHT | 0.00 | reelOpen |
| 02 | 点火 IGNITION | 5.20 | reelTail |
| 03 | 光·轮·门 LIGHT · WHEEL · DOOR | 10.80 | reelBeam → wheelFR → doorL |
| 04 | 座舱 COCKPIT | 21.94 | cockpit → steering |
| 05 | 心脏 HEART | 28.43 | reelExit → engine → reelExplode |
| 06 | 解剖 DISSECTION | 41.63 | xrayPush（xray→blueprint） |
| 07 | 风洞 AERO | 45.43 | aero（holo） |
| 08 | 归位 RETURN | 49.03 | reelHero + 片尾卡 |

## 关键踩坑（改之前先读）

1. **`shot.light` 是死数据**。全仓没有代码读它，布光只由 `cue` 驱动；不补 cue 会 18.5s 挂着
   上一镜的布光。13 镜的 26 条 cue 已全部显式写进 `CUES`。
2. **`space` 不能放进 `runCue`**。`enterSpace()` 内部会 `stopTour()`，`silent` 只跳过入场镜；
   换房间必须走章节/镜头槽位，`fromTour` 跳过停止。
3. **换态镜必须冻结机位**。蓝图扫描期间相机速度必须 <0.02；`setMode('blueprint')` 的 980ms
   揭示落在 `xrayPush` 的 42.6–44.2 冻结窗内。
4. **拆解不能在 reveal 中途移动**。`explode false` 放在 44.0，让蓝图扫完再收拢；`aero` 前
   残余约 1.4%，`getState().explodeAmount` 可测。
5. **自然收尾的 controls**。`playTourShot` 的 `onDone` 会在 rig 结束时关 controls；最后一镜
   必须在 `onEnd` 里显式交还，否则 52.93s 后拖不动。
6. **模式切换大字要藏**。`#mode-fx` 的 `.fx-stamp/.fx-stream/.fx-frame/.fx-grid` 是调试 HUD，
   演示里只留 `.fx-scan/.fx-tint`，否则蓝图章会像仪表盘。
7. **风洞回展厅地面淡入**。前 0.45s 用 `silhouette` 压暗，49.48 再 `stage`，否则地面会“浮起来”。
8. **移动端不能直接套机位**。竖屏水平视野只有一半：距离 >3.2m 的镜头后撤 1.40×，所有镜头
   竖直视角 +20°，否则开场/座舱会切成两半。
9. **章节跳转要重建状态**。`prepareTourChapter` 按 8 章分别补引擎、灯光、空间、拆解；
   直接改 time 会“跳过去但车还是上一章”。
10. **toast 会入镜**。演示期间 `#toast` 必须隐藏；点火/熄火的提示属于控制台，不属于影片。

## 验收（本轮实跑）

| 项目 | 结果 |
| --- | --- |
| `tools/reel.mjs` | 起播 / 连续 skip 3 次 / 拖动 handoff / 自然收尾全部通过，零 console |
| `tools/reel-shots.mjs` | 11 个关键帧（`shots/reel-*.jpg`），零 console |
| `tools/accept.mjs` | 三端 ERRORS: none；BVH 92 / 317,972 面 |
| `tools/focus-p0.mjs v15p0` | 点击聚焦 13 项全过 |
| 移动端 | 430×860 无横向溢出；演示 41–60fps（截图/收尾采样），零 console |
| 自然收尾状态 | showroom / solid / engine off / doors closed / exploded false / controls enabled |

**未重跑**：`isolate.mjs`、`wheel-study.mjs`、`cine-audit`（本轮没有改研究台与镜头库的既有条目，
只加了 director/rig 的新方法；下次开工先补这三项）。

## 怎么跑

```bash
npm install
npm run dev        # http://127.0.0.1:5173
npm run build
npm run preview    # http://127.0.0.1:4173
node tools/reel.mjs
node tools/reel-shots.mjs
```

模型不进归档：`npm run model:opt` 从 `assets-src/ferrari_458.src.glb` 重建
`public/models/ferrari_458.glb`。

## 已知取舍

- 研究台/轮毂台/聚焦 P0 不进片；影片只证明点火、入座、拆解、三态、风洞。
- 没有配乐，只有 V8 声浪；工程/风洞段是留白。
- 13 镜里有 4 个单件特写（轮/门/盘/座舱），如果审片觉得碎，优先合并 `wheelFR` 与 `doorL`。
- 蓝图段没有俯视，靠工程 3/4 高角 + 扫描线；正俯需要再加一条镜头，预算不允许。
