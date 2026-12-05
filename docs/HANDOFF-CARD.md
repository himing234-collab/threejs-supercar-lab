# 交接卡 · F8 TRIBUTO 数字性能实验室

> 更新：2026-12-05 22:30 · 当前版本：**v16-running-horse** · 状态：源码与文档按素材审计发布，二进制素材未上传

## 1. 项目速览

- 根目录：仓库根目录（相对路径运行）
- 预览：dev `http://127.0.0.1:5173/` · prod `http://127.0.0.1:4173/`
- 当前归档：`versions/v16-running-horse/`（源码 + 工具 + README；二进制素材与抽帧按审计未发布）
- 上一版：`versions/v15-reel/`（13 镜 / 8 章 / 52.93s 自动演示）

## 2. 本轮完成

### v16-running-horse（当前）

- 跃马入场重写为**骨架形变场**：四腿摆动、小腿弯曲、鬃尾行波、由远及近缩放与跃起俯仰；随后化为光粒子并汇聚成车，不再是静态图叠化。
- 控制台新增「开场」重播按钮与「界面」收放按钮；`H` 键收起全部 HUD，右上角可恢复。
- 车门切割改为场函数 + 精确裁剪，消除固定边缘被门带走与后缘锯齿。
- 回归：`_qa-behavior` 8/8、`_qa-replay` 12/12、`_qa-hud` 10/10、`_qa-door` errors=none。

### v15-reel（上一版）

- 自动演示从旧 15 镜 / 62s 重做为 **13 镜 / 8 章 / 52.93s**。
- 章节：初光 → 点火 → 光·轮·门 → 座舱 → 心脏 → 解剖 → 风洞 → 归位。
- 交互：点击「自动演示」起播；`→`/`]` 跳章；`ESC` 结束；拖动画面平滑交还相机。
- 全片隐藏产品 UI，只留左下角章节字幕、顶部章节点/进度、片尾卡。
- 模式切换隐藏调试大字/数据流，只留扫描与色调；toast 不入镜。
- 结尾回展厅英雄位：熄火、关灯、关门、拆解归位、控制器交还。

## 3. 关键实现

- `src/director.js`：绝对时钟 + 8 章 + 26 条 cue；`fromCurrent:false` + `rig.snap()` 硬切。
- `src/cinema/rig.js`：新增 `snap(key)`、`settle(0.28)`。
- `src/main.js`：`playTourShot`（移动端后撤 1.40×/fov +20°）、`softTourReset`、
  `prepareTourChapter`、`enterSpace(...,fromTour)`、`runCue` 新增 `mode`、pointerdown handoff。
- `index.html` / `src/style.css`：章节点、跳过本章、片尾卡、黑场、左下字幕、隐藏 UI。
- 工具：`tools/reel.mjs`、`tools/reel-shots.mjs`。

## 4. 验收

- `reel.mjs`：起播 / 连续 skip 3 次 / 拖动 handoff / 自然收尾，零 console。
- `reel-shots.mjs`：11 个关键帧，零 console。
- `accept`：三端 ERRORS none；`focus-p0`：13 项全过。
- 移动端 430×860 无横向溢出；演示 41–60fps（采样）。
- 自然收尾状态：showroom / solid / engine off / doors closed / exploded false / controls enabled。

## 5. 未重跑 / 已知取舍

- 未重跑 `isolate.mjs`、`wheel-study.mjs`、`cine-audit`（本轮未改研究台与既有镜头库条目）。
- 研究台/轮毂台/聚焦 P0 不进片；影片只证明点火、入座、拆解、三态、风洞。
- 无配乐，只有 V8 声浪；工程/风洞段留白。
- 13 镜里 4 个单件特写（轮/门/盘/舱），若审片觉得碎，优先合并 `wheelFR` 与 `doorL`。
- 蓝图没有正俯，靠工程 3/4 高角 + 扫描；正俯需再加一条镜头。

## 6. 下次开工先做

1. 用户复核风挡右下角 / A 柱附近的红色“鳍”是否仍需处理。
2. 若要继续精修开场，只加强 `aTarget.x` 错峰与轮廓吸附，不回退到静态贴片方案。
3. 补跑 `isolate` / `wheel-study` / `cine-audit` 回归。
4. 若要更顶奢：配音、合并单件特写、补一版蓝图俯视。
