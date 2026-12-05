# 版本归档索引

**正式对外展示：`v15-reel/`。`v16-running-horse/` 尚在修正，仅用于开发测试，不对外作为正式作品展示。**

本仓库保留两个版本快照：

| 目录 | 状态 | 内容 |
| --- | --- | --- |
| `v15-reel/` | **正式展示版（推荐）** | 二十一轮全量：自动演示 13 镜 / 8 章 / 52.93s。新增绝对时钟 TourDirector、`rig.snap/settle`、`fromTour` 空间切换、章节跳转、拖动 handoff、片尾卡；全片隐藏产品 UI，模式切换只留扫描。`tools/reel|reel-shots.mjs`，README 含 10 条踩坑与验收。 |
| `v16-running-horse/` | **开发修正中（暂不展示）** | 二十二轮全量：在 v15 之上重做**连贯奔袭开场**——骨架形变场驱动四腿 / 头鬃尾连续运动，跃起后化为光粒子并汇聚成车；新增开场重播按钮、HUD 收放、车门精确裁剪修复。核心代码 `src/intro/horse-intro.js`；README 含验收与待复核项。 |

每个目录都包含源码与文档：`src/`、`tools/`、`docs/`、`index.html`、`package.json`、`README.md`。按仓库素材审计，**GLB / HDR / PNG / WASM 等二进制文件不随仓库发布**，因此本地快照需自行补齐授权素材后才能直接运行；`shots/` 中的联系表与 `public/intro/` 素材也未发布。

`v1`–`v14` 的早期快照仍保留在本地工作区，但按本次整理选择不上传到 GitHub。

## 读的顺序

1. 想看正式展示作品与电影自动演示 → `v15-reel/README.md`
2. 想了解仍在修正的烈马开场实验 → `v16-running-horse/README.md`
3. 想看整体实现决策与雷区 → 仓库根目录 `AGENTS.md`
4. 想看交接状态 → `docs/HANDOFF-CARD.md`

## 时间线（仓库内）

```text
12-03  自动演示重做：13 镜 / 8 章 / 52.93s，章节跳过 + 拖动交还      ← v15-reel/ 快照点
12-05  连贯奔袭开场：骨架形变场 + 跃起化光 + 粒子汇聚成车，开场按钮/HUD 收放/车门裁剪修复 ← v16-running-horse/ 快照点（开发修正中，暂不展示）
```
