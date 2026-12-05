# F8 数字性能实验室 — 交接说明

> 给 Codex / 其他 AI 协作者的入场文档。读完这一份就能改代码，不必先通读 8800 行源码。
> 最后更新：2026-12-01，对应 v10（十五轮迭代，含电影级视觉重构）。

## 0. 这是什么

一个**单页 3D 汽车展厅**：Ferrari 458 Italia，四态切换（实体 / 工程蓝图 / 工程透视 / 全息扫描），
扫描揭示特效、BVH 加速剖切、实时合成 V8 声浪、大灯三档体积光、可拆解车身、两套「单件研究台」
（程序化 V8 / 程序化锻造轮毂）、15 镜自动导演。

技术栈刻意保持最小：**Vite 7 + three.js r180 + three-mesh-bvh + lil-gui**。
无 React / 无 TS / 无状态管理库 / 无 CSS 框架 / 无测试框架（验收靠 `tools/*.mjs` 里的 Playwright 脚本）。
全部代码手写，中文注释，注释里写了大量「为什么这样做」——**改之前先读相关注释，很多坑已经踩过**。

## 1. 跑起来

```bash
node -v            # 需要 20+（开发时用 v22.22.2）
npm install        # 首次约 136MB（three + draco + gltf-transform + playwright-core）
npm run dev        # http://127.0.0.1:5173
npm run build      # 输出 dist/，约 12s
npm run preview    # http://127.0.0.1:4173
```

⚠️ **不要跑 `npm run model:opt`**。它是构建期模型优化流水线，会重写
`public/models/ferrari_458.glb`（1.17MB）。当前包已是优化后的产物；要改模型只改
`assets-src/ferrari_458.src.glb` 再跑，且必须先读第 5 节「模型」的约束。

其他注意事项：
- 没有 git 仓库，也没有 CI。改完自己跑第 6 节的验收脚本。
- `dist/` 已构建过一次，但**每次改完 src 都要重新 `npm run build`**，否则预览看到的是旧包。
- Vite 没有 `vite.config.js`，全靠默认约定（`index.html` 在根、`public/` 直出）。

## 2. 目录地图

```
index.html          264 行   单页骨架：HUD、部件目录、V6 控制台 + 四空间 tab、研究台面板
src/
  main.js          1305     入口：boot、状态机（模式/聚焦/隔离/**空间**）、actions、键盘、调试口、动作 cue 总线
  scene.js         1249     舞台：renderer+composer+bloom、灯光（电影预设 + **空间环境状态机**）、地面反射、镜头、研究台环境
  car.js           2183     整车：GLB 装配、四态材质、剖切曲线、大灯/车门/拆解/换挡灯、拾取对象
  hall.js           240     ★展厅建筑层：转台 + 圆柱柱廊背景板 + 顶部光槽（1 draw call）
  aero.js           134     ★风洞流线（程序化曲线 + shader，1 draw call，只在 AERO LAB 开）
  spaces.js          76     ★四空间定义（环境覆盖 / 默认模式 / 入场镜头 / 编号，纯数据）
  cinema/                   ★电影相机 V2.0（见 §3.5）
    shots.js        460     23 条镜头（含 3 条空间入场）+ 开场编舞 + 零件→镜头映射（纯数据，可 JSON 导出）
    spline.js       174     时间参数化 Hermite 轨迹（非均匀 Catmull-Rom + 过冲封顶）
    rig.js          362     CameraRig：唯一相机权威、接入时长、绕行点、回程、构图钩子
    framing.js      179     HUD 安全区测量 + 构图求解（只平移注视点）
    director.js     229     时间轴 / cue / 遮幅 / 片名 / 跳过 / 交还
    workbench.js    270     Camera Director Studio（按 C）
  wheel.js          929     ★程序化锻造轮毂（替换原厂轮辋）+ 轮毂研究台构件
  engine.js         625     ★程序化 4.5L V8 五层总成 + 深蓝制图台 + 研究台面板数据
  study-kit.js      174     研究台共用 canvas 贴图：文字/盾徽/编号牌/胎侧环形字
  studio-env.js     112     ★程序化影棚环境反射（等距圆柱 canvas → PMREM），车漆高光的来源
  parts.js          145     实例级零件表：18 个 partId、13 个拾取代理规格、六类镜头预设
  ui.js             528     HUD 绑定：视角/模式/**空间**/零件读数/控制台读数/研究台面板渲染
  transition.js     291     屏幕空间 stencil 扫描揭示（四态切换特效）
  bvh.js             48     three-mesh-bvh 构建与剖切求交
  audio.js          618     WebAudio 实时合成 V8 声浪（无音频文件）
  director.js       300     15 镜导演序列（只通过注入 ctx 操作，不 import three）
  tuning.js          37     调参台默认值（唯一参数源）
  devtools.js       100     lil-gui 调参面板（按 D 开合）
  style.css         721     HUD / 控制台 / 空间 tab / 研究台 / 标注 / 电影遮幅 / 调试台样式（手写，无预处理器）
public/
  models/           车型 GLB 1.17MB + AO 贴图
  env/              演播室 HDR（反射用）
  draco/            Draco 解码器
  _cmp/             历史验收截图（开发用，可删）
assets-src/         未优化的源模型 1.7MB（model:opt 的输入，不参与运行时）
tools/              43 个 Playwright 验收/探测脚本（见第 6 节）
references/         aether-01 交互规格、轮毂参考图谱
docs/               技术备忘（压缩版项目记忆）+ 关键截图
versions/           历史版本索引与说明（不含源码快照，避免重复）
```

## 3. 运行时架构（改代码前必须理解）

**启动链**：`index.html` → `main.js` → `createStudio()`(scene.js) → `loadCar()`(car.js) →
预热着色器 → `ready = true` → 主循环。

**主循环**（`main.js` 末尾）：
```
studio.update(elapsed)   // 相机 tween、模式过渡、地面淡入、研究台 dolly
updateEngine(delta)      // 引擎状态机 → audio.update() → car.setEngine()
car.update(delta, camera)// 车门/轮毂旋转/拆解/尾焰/大灯跟随/换挡灯
composer.render()        // 后处理（含 stencil 揭示）
labelRenderer.render()   // CSS2D 空间标注
```

**三种"视图状态"必须分清**，都收敛在 `main.js`：
| 状态 | 变量 | 说明 |
|---|---|---|
| 显示模式 | `observeMode` / `appliedMode` | solid / blueprint / xray / holo，过渡期间两者不同 |
| 零件聚焦 | `focusedPart` | 实例 partId（`wheel.FL`、`headlight.left`…），配套 `focusSnapshot` 存相机 |
| 单件研究台 | `isolated` + `studySubject` | 'engine' / 'wheel'，进去后会隐藏整车 |

**四态切换**：`setMode(mode)` 是唯一入口 → `car.setMode()` 换材质 → `transition.js` 播屏幕空间
扫描 → 完成。四态材质按「类别」分组（`PARTS` 10 类），**与实例级 partId 是两套体系**：
partId 管"点哪一件"，类别管"这一件在四态下长什么样"。

**零件系统**（`parts.js` + `car.js`）：
- 16 个 `partId`：`headlight.left/right`、`wheel.FL/FR/RL/RR`、`door.left/right`、
  `engine.cover`、`engine.bay`、`steering.wheel`、`diffuser.rear` 等，每个带 `category / info / shot / action`
- 11 个**拾取代理**（`PROXY_SPECS`）：不可见低面数盒子，挂在 `group`（不是 `vehicle`，避开 1.0588 缩放），
  `material.visible=false` → 零 draw call 但 raycast 照常。**独立数组 `car.pickProxies`，绝不混入
  `selectable`**（否则四态/幽灵化/BVH 会接管它们）
- 命中解析：代理命中仅在 `proxy.distance <= mesh.distance + 0.12` 时优先；`lights` 是横跨左右的
  单网格，靠命中点 x 正负分左右

**镜头系统**（`cinema/*`）：见 §3.5。`scene.js` 里的 `focusShot / restoreShot / setView / dolly`
都只是 `rig` 的薄封装，保持旧调用点可用；**不要再往里加第二套补间**。

**研究台**：进入时 `car.group.visible=false` → 构件 `mount()` 到场景 → 弧线推进；
退出时先合拢 → `unmount()`（挂回原父级 + 写回进入前的局部矩阵）→ 环境还原 → `restoreShot(快照)`。
两套构件共用一套环境（深蓝底 + 制图台 + 三 RectAreaLight + 一 SpotLight），
差异只在 `STUDY_SETUP = { engine: {create, panel, mount}, wheel: {...} }`。

## 3.5 电影相机 V2.0（`src/cinema/`）

三层，各管一件事：`CinematicDirector`（何时放哪条 + 动作 cue）→ `CameraRig`（怎么走 + 谁有控制权）
→ `ShotLibrary`（机位长什么样）。镜头库是**纯数据**，所以能整份 JSON 导出、被调试台改写。

- **轨迹**：时间参数化的 Hermite（非均匀 Catmull-Rom 切线）。端点零切线 = 软起软停；
  中途被打断时把当前速度作为 enter 切线传进去 = 接得上不顿挫；内部切线按 1.35× 相邻段速度封顶
  = 消除过冲（画面上的"回弹"）。**不要改回 `lerp` 或均匀 CatmullRom**。
- **接入段**：新镜头从"当前位姿"出发，时长按 `距离 ÷ 3.7 m/s` 给（0.34–2.2s），不写死。
  起点在车身内（座舱镜头收在驾驶位）时，先插 0.3–2.4s 的退场帧；起终点跨车身时走 `shot.escape` 绕行点。
- **停靠**：每个镜头最后两帧重合 → 末速度恒为 0，停靠后不再有任何漂移。收镜时焦距保持
  （`rig.heldFov()`），不要回落 `baseFov`。
- **构图**：`framing.js` 每帧把被摄体的投影中心推到 HUD 安全区中心（`x 218–1194 / y 70–651`，
  开场遮幅下自动收缩），只平移注视点、上限 1m、按深度 smoothstep 淡出。**自动推拉已关闭**。
  局部推拉如果重新打开，必须按帧阻尼（`dollySmooth`），否则覆盖率在阈值附近抖动会让相机前后跳。
- **布光**：`scene.js` 的 `CINE_PRESETS`（9 组）是相对基准强度的乘算，`base` 由 `applyLighting()`
  写入 `userData.cineBase`。只改 `intensity`，**绝不切 `visible`**。座舱灯走 `CINE_ABS` 绝对值。
- **动作 cue**：字符串 + 参数（`{at, do, args}`），执行在 `main.js` 的 `runCue()`。
  cue 时间 = 镜头内时间 + `cueShift`（接入段长度），所以动作永远和画面同步。
- **HUD 安全区**：`.cine-hud` 用 **opacity** 而不是 `display` 淡出常驻面板——面板位置要照常量得到，
  否则开场时量出"整屏"并缓存下来，所有特写都会按整屏居中。缓存键带 `html.className`。
- **调试台**：按 `C`。`window.__F8_LAB__.cine` 暴露 play/opening/skip/state/rig/trace/config。

## 3.6 四体验空间 / 展厅环境（v12）

`src/spaces.js` 是**纯数据**：`showroom / engineering / cockpit / aero` 各自定义环境覆盖
（bg / fog / ground / hall）、默认显示模式、入场镜头与编号。切换入口在 `main.js` 的
`enterSpace(id)`：**先写环境、再套默认模式、最后走入场镜头**（顺序反了会先闪一帧工程底色）。
快捷键 **1–4**；控制台上沿 `.dock-spaces` 四个 tab；`reset()` 回展厅。

- `scene.js` 的 `applyEnv()` 是唯一环境写入口。`baseBg()/baseFog()` 管工程模式配色，
  `spaceEnv` 只做覆盖；**聚焦与制图台是优先级更低的子状态**，它们有自己的黑场，会盖掉空间覆盖。
  不要再往 `setHolo/setXray/setBlueprint/setStudy/setFocusLighting` 里直接写 `bgTarget`。
- 展厅建筑层（`hall.js`）：**柱廊是圆柱背景板，不是真几何体** —— 相机绕车 360° 会撞上真柱子，
  背景板永远在车后面且只有 1 个 draw call。画布 `y=H` 是墙脚，**墙脚必须沉进纯黑**：地面圆盘
  只有 7.5m 半径，墙脚一亮，整个下半屏就是一层蓝灰雾（本轮最难定位的 bug）。
  台沿亮带要收窄并挪到远侧，近侧亮边在低机位会读成一截「货架」。
- 多材质网格（转台侧壁/顶面）渐隐时必须**逐个 material 写 opacity**，否则另一层会赖在画面里。
- 镜面倒影的亮度由 `uReflect` 统一控制：`Reflector` 片元改成 `base.rgb * color * uReflect`，
  `color` 留白。旧版 `blendOverlay` + 深色 `color` 会把倒影压到 8% 以下，黑镜地面上什么都看不见。
  接触阴影（`contact`）压在镜面上方，opacity 不能超过 0.5，否则车底倒影会被一块黑斑吃掉。
- 风洞流线不是「模式」而是「房间里的东西」，由 `studio.setAeroFlow(id === 'aero')` 单独开关；
  它不进 `selectable`、不参与四态材质。
- **中性冷光原则**：环境只负责托出金属层次，颜色全部留给车。红只保留轮廓光（`redRim` 26→9）
  与尾灯；主光/补光改青灰白。把环境改回红会立刻把车漆和背景搅成一团。

## 3.7 光照氛围 / 镜面倒影（第十五轮）

`src/lighting-moods.js` 是**纯数据**：`gallery / night / studio / furnace` 四档，各自定义
12 盏棚灯的乘算权重、灯色、雾/背景、曝光、辉光增益、倒影增益、体积光束增益与背景板明度。
入口是 `scene.setLightMood(id)`；控制台头部 `.light-bank` 四个按钮，快捷键 **M** 循环。

- **只做乘算，不新增灯、不切 visible**。M 切换时每帧按 `1 - exp(-dt*5.2)` 插值权重，
  灯数恒定，不会触发全场景 shader 重编译。
- 唯一写灯口是 `applyCinemaLight()`：`强度 = 实体态基准 × 电影预设 × 氛围权重`。
  `markCineBase()` 只能写「真实基准」（存在 `userData.studioBase`），**绝不能读回当前 intensity**，
  否则连切两次会指数级变亮。
- 氛围只在**实体模式 + 展厅空间**生效（`moodActive()`）；工程/座舱/风洞、研究台、零件聚焦都会
  自动让位。进入这些状态时辉光也必须跟着回落到该空间的一档。
- 倒影：`mirror.material.uniforms.uReflect` 按氛围 0.32–1.05 平滑；夜色/熔炉更亮，影棚更收敛。
- 背景板：`hall.setBackdropLevel()` 只改 `material.color` 标量（夜战 0.3 / 影棚 2.8）——
  不换材质、不重编译，这是"黑场"和"高调影棚"两种气质的关键。
- 辉光保底：`fx-toggle` 关闭后仍保留 35% 基础光晕（`bloomFloor()`），不再归零；
  体积光束由 `car.setBeamGain()` 单独增益（夜战 1.35 / 影棚 0.75），聚光灯本身不变。
- 地面光池与 `groundGlow` 用 `mood.floor` 染色（熔炉琥珀、夜战红、影棚冷白）。

## 3.8 自动演示 v3（v15）

`src/director.js` 是 13 镜 / 8 章 / 52.93s 的绝对时钟导演：每镜 `at` 是硬边界，镜头内部关键帧也按绝对时间；
`fromCurrent:false` + `rig.snap()` 硬切，**不靠 rig 的 0.34–2.2s 接入段**（否则 52s 会被撑到 60s+）。
入口是控制台「自动演示」；→/] 跳章、ESC 结束、拖动画面 handoff。

- **`shot.light` 是死数据**：全仓没有代码读它，布光只认 `cues`。13 镜的 26 条 cue 必须显式写。
- **`space` 不能进 `runCue`**：`enterSpace()` 内部会 `stopTour()`；走章节/槽位 + `fromTour` 跳过。
- 换态镜必须 `framing:0` + 机位冻结；蓝图扫描落在 `xrayPush` 的冻结窗内，`explode false` 在扫描后。
- 自然收尾：最后一镜的 `onDone` 会关 controls，`onEnd` 必须显式交还。
- 演示期隐藏 `#mode-fx` 的调试大字/数据流（只留扫描/色调）与 `#toast`。
- 移动端竖屏：距离 >3.2m 的镜头后撤 1.40×、fov +20°，否则车会被切成两半。
- 验收：`tools/reel.mjs`（起播/skip3/handoff/自然收尾）、`tools/reel-shots.mjs`（11 帧）。

## 4. 数据流 / 对外接口

`window.__F8_LAB__`（调试与验收脚本的唯一入口）：
```js
__F8_LAB__.focus('wheel.FR')      // 触发点击聚焦闭环
__F8_LAB__.exitFocus()
__F8_LAB__.switchMode('blueprint')
__F8_LAB__.isolate.enter('wheel') // 进研究台
__F8_LAB__.isolate.layer(3)       // 抽第 3 层
__F8_LAB__.isolate.all()          // 五层全展开
__F8_LAB__.isolate.state()        // { active, subject, mode, focus, progress, carVisible }
__F8_LAB__.setMood('night')       // 光照氛围：gallery / night / studio / furnace
__F8_LAB__.moods()                // 四档氛围的参数表
__F8_LAB__.getState()             // 全局状态快照（含 camera / fps / drawCalls）
```
另有 `window.__CAR__()`、`window.__STUDIO__()`、`window.__THREE__`（**是对象，不是函数**）。

## 5. 雷区（这些地方改动会炸，逐条都是踩过的坑）

### 视觉 / 材质
0. **车漆的高光只来自 `scene.environment`，不是 RectAreaLight**。RectAreaLight 不写进环境贴图，
   所以想让清漆上出现广告片那种长条高光，必须改 `studio-env.js` 里画的柔光带。
   等距圆柱的经度约定：u=0.5 → +X（车右），u=0.25 → −Z（车头），0 → −X，0.75 → +Z（车尾）。
0b. 车漆是「底色漆 + 清漆」两层：metalness 必须低（≤0.2），可靠的是 `clearcoat` 与
   `clearcoatRoughness`；metalness 一高就会在 HDR 下炸成白斑、红色被洗成荧光粉。
0c. 玻璃不要用「低透明度深色 + 高粗糙度」糊弄，那是灰塑料板：要 opacity 0.8 左右 + roughness <0.15 +
   clearcoat 1 + ior ≈1.47，才会既有反射又能看进座舱。

### 渲染 / 性能
1. **灯光只调 `intensity`，不要切 `visible`**。切 `visible` 会触发全场景 shader 重编译（首切 +几百 ms）。
2. **灯光不能放进会被隐藏的分组**。曾经把排气点光放进 `exhaustGroup`，拆解隐藏该组时等于关灯，
   预热从 8s 涨到 13.4s。
3. **MSAA 必须关**（`samples` 不设或 0）。`samples:2` + stencil 会把 178fps 打到 40。
4. **着色器预热必须走 `studio.render()`（composer）**，不能用 `renderer.render()` 直出画布——
   输出色彩空间不同（LinearTransferOETF vs sRGBTransferOETF），预热出来的程序运行时用不上。
5. **热点循环里不要读 `window.innerWidth/innerHeight`**，会触发布局查询。
6. 万向节：`renderer.info` 会被 composer 多 pass 重置，测 draw call 要关 `autoReset` 单帧测。

### 揭示特效（transition.js / car.js）
7. 屏幕空间 stencil：`renderer{stencil:true}` + composer target `stencilBuffer:true`；全屏四边形
   `revealMask`（`colorWrite:false` + ReplaceStencilOp）画 1，原件 `NotEqual`、克隆体 `Equal`。
   **改 `renderOrder` / `stencilRef` 会直接毁掉整段特效**。
8. 剖切曲线 `car.cutProfile` 用 BVH `shapecast` 逐面求「水平面 × 三角形」交线，结果经
   1×32 RGBA Float `DataTexture`（`uCurve`）传进着色器。列数改动要重建纹理并同步 `uCols`。
9. 地面倒影：`Reflector` 片元着色器已改，alpha 由 `uniform float uGroundFade` 驱动。
   **改 shader 必须同时往源码里补 uniform 声明**，否则编译失败（黑屏）。

### 模型（assets-src / model:opt）
10. **`body` / `glass` 必须保护**：`extractDoors()` 按平面把它们切成车身 + 左右车门，简化会让门缝锯齿。
11. **模型是零厚度双面壳**（每个位置 2 个顶点、法线相反）。**绝对禁止按位置重焊**，会把内外表面缝合。
12. **`reorder` 默认关闭**：蓝图线框是 `wireframe` + opacity 0.2、不写深度，结果依赖三角面绘制顺序。
13. 网格名称与层级必须保留——轮毂枢轴、拾取、聚焦全靠名字找人。

### 交互 / 相机（V2.0 之后，旧的三套补间已合并）

14. **相机只有一个写入者**：`cinema/rig.js`。播放期间 `controls.enabled=false` 且**跳过**
    `controls.update()`；收镜/交还时把球坐标重建在当前位姿再 update。再往 scene 里加一套
    `tweenTo` / `lerp` 会立刻回到"互相拽"的老路。
15. `OrbitControls.update()` 每帧按 `minDistance` 夹半径，特写机位（1.2–1.9m）会被推远。
    rig 在播放期间接管该值，`finish()` 里按当前距离放宽到 `dist*0.92`。
16. **收镜后不要回落 `baseFov`**：`scene.update()` 用 `rig.heldFov()` 保持镜头最后一帧的焦距，
    否则特写一结束画面就"缩一下"（尺寸突变）。切视角走 `rig.moveTo(..., { fov: baseFov() })`。
17. 构图求解（`framing.js`）只平移注视点、上限 1m，并**禁用自动推拉**：覆盖率在接近段必然超标，
    自动后撤会和运镜叠加成冲刺。平移量还要按"被摄体到相机的深度"做 smoothstep 淡出，
    否则被摄体转到相机背后时平移会从 1m 突变到 0（表现为甩头）。
18. 跨车身转场必须走 `shot.escape` 绕行点，否则直线穿车（排气从驾驶位到车尾尤其明显）。
    进门洞的座舱镜头收在车里，下一条镜头会先插一帧退场。
19. CSS2D 标注：**一个 `CSS2DObject` 不能同时 add 到锚点和显隐容器**（第二次 add 会把它抢走挂到
    0,0,0，全屏乱飘）。正确做法：label 挂锚点，显隐靠遍历 `_labels` 设 `visible`。
20. `partObjects()` 里收集网格必须用 `traverse`，不能只取 `children`——程序化轮毂是「组→子组→网格」
    三层，只取 children 会让新轮毂在聚焦时被幽灵化。

### 材质 / 视觉
21. **环境贴图会吃掉金属**：车展 HDR 下 `metalness≈1 + envMapIntensity>0.5` 会把枪灰冲成白塑料。
    现有基色参考 `wheel.js` 顶部 `mats`：骨架 `0x1e242a` r.76 e.16 / 面 `0x3c444b` r.30 e.26 /
    亮面 `0x5e686f` r.26 e.4。每调一档都要回看整车轮毂是否发白。
20. Lexan 透明盖：**单面 FrontSide + 去清漆 + opacity .12 + depthWrite:false**。双面壳 + clearcoat
    会渲染成一团白雾。
21. 大灯眩光 Sprite 只留**水平**星芒；垂直星芒会被读成"灯口竖了根天线"。
22. 正对灯口的眩光在特写里是大白球——单侧演示时要把 glare 归零、光束 ×0.4。

### UI / CSS
23b. 单件演示（`headlightSide !== null`）时，灯罩发光面片要 ×0.42、体积光束 ×0.12，
   否则镜头贴着灯口时整个糊成一颗白球（这是"大灯特写里那颗灯泡"的真凶，不是 glare sprite）。
23. `body` 上的 `console-v6` 是外观开关，摘掉即回退旧控制台。**所有 V6 规则必须以 `.console-v6` 前缀
    提升特异性**，否则会被旧规则（如 `#lights-button[data-beam=high]` 的 `(1,1,0)`）盖出蓝色方块。
24. 控制台桌面宽度必须 `calc(100vw - 500px)` + `max-width:940px`，否则会压住两侧面板
    （1440 下安全区间是 x 250–1190）。
25. `html[data-isolate]` 用 **`display:none`** 隐藏车载面板，不要用 opacity 过渡——合成器节流会留半透明残影。

## 6. 验收（改完必须自己跑）

所有脚本都要求 **dev 服务器在 5173 跑着**（`tools/accept.mjs` 走 4173 的构建产物，需先 `npm run build`）。
脚本一律带 `?nointro`：开场会自动播 12.9s，会把固定等待的老用例全部带偏。

```bash
node tools/cine-record.mjs        # 录屏 + 逐帧轨迹（需要 ~3 分钟，产出 public/_cmp/cine/）
node tools/cine-audit.mjs         # 轨迹审计：速度/加速度/jerk/角速度/停靠漂移/安全区/穿模
node tools/focus-p0.mjs v6p0      # 点击聚焦闭环 13 项（会写 public/_cmp/v6p0-result.json）
node tools/isolate.mjs iso        # 引擎研究台 12 项
node tools/wheel-study.mjs iso2   # 轮毂研究台
node tools/director.mjs           # 导演序列 15 镜
node tools/accept.mjs             # 三端（桌面/窄屏/移动）综合验收，零 console 错误
node tools/verify.mjs             # 拾取耗时 + 帧率 A/B
node tools/probe-parts.mjs        # 打印零件世界坐标（改镜头前先跑）
node tools/probe-wheel.mjs        # 打印轮组/卡钳/刹车盘几何（改轮毂前先跑）
node tools/visual-audit.mjs <tag> # 10 机位验收 + 构图安全区测量 + 帧率（改视觉前跑一次做基线）
node tools/space-shots.mjs        # 四空间逐一进入、等镜头收稳后截图
node tools/space-responsive.mjs   # 六档分辨率检查空间条（1440→430）
node tools/mood-shots.mjs         # 四档光照氛围截图 + 夜战远光体积光束
node tools/mood-check.mjs         # 氛围空间让位 / 连点复位 / 特效保底 / 六档布局
node tools/reel.mjs               # 自动演示：起播 / 跳章 / 拖动交还 / 自然收尾
node tools/reel-shots.mjs         # 自动演示 11 个关键帧
```

判据（当前基线，改完不应劣化）：
- 拾取 < 0.2ms；剖面 1.1ms / p95 1.8ms；四态 60fps；首切一次性 ~154ms
- 预热：本机 ~20s（v12 同机 14.9s，差值来自引擎轮新增材质；旧文档的 6.5s 是更快的机器）
- BVH：92 网格 / 317,972 面；draw call 275（关灯）/ 293（开灯）；曝光 0.88
- 电影相机：`cine-audit` 必须 **0 失败**。具体是——45 段轨迹里
  峰值速度 ≤8.5 m/s（被打断的转场 ≤10.5）、停靠后 0.4s 残余位移 ≤3cm、
  相机进入车身帧数 = 0、九段特写的被摄体中心在安全区内 ≥85%（多数是 100%）
- 退出聚焦 / 研究台：相机必须回到进入前的机位与焦距（误差 <5cm）
- 四空间：切换后 `data-space` / 环境覆盖 / 默认模式三者一致；六档分辨率无横向溢出；
  非展厅空间不显示片名卡；研究台内不泄漏展厅柱廊
- 光照氛围：四档切换后灯数不变（无重编译）、灯色/曝光/倒影/背景板同步插值；进工程/座舱后
  自动让位，回展厅恢复；连点 5 次复位后曝光仍为 0.88、车漆仍为 `#b50916`；
  特效关闭时辉光保留 35%，远光体积光束仍可见
- 全流程零 console 错误

## 7. 当前待办（优先级从高到低）

1. **座舱空间第一人称操控**：现在是「座舱镜头 + 点火声浪 + 换挡灯」，缺方向盘/踏板/视线拖动
2. **风洞空间数据层**：现在只有流线，缺压力云图、尾翼角度与扩散器 HUD
3. **V10 轮毂原创升级**（12 只轮圈参考见 `references/wheel-refs/NOTES.md`，尚未开工）
   - `wheel.js` 的 `buildSpokes()` 已是独立函数 → 扩成策略表：Track 5 宽刃 / Street 10 双辐 / Aero 网辐
   - 配色改「轮毂单色 + 单一点睛色」（现状四层红叠死）；辐条根部收窄露出碳陶盘
4. **研究台内四态**：现在研究台强制实体、车载四态按钮被隐藏，两套构件需接 blueprint / xray / holo
5. **特写机位二次标定 + 选择性 Bloom**（CompositionSolver / Visual Studio / 布光预设已由 V2.0 完成）
6. **draw call 治理**：只能 `join` 合并网格，会打断按部件拾取 + 名称驱动材质，需单独立项
7. **首切 100ms**：扫描光带的 140px 大半径 `box-shadow` 换渐变
8. **命名**：界面写 F8 TRIBUTO、底部写 Ferrari 458 Italia（模型是 458），需先确认车型再统一

## 8. 改动纪律

- **不引入新依赖**（除 `package.json` 里已有的）。要保持"无框架、纯 three"的形态。
- **不用 TypeScript、不加 ESLint/Prettier**，与现有风格一致：2 空格缩进、单引号、分号、中文注释。
- 新增交互 → 同步加 `__F8_LAB__` 调试口 + 至少一条 `tools/*.mjs` 验收断言。
- 改动涉及上面第 5 节任一条时，先在注释里写清楚为什么这么做。
- 视觉改动必须截图自查（`tools/shot-parts.mjs`、`tools/shot-views.mjs` 可复用），不要凭想象交付。
- 不要删 `.workbuddy/`（项目记忆）与 `references/`（规格）。

## 9. 已知遗留（不是 bug，是取舍）

- 首切还有一次性 154ms 全屏合成（全部来自 2D 特效层，去掉任何单块只减 30–80ms）
- 模型没有精细灯腔几何，大灯聚焦只能到「车头灯区特写 + 灯口点亮 + LED 灯带」
- 两套研究台的构件都是程序化生成，比例/结构正确，但曲面精度与铸造纹理弱于扫描资产
- 轮胎仍是原厂 GLB 件，侧壁偏厚
- `vite build` 清空 `dist` 时偶发 `[safe-delete] ETIMEDOUT`（Windows 回收站超时），重试即成功
