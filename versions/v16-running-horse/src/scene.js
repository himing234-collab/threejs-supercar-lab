import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { Reflector } from 'three/addons/objects/Reflector.js';
import { CSS2DRenderer, CSS2DObject } from 'three/addons/renderers/CSS2DRenderer.js';
import { RectAreaLightUniformsLib } from 'three/addons/lights/RectAreaLightUniformsLib.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { TUNING, MAX_CUT_COLS, resolveCutCols } from './tuning.js';
import { createHall } from './hall.js';
import { createAeroFlow } from './aero.js';
import { createCameraRig } from './cinema/rig.js';
import { readSafeRect, invalidateSafeRect } from './cinema/framing.js';
import { LIGHT_MOODS, moodOf } from './lighting-moods.js';

const mobile = () => innerWidth <= 800;
const easeInOut = (t) => t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
const easeOut = (t) => 1 - Math.pow(1 - t, 3);

export function createStudio(container) {
  // stencil 用于逐行揭示：屏幕空间切一刀，上下两半各画一套材质，不需要给每种材质加裁切变体
  const renderer = new THREE.WebGLRenderer({ antialias: true, stencil: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(devicePixelRatio, mobile() ? 1.25 : 1.6));
  renderer.setSize(innerWidth, innerHeight);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.88;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.shadowMap.autoUpdate = false;
  renderer.shadowMap.needsUpdate = true;
  container.replaceChildren(renderer.domElement);

  // 空间标注层：CSS2D 标签叠加在 3D 之上，随相机投影但不随缩放变大。
  // 放在 #scene 内、z-index 高于 canvas 但低于 HUD，pointer-events 关闭以免挡拾取。
  const labelRenderer = new CSS2DRenderer();
  labelRenderer.domElement.style.position = 'absolute';
  labelRenderer.domElement.style.inset = '0';
  labelRenderer.domElement.style.pointerEvents = 'none';
  labelRenderer.domElement.style.zIndex = '2';
  container.appendChild(labelRenderer.domElement);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x050607);
  // 影棚天幕：一块巨大的反面球，只做「顶部微光 → 地平线近黑」的竖直渐变。
  // 原来是 26m 的地面圆盘受 HDR 照亮，在地平线附近形成一条灰白色带，
  // 整块背景就脏了。把地面收小、渐变交给天幕，棚子才是干净的深黑空间。
  const backdrop = new THREE.Mesh(
    new THREE.SphereGeometry(42, 32, 24),
    new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, fog: false,
      uniforms: {
        uTop: { value: new THREE.Color(0x14151a) },
        uMid: { value: new THREE.Color(0x070709) },
        uBottom: { value: new THREE.Color(0x000000) },
      },
      vertexShader: 'varying vec3 vLocal; void main() { vLocal = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: [
        'uniform vec3 uTop; uniform vec3 uMid; uniform vec3 uBottom; varying vec3 vLocal;',
        'void main() {',
        '  float h = normalize(vLocal).y;',
        '  // 顶部 12% 的微光，往下迅速落到近黑，地平线以下纯黑',
        '  vec3 c = mix(uMid, uTop, smoothstep(0.05, 0.85, h));',
        '  c = mix(uBottom, c, smoothstep(-0.28, 0.10, h));',
        '  gl_FragColor = vec4(c, 1.0);',
        '}',
      ].join('\n'),
    })
  );
  backdrop.renderOrder = -1000;
  scene.add(backdrop);
  scene.fog = new THREE.FogExp2(0x050505, 0.022);
  const camera = new THREE.PerspectiveCamera(mobile() ? 55 : 35, innerWidth / innerHeight, 0.08, 90);
  camera.position.set(5.5, 2.45, -6.2);

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.target.set(0, 0.72, 0);
  controls.enableDamping = true;
  controls.dampingFactor = 0.065;
  controls.rotateSpeed = 0.55;
  controls.zoomSpeed = 0.7;
  controls.panSpeed = 0.45;
  controls.minDistance = 2.15;
  controls.maxDistance = 13;
  controls.minPolarAngle = 0.08;
  controls.maxPolarAngle = Math.PI / 2 - 0.035;
  controls.update();

  RectAreaLightUniformsLib.init();
  //  Hemisphere 只做最暗部的空气感。原来 0.24 会把黑位整体抬成灰，
  //  漆面暗部因此失去层次（黑不下去的红，看起来就假）。
  scene.add(new THREE.HemisphereLight(0x8ea3bd, 0x040404, 0.10));
  function area(color, intensity, width, height, position, target = [0, 0.5, 0]) {
    const light = new THREE.RectAreaLight(color, intensity, width, height);
    light.position.set(...position);
    light.lookAt(...target);
    scene.add(light);
    return light;
  }
  // —— 影棚主光：一块大面积顶部柔光，负责车身整体的明暗过渡 ——
  // 所有灯都登记到 LIGHTS：电影导演按镜头切布光预设时，只改 intensity、
  // 绝不碰 visible —— 可见灯数量一变，three 会给全场景重编着色器（实测好几秒）。
  const LIGHTS = {};
  const areaNamed = (name, color, intensity, width, height, position, target) => {
    const light = area(color, intensity, width, height, position, target);
    light.name = name;
    LIGHTS[name] = light;
    return light;
  };
  areaNamed('top', 0xf2f6ff, 3.1, 6.4, 3.2, [0, 5.4, -0.3]);
  // 左右侧fill：只补暗部，不能把黑位抬起来
  areaNamed('fillL', 0xdfe9ff, 1.0, 1.2, 4.6, [-4.4, 2.0, -0.4]);
  areaNamed('fillR', 0xd9e5f4, 0.78, 1.2, 4.2, [4.2, 1.85, 0.4]);
  // 后部轮廓光：把车顶与尾部从黑背景里勾出来
  areaNamed('rimBack', 0xffffff, 1.1, 4.2, 1.0, [0, 2.9, 4.6], [0, 0.7, 0.6]);
  areaNamed('rimCool', 0x9ec8ff, 3.0, 3.4, 1.6, [0, 3.6, 5.4], [0, 0.62, 0.8]);
  // 尾部侧后补光：后轮拱与尾灯区域在纯黑棚里需要一点点暖色托底
  areaNamed('rearWarm', 0xffd9c6, 0.55, 1.6, 2.4, [-3.6, 1.5, 3.4], [0, 0.55, 1.2]);
  // 两条长条反射板：汽车广告最标志性的东西 —— 车漆上那道连续、锐利的白色高光。
  // 位置压低到 y=2.9（原来 3.0 且强度 7.5），让高光落在肩线与车门上而不是车顶。
  areaNamed('stripL', 0xffffff, 3.4, 7.8, 0.30, [-2.75, 2.95, 0.2], [0, 0.66, 0.2]);
  areaNamed('stripR', 0xffffff, 3.4, 7.8, 0.30, [2.75, 2.95, 0.2], [0, 0.66, 0.2]);
  // 方向主光只负责投影与面与面之间的明暗差，不再负责「照亮」——照亮交给柔光板
  const key = new THREE.DirectionalLight(0xffeee2, 0.72);
  key.position.set(-3.5, 6, -4);
  key.castShadow = true;
  key.shadow.mapSize.set(1024, 1024);
  key.shadow.camera.left = key.shadow.camera.bottom = -5;
  key.shadow.camera.right = key.shadow.camera.top = 5;
  key.shadow.camera.near = 0.5;
  key.shadow.camera.far = 18;
  key.shadow.bias = -0.00025;
  key.shadow.normalBias = 0.025;
  key.shadow.radius = 4;
  key.name = 'key';
  scene.add(key);
  // 红色轮廓光：从车后上方勾出车顶与尾部边缘
  const redRim = new THREE.SpotLight(0xd01420, 26, 16, 0.60, 0.72, 1.4);
  redRim.position.set(-0.6, 2.8, 5.6);
  redRim.target.position.set(0, 0.72, 0);
  redRim.name = 'redRim';
  scene.add(redRim, redRim.target);
  // 低位正面补光：车头、进气口与轮胎正面在纯黑棚里会完全糊死，需要一盏很软的补光
  areaNamed('noseFill', 0xffe9dc, 1.15, 3.2, 1.6, [1.4, 0.95, -5.6], [0, 0.55, -1.2]);
  const redFill = new THREE.PointLight(0xb10b18, 2.0, 9, 2);
  redFill.name = 'redFill';
  redFill.position.set(0, 0.5, 3.2);
  scene.add(redFill);

  // 座舱补光：常驻场景、默认强度 0。座舱镜头里它是唯一的光源，
  // 但那套"用 intensity 0 隐藏"的做法保证了可见灯数量恒定，不会触发重编译。
  const cockpitLight = new THREE.PointLight(0xffe3c9, 0, 2.6, 2);
  cockpitLight.position.set(-0.34, 1.32, 0.06);
  scene.add(cockpitLight);

  // 聚焦专用光：只有实体部件受光，幽灵体不受影响，因此焦点部件会成为画面里唯一明亮的东西
  const focusLight = new THREE.PointLight(0xfff0e0, 0, 6, 2);
  focusLight.position.set(0, 2.2, 2.2);
  scene.add(focusLight);
  const focusLight2 = new THREE.PointLight(0xdfe9f5, 0, 6, 2);
  focusLight2.position.set(0, 0.6, -2.4);
  scene.add(focusLight2);

  // —— ISOLATE 单件研究台的布光 ——
  // 制图台是冷白顶光 + 青色轮廓 + 一点暖橙侧光（勾排气镀铬），
  // 全部常驻场景，只用 intensity 开关；切 visible 会触发全场景 shader 重编译。
  const studyKey = new THREE.RectAreaLight(0xf4f9ff, 0, 2.8, 1.7);
  studyKey.position.set(0.7, 3.4, 1.9);
  studyKey.lookAt(0, 1.05, 0);
  scene.add(studyKey);
  const studyRim = new THREE.RectAreaLight(0x9fd8ff, 0, 1.1, 2.6);
  studyRim.position.set(-2.5, 2.0, -1.9);
  studyRim.lookAt(0, 1.05, 0);
  scene.add(studyRim);
  // 暖光从右后上方压下来，正好扫到右列排气歧管与涡轮蜗壳
  const studyWarm = new THREE.RectAreaLight(0xff8a46, 0, 1.7, 1.2);
  studyWarm.position.set(2.05, 1.35, 1.15);
  studyWarm.lookAt(0, 0.88, 0.10);
  scene.add(studyWarm);
  const studyUnder = new THREE.PointLight(0xff6a3a, 0, 2.6, 2);
  studyUnder.position.set(0, 0.42, 0.55);
  scene.add(studyUnder);
  // 方向主光：纯柔光会让铝件变成一块灰塑料，需要一盏有方向的灯拉出明暗
  // 热辐射灯：只照排气侧与涡轮下缘，把「热」从阴影里提出来。
  // 放在 scene 根而不是任何会被隐藏的分组里 —— 否则切 visible 会触发全场景重编译。
  const studyHeat = new THREE.SpotLight(0xff4a12, 0, 3.8, 0.62, 0.65, 2);
  studyHeat.position.set(1.72, 0.95, 1.12);
  studyHeat.target.position.set(0.34, 0.60, 0.24);
  scene.add(studyHeat, studyHeat.target);

  const studySpot = new THREE.SpotLight(0xffffff, 0, 9, 0.62, 0.45, 2);
  studySpot.position.set(1.35, 2.85, 1.9);
  studySpot.target.position.set(0, 0.76, 0);
  scene.add(studySpot, studySpot.target);

  // ——————————— 电影布光预设 ———————————
  // 数值是「相对基准强度的乘算」，基准由 applyLighting 每次状态切换时写入 userData.cineBase。
  // 这样不需要为每个镜头手写一遍全部灯值，也不会把模式切换（实体/蓝图/研究台）的布光弄坏。
  // silhouette 只留轮廓与长条反射板：车是黑的，只有边缘有线，开场第一秒靠它。
  const CINE_PRESETS = {
    stage: {},
    hero: { top: 1.16, stripL: 1.18, stripR: 1.18, rimBack: 1.25, key: 1.05, noseFill: 1.1 },
    silhouette: {
      top: 0.30, fillL: 0.30, fillR: 0.16, rimBack: 2.9, rimCool: 2.4, rearWarm: 1.3,
      stripL: 0.5, stripR: 0.5, key: 0.22, redRim: 1.15, redFill: 0.35, noseFill: 0.18,
    },
    headlight: {
      top: 0.42, fillL: 0.58, fillR: 0.62, rimBack: 0.7, rimCool: 0.85, rearWarm: 0.3,
      stripL: 0.82, stripR: 0.82, key: 0.55, redRim: 0.15, redFill: 0.3, noseFill: 0.7,
    },
    // 侧向特写有一半在 +X 侧：左右补光必须对称，否则右前轮 / 右大灯永远是黑的
    wheel: {
      top: 0.32, fillL: 1.30, fillR: 1.22, rimBack: 0.5, rimCool: 0.7, rearWarm: 0.2,
      stripL: 1.0, stripR: 0.96, key: 0.70, redRim: 0.05, redFill: 0.2, noseFill: 0.45,
    },
    door: { top: 0.75, fillL: 1.2, fillR: 0.62, rimBack: 0.9, stripL: 0.9, stripR: 0.7, key: 0.82, redRim: 0.35 },
    cockpit: {
      top: 0.12, fillL: 0.32, fillR: 0.14, rimBack: 0.25, rimCool: 0.3, rearWarm: 0.1,
      stripL: 0.12, stripR: 0.12, key: 0.16, redRim: 0.1, redFill: 0.12, noseFill: 0.1,
    },
    engine: {
      top: 0.5, fillL: 0.6, fillR: 0.5, rimBack: 1.15, rimCool: 1.0, rearWarm: 1.4,
      stripL: 0.78, stripR: 0.78, key: 0.85, redRim: 1.8, redFill: 0.5,
    },
    exhaust: {
      top: 0.34, fillL: 0.3, fillR: 0.28, rimBack: 0.8, rimCool: 0.6, rearWarm: 1.7,
      stripL: 0.5, stripR: 0.5, key: 0.5, redRim: 1.5, redFill: 0.85,
    },
    study: {},
  };
  // 座舱灯这种"基准为 0"的灯走绝对值；预设里没写就是 0
  const CINE_ABS = { cockpit: { cockpitLight: 2.6 } };
  const CINE_LIGHTS = [
    LIGHTS.top, LIGHTS.fillL, LIGHTS.fillR, LIGHTS.rimBack, LIGHTS.rimCool,
    LIGHTS.rearWarm, LIGHTS.stripL, LIGHTS.stripR, LIGHTS.noseFill,
    key, redRim, redFill,
  ];
  // 真实棚拍基准。key / redRim / redFill 在 applyLighting 里有自己的实体态基准，
  // 建灯时的初始值只是占位，必须单独写死 —— 否则 markCineBase 会把上一帧
  // 已经乘过氛围/电影预设的强度读回来，连切两次就指数级变亮。
  CINE_LIGHTS.forEach((light) => {
    light.userData.studioBase = light.intensity;
    light.userData.studioColor = light.color.clone();
  });
  key.userData.studioBase = 0.80;
  redRim.userData.studioBase = 9;
  redFill.userData.studioBase = 0.7;

  // ——————————— 光照氛围（LIGHT MOOD） ———————————
  // 四个氛围只做乘算：不改灯的数量、不切 visible、不新增灯。
  // moodMix 是每盏灯当前的插值权重，applyCinemaLight 每帧把它和电影预设乘在一起，
  // 所以「夜战氛围 + 引擎特写」这种组合也成立。
  let lightMood = 'gallery';
  const moodMix = {};
  CINE_LIGHTS.forEach((light) => { moodMix[light.name ?? ''] = 1; });
  let exposureValue = 0.88;
  let exposureTarget = 0.88;
  let reflectValue = 0.5;
  let reflectTarget = 0.5;
  const moodColor = new THREE.Color();
  // 氛围只在展厅生效：工程/座舱/风洞有自己的语义配色与电影布光，
  // 研究台与零件聚焦也各自有黑场，不能被氛围二次污染。
  const moodActive = () => currentMode() === 'solid' && spaceEnv.hall !== false && !studyOn && !focusLightingOn;

  let cinePreset = null;
  let cineMix = 0;
  let cineTarget = 0;
  let cineApplied = 0;
  function markCineBase() {
    const studio = !blueprintOn && !xrayOn;
    CINE_LIGHTS.forEach((light) => {
      const name = light.name ?? '';
      if (name === 'key') {
        light.userData.cineBase = focusLightingOn ? 1.05 : (studio ? light.userData.studioBase : 0);
      } else if (name === 'redRim') {
        light.userData.cineBase = focusLightingOn ? 1.6 : (studio ? light.userData.studioBase : 0);
      } else if (name === 'redFill') {
        light.userData.cineBase = focusLightingOn ? 0.1 : (studio ? light.userData.studioBase : 0);
      } else {
        light.userData.cineBase = light.userData.studioBase;
      }
    });
  }
  function setCinemaLight(preset, weight = 1) {
    cinePreset = CINE_PRESETS[preset] ? preset : null;
    cineTarget = cinePreset ? Math.max(0, Math.min(1, weight)) : 0;
    return cinePreset;
  }
  function applyCinemaLight(dt) {
    // 研究台有自己的布光，棚灯强度由 applyLighting 直接摆位，不参与这里的乘算
    if (studyOn) { cineApplied = cineMix; return; }
    const mood = moodActive() ? moodOf(lightMood) : null;
    const moodLerp = 1 - Math.exp(-dt * 5.2);
    for (let i = 0; i < CINE_LIGHTS.length; i++) {
      const name = CINE_LIGHTS[i].name ?? '';
      const target = mood ? (mood.lights[name] ?? 1) : 1;
      const current = moodMix[name] ?? 1;
      const next = current + (target - current) * moodLerp;
      moodMix[name] = Math.abs(target - next) < 0.001 ? target : next;
    }
    exposureTarget = mood ? mood.exposure : 0.88;
    exposureValue += (exposureTarget - exposureValue) * (1 - Math.exp(-dt * 3.2));
    if (Math.abs(exposureTarget - exposureValue) < 0.0005) exposureValue = exposureTarget;
    renderer.toneMappingExposure = exposureValue;
    // 倒影增益也跟着 700ms 的氛围过渡走，避免地板亮度硬跳
    reflectValue += (reflectTarget - reflectValue) * (1 - Math.exp(-dt * 5.2));
    if (Math.abs(reflectTarget - reflectValue) < 0.002) reflectValue = reflectTarget;
    mirror.material.uniforms.uReflect.value = reflectValue;

    cineMix += (cineTarget - cineMix) * (1 - Math.exp(-dt * 4.2));
    if (Math.abs(cineTarget - cineMix) < 0.002) cineMix = cineTarget;
    const preset = CINE_PRESETS[cinePreset] || null;
    const abs = CINE_ABS[cinePreset] || null;
    CINE_LIGHTS.forEach((light) => {
      const base = light.userData.cineBase;
      if (base === undefined) return;
      const mult = preset?.[light.name ?? ''] ?? 1;
      const cine = 1 + (mult - 1) * cineMix;
      light.intensity = base * cine * (moodMix[light.name ?? ''] ?? 1);
      // 色温也跟着氛围走：熔炉的顶光偏琥珀，夜战的补光偏冷 —— 只改 color，不重编译
      const wanted = mood?.lightColors?.[light.name ?? ''];
      const targetColor = wanted !== undefined ? moodColor.set(wanted) : light.userData.studioColor;
      if (targetColor) light.color.lerp(targetColor, moodLerp);
    });
    // 座舱灯：预设里有绝对值就以 cineMix 淡入，没有就淡出到 0
    cockpitLight.intensity = (abs?.cockpitLight ?? 0) * cineMix;
    cineApplied = cineMix;
  }
  function setLightMood(id) {
    lightMood = LIGHT_MOODS[id] ? id : 'gallery';
    applyEnv();
    applyBloom();
    applyLighting();
    return lightMood;
  }
  function currentMood() { return lightMood; }

  // 地面用径向 alpha 渐变，边缘融入黑色背景，避免出现生硬的地平线
  const floorCanvas = document.createElement('canvas');
  floorCanvas.width = floorCanvas.height = 512;
  const floorCtx = floorCanvas.getContext('2d');
  const floorGrad = floorCtx.createRadialGradient(256, 256, 0, 256, 256, 256);
  floorGrad.addColorStop(0, '#ffffff');
  floorGrad.addColorStop(0.5, '#ffffff');
  floorGrad.addColorStop(0.72, '#4a4a4a');
  floorGrad.addColorStop(0.9, '#0a0a0a');
  floorGrad.addColorStop(1, '#000000');
  floorCtx.fillStyle = floorGrad;
  floorCtx.fillRect(0, 0, 512, 512);
  const floorAlpha = new THREE.CanvasTexture(floorCanvas);
  floorAlpha.colorSpace = THREE.NoColorSpace;

  const floor = new THREE.Mesh(new THREE.CircleGeometry(7.5, 96), new THREE.MeshStandardMaterial({
    color: 0x010102, metalness: 0.0, roughness: 0.95,
    alphaMap: floorAlpha, transparent: true, depthWrite: false,
  }));
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = -0.035;
  floor.receiveShadow = true;
  scene.add(floor);

  // 地面暖红光晕：让倒影带上性能车的暖调，而不是冷灰
  const glowCanvas = document.createElement('canvas');
  glowCanvas.width = glowCanvas.height = 256;
  const glowCtx = glowCanvas.getContext('2d');
  const glowGrad = glowCtx.createRadialGradient(128, 128, 0, 128, 128, 128);
  glowGrad.addColorStop(0, 'rgba(118,132,154,.045)');
  glowGrad.addColorStop(0.42, 'rgba(78,90,110,.04)');
  glowGrad.addColorStop(1, 'rgba(0,0,0,0)');
  glowCtx.fillStyle = glowGrad;
  glowCtx.fillRect(0, 0, 256, 256);
  const groundGlow = new THREE.Mesh(
    new THREE.PlaneGeometry(7.4, 3.4),
    new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(glowCanvas), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false })
  );
  groundGlow.rotation.x = -Math.PI / 2;
  groundGlow.position.y = 0.006;
  scene.add(groundGlow);

  const mirror = new Reflector(new THREE.CircleGeometry(6.42, 96), {
    clipBias: 0.003,
    textureWidth: mobile() ? 512 : 1024,
    textureHeight: mobile() ? 512 : 1024,
    // 反射亮度交给 uReflect 统一控制：color 留白，着色器里改为直接相乘。
    // 原来的 blendOverlay + 深色 color 会把倒影压到 8% 以下，黑镜地面上什么都看不见。
    color: 0xffffff,
    multisample: 0,
  });
  mirror.rotation.x = -Math.PI / 2;
  mirror.position.y = -0.018;
  // Reflector 的片元着色器把 alpha 写死成 1.0，模式切换时只能靠 visible 硬切，
  // 倒影会"啪"地消失。这里把 alpha 换成 uniform，地面就能整体渐隐。
  // uReflect 是光照氛围的倒影增益（0 = 纯黑地板，1 = 清晰镜面）。
  mirror.material.transparent = true;
  mirror.material.depthWrite = false;
  mirror.material.uniforms.uGroundFade = { value: 1 };
  mirror.material.uniforms.uReflect = { value: 0.5 };
  mirror.material.fragmentShader = mirror.material.fragmentShader
    .replace('uniform sampler2D tDiffuse;', 'uniform sampler2D tDiffuse;\n\t\tuniform float uGroundFade;\n\t\tuniform float uReflect;')
    .replace('vec4( blendOverlay( base.rgb, color ), 1.0 )', 'vec4( base.rgb * color * uReflect, uGroundFade )');
  mirror.material.needsUpdate = true;
  scene.add(mirror);

  // 倒影只在车周围清楚，向外迅速淡进黑背景 —— 这样就没有「圆盘边界」这回事了
  const veilCanvas = document.createElement('canvas');
  veilCanvas.width = veilCanvas.height = 512;
  const veilCtx = veilCanvas.getContext('2d');
  const veilGrad = veilCtx.createRadialGradient(256, 256, 0, 256, 256, 256);
  veilGrad.addColorStop(0.00, 'rgba(0,0,0,0)');
  veilGrad.addColorStop(0.42, 'rgba(0,0,0,0)');
  veilGrad.addColorStop(0.64, 'rgba(0,0,0,.34)');
  veilGrad.addColorStop(0.84, 'rgba(0,0,0,.80)');
  veilGrad.addColorStop(1.00, 'rgba(0,0,0,.96)');
  veilCtx.fillStyle = veilGrad;
  veilCtx.fillRect(0, 0, 512, 512);
  const mirrorVeil = new THREE.Mesh(
    new THREE.CircleGeometry(6.42, 96),
    new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(veilCanvas), transparent: true, depthWrite: false })
  );
  mirrorVeil.rotation.x = -Math.PI / 2;
  mirrorVeil.position.y = -0.006;
  scene.add(mirrorVeil);

  // 展台光池：一片极淡的暖灰径向光，给车一个落脚的「地」
  const poolCanvas = document.createElement('canvas');
  poolCanvas.width = poolCanvas.height = 512;
  const poolCtx = poolCanvas.getContext('2d');
  const poolGrad = poolCtx.createRadialGradient(256, 256, 0, 256, 256, 256);
  poolGrad.addColorStop(0.00, 'rgba(96,112,132,.05)');
  poolGrad.addColorStop(0.34, 'rgba(72,86,104,.025)');
  poolGrad.addColorStop(0.68, 'rgba(30,38,48,.02)');
  poolGrad.addColorStop(1.00, 'rgba(0,0,0,0)');
  poolCtx.fillStyle = poolGrad;
  poolCtx.fillRect(0, 0, 512, 512);
  const stagePool = new THREE.Mesh(
    new THREE.CircleGeometry(5.4, 96),
    new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(poolCanvas), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false })
  );
  stagePool.rotation.x = -Math.PI / 2;
  stagePool.position.y = 0.004;
  scene.add(stagePool);

  const shadowCatcher = new THREE.Mesh(new THREE.CircleGeometry(3.75, 80), new THREE.ShadowMaterial({ color: 0x000000, opacity: 0.32, depthWrite: false }));
  shadowCatcher.rotation.x = -Math.PI / 2;
  shadowCatcher.position.y = -0.008;
  shadowCatcher.receiveShadow = true;
  scene.add(shadowCatcher);

  // 黑棚里不再放圆环与刻度：任何一条亮线都会变成画面主角。
  // 地面的存在感交给光池、倒影与接触阴影。

  const shadowCanvas = document.createElement('canvas');
  shadowCanvas.width = shadowCanvas.height = 256;
  const ctx = shadowCanvas.getContext('2d');
  const gradient = ctx.createRadialGradient(128, 128, 12, 128, 128, 126);
  gradient.addColorStop(0, 'rgba(0,0,0,.8)');
  gradient.addColorStop(0.48, 'rgba(0,0,0,.52)');
  gradient.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, 256, 256);
  const contact = new THREE.Mesh(new THREE.PlaneGeometry(5.0, 2.7), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(shadowCanvas), transparent: true, depthWrite: false, opacity: 0.5 }));
  contact.rotation.x = -Math.PI / 2;
  contact.position.y = 0.002;
  scene.add(contact);

  const dustCount = mobile() ? 90 : 180;
  const dustPositions = new Float32Array(dustCount * 3);
  for (let i = 0; i < dustCount; i++) {
    dustPositions[i * 3] = THREE.MathUtils.randFloatSpread(16);
    dustPositions[i * 3 + 1] = Math.random() * 6;
    dustPositions[i * 3 + 2] = THREE.MathUtils.randFloatSpread(16);
  }
  const dustGeo = new THREE.BufferGeometry();
  dustGeo.setAttribute('position', new THREE.BufferAttribute(dustPositions, 3));
  const dust = new THREE.Points(dustGeo, new THREE.PointsMaterial({ color: 0xb6a58c, size: 0.008, transparent: true, opacity: 0.22, depthWrite: false, blending: THREE.AdditiveBlending }));
  scene.add(dust);

  // —— 地面整体渐隐 ——
  // 切换模式时地板、镜面倒影、刻度环原本是同时 visible=false，倒影会硬切一下，
  // 看着像掉帧。这里统一收进一个 0..1 的透明度，由 update() 每帧推进，
  // 地面就变成一次 ~250ms 的溶解，倒影是化掉的而不是消失的。
  const groundItems = [
    { object: floor, base: 1 },
    { object: stagePool, base: 1 },
    { object: mirrorVeil, base: 1 },
    { object: mirror, base: 1, uniform: true },
    { object: shadowCatcher, base: 0.32 },
    { object: contact, base: 0.5 },
    { object: dust, base: 0.22 },
    { object: groundGlow, base: 1 },
  ];
  // —— 展厅建筑层：转台 + 环形柱廊背景 ——
  const hall = createHall();
  scene.add(hall.group);
  hall.groundItems.forEach((item) => groundItems.push(item));

  // 风洞流线：只在 AERO LAB 空间出现，1 个 draw call
  const aeroFlow = createAeroFlow();
  scene.add(aeroFlow.object);

  let groundFade = 1;
  let groundFadeTarget = 1;
  let hallEnabled = true;

  // 建筑只在实体展厅出现：蓝图/透视/全息/制图台都该是空场。
  // 这里切的是背景板本身的 visible，转台走地面渐隐（不硬切）。
  function syncHall() {
    hall.setVisible(hallEnabled && !blueprintOn && !xrayOn && !holoOn && !studyOn);
  }

  // ——————————— 空间环境：四套体验空间的底色 / 雾 / 地面 / 建筑 ———————————
  // 各模式原来各自硬写 bgTarget 与 fogDensityTarget，再叠加"空间"就会打架。
  // 现在只有 baseBg/baseFog 知道工程模式的配色，空间只做覆盖，
  // 聚焦与制图台是两个更低的子状态，会盖掉空间覆盖（它们有自己的黑场）。
  let spaceEnv = { bg: null, fog: null, ground: null, hall: true };

  function baseBg() {
    const mode = currentMode();
    return mode === 'blueprint' ? 0x07182a
      : mode === 'xray' ? 0x03080d
        : mode === 'holo' ? 0x01131a
          : 0x050607;
  }
  function baseFog() {
    const mode = currentMode();
    return mode === 'holo' ? 0.020 : mode === 'xray' ? 0.018 : 0.034;
  }

  function applyReflect(mood = null) {
    reflectTarget = mood ? mood.reflect : 0.5;
    // 地面光池的染色：熔炉是暖琥珀，夜战是红，影棚是冷白
    stagePool.material.color.set(mood?.floor ?? 0xffffff);
    groundGlow.material.color.set(mood?.floor ?? 0xffffff);
  }

  function applyEnv() {
    const useSpace = !focusLightingOn && !studyOn;
    // 氛围只覆盖展厅底色：工程/座舱/风洞的空间配色是语义色，不能被暖调污染
    const mood = moodActive() ? moodOf(lightMood) : null;
    const envBg = mood?.env?.bg != null ? mood.env.bg
      : (spaceEnv.bg != null ? spaceEnv.bg : baseBg());
    const envFog = mood?.env?.fog != null ? mood.env.fog
      : (spaceEnv.fog != null ? spaceEnv.fog : baseFog());
    bgTarget.set(useSpace ? envBg : baseBg());
    fogDensityTarget = useSpace ? envFog : baseFog();
    const groundWanted = useSpace && spaceEnv.ground != null
      ? spaceEnv.ground
      : (!blueprintOn && !xrayOn && !holoOn && !studyOn && !focusLightingOn);
    setGroundOn(groundWanted);
    hallEnabled = useSpace ? spaceEnv.hall !== false : false;
    applyReflect(mood);
    hall.setBackdropLevel(mood ? mood.backdrop : 1);
    syncHall();
  }

  function setGroundOn(on) {
    groundFadeTarget = on ? 1 : 0;
  }

  function applyGroundFade() {
    const visible = groundFade > 0.004;
    for (let i = 0; i < groundItems.length; i++) {
      const item = groundItems[i];
      if (item.uniform) item.object.material.uniforms.uGroundFade.value = groundFade;
      // 多材质网格（转台的侧壁/顶面是两种材质）要逐个写，否则只有第一层跟着淡
      else if (Array.isArray(item.object.material)) {
        item.object.material.forEach((mat) => { mat.opacity = item.base * groundFade; });
      } else item.object.material.opacity = item.base * groundFade;
      item.object.visible = visible;
    }
  }
  applyGroundFade();

  // 蓝图模式的工程网格地面：只在技术视图开启
  const blueprintGrid = new THREE.GridHelper(30, 60, 0x4a9fd0, 0x1b5578);
  blueprintGrid.position.y = -0.022;
  blueprintGrid.material.transparent = true;
  blueprintGrid.material.opacity = 0.62;
  blueprintGrid.material.depthWrite = false;
  blueprintGrid.material.blending = THREE.AdditiveBlending;
  blueprintGrid.visible = false;
  scene.add(blueprintGrid);

  // BOOST 冲击波：从车底向外扩散的红色光环
  const shockwave = new THREE.Mesh(
    new THREE.RingGeometry(0.86, 1.05, 96),
    new THREE.MeshBasicMaterial({
      color: 0xff4a26, transparent: true, opacity: 0,
      side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false,
    })
  );
  shockwave.rotation.x = -Math.PI / 2;
  shockwave.position.y = 0.014;
  shockwave.visible = false;
  scene.add(shockwave);

  // 模式切换的 3D 扫描环：一束水平光带从地面升过车身，材质替换就藏在它扫过的一瞬
  const scanCanvas = document.createElement('canvas');
  scanCanvas.width = scanCanvas.height = 256;
  const scanCtx = scanCanvas.getContext('2d');
  const scanGrad = scanCtx.createRadialGradient(128, 128, 0, 128, 128, 128);
  scanGrad.addColorStop(0, 'rgba(255,255,255,0.02)');
  scanGrad.addColorStop(0.55, 'rgba(255,255,255,0.05)');
  scanGrad.addColorStop(0.9, 'rgba(255,255,255,0.18)');
  scanGrad.addColorStop(1, 'rgba(255,255,255,0)');
  scanCtx.fillStyle = scanGrad;
  scanCtx.fillRect(0, 0, 256, 256);
  const scanDisc = new THREE.Mesh(
    new THREE.CircleGeometry(4.05, 96),
    new THREE.MeshBasicMaterial({
      map: new THREE.CanvasTexture(scanCanvas), transparent: true, opacity: 0,
      blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false,
    })
  );
  scanDisc.rotation.x = -Math.PI / 2;
  const scanRing = new THREE.Mesh(
    new THREE.TorusGeometry(4.06, 0.013, 3, 180),
    new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false })
  );
  scanRing.rotation.x = Math.PI / 2;
  const scanRing2 = new THREE.Mesh(
    new THREE.TorusGeometry(4.32, 0.005, 3, 180),
    new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false })
  );
  scanRing2.rotation.x = Math.PI / 2;
  const scanGroup = new THREE.Group();
  scanGroup.add(scanDisc, scanRing, scanRing2);
  scanGroup.visible = false;
  scene.add(scanGroup);

  // —— 逐行揭示的模板掩膜 ——
  // 全屏四边形，只在扫描线以下写 stencil=1（不写颜色、不写深度）。
  // 车身上半用 NotEqual 绘制、下半用 Equal 绘制，分界线就是这条屏幕横线。
  const revealMaskMaterial = new THREE.ShaderMaterial({
    uniforms: {
      uLine: { value: 0 },
      uHeight: { value: innerHeight },
      uWidth: { value: innerWidth },
      uUseCurve: { value: 0 },
      uCols: { value: 32 },
      uCurve: { value: null },
    },
    vertexShader: 'void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader: `uniform float uLine;
      uniform float uHeight;
      uniform float uWidth;
      uniform float uUseCurve;
      uniform float uCols;
      uniform sampler2D uCurve;
      void main() {
        // 切线从视口顶部算，gl_FragCoord.y 从底部算：先换算再比较
        float cutTop = uLine;
        if (uUseCurve > 0.5) {
          // 每列一个高度：贴着车身曲面走的分界线
          float fx = clamp(gl_FragCoord.x / uWidth, 0.0, 0.9999);
          float g = fx * uCols - 0.5;
          float i0 = floor(g);
          float f = clamp(g - i0, 0.0, 1.0);
          float a = texture2D(uCurve, vec2((i0 + 0.5) / uCols, 0.5)).r;
          float b = texture2D(uCurve, vec2((min(i0 + 1.0, uCols - 1.0) + 0.5) / uCols, 0.5)).r;
          cutTop = mix(a, b, f);
        }
        if (gl_FragCoord.y > (1.0 - cutTop) * uHeight) discard;
        gl_FragColor = vec4(0.0);
      }`,
    depthTest: false,
    depthWrite: false,
    colorWrite: false,
    stencilWrite: true,
    stencilRef: 1,
    stencilFunc: THREE.AlwaysStencilFunc,
    stencilZPass: THREE.ReplaceStencilOp,
  });
  // 切线高度写在一条 1×N 的浮点纹理里，着色器按屏幕 x 取样插值。
  // N 由调参表决定：改列数时按新的宽度重建纹理（同一块缓冲区，只换尺寸）。
  const revealCurveData = new Float32Array(MAX_CUT_COLS * 4);
  for (let i = 0; i < MAX_CUT_COLS; i++) { revealCurveData[i * 4] = 0.5; revealCurveData[i * 4 + 1] = 0.5; revealCurveData[i * 4 + 2] = 0.5; revealCurveData[i * 4 + 3] = 1; }
  function makeCurveTexture(cols) {
    const texture = new THREE.DataTexture(revealCurveData, cols, 1, THREE.RGBAFormat, THREE.FloatType);
    texture.minFilter = THREE.NearestFilter;
    texture.magFilter = THREE.NearestFilter;
    texture.wrapS = THREE.ClampToEdgeWrapping;
    texture.needsUpdate = true;
    return texture;
  }
  let curveTexCols = resolveCutCols();
  let revealCurveTexture = makeCurveTexture(curveTexCols);
  revealMaskMaterial.uniforms.uCurve.value = revealCurveTexture;
  revealMaskMaterial.uniforms.uCols.value = curveTexCols;

  const revealMask = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), revealMaskMaterial);
  revealMask.frustumCulled = false;
  revealMask.renderOrder = -10000;
  revealMask.visible = false;
  scene.add(revealMask);
  const revealSize = new THREE.Vector2();


  const target = new THREE.WebGLRenderTarget(innerWidth, innerHeight, { type: THREE.HalfFloatType, samples: 0, stencilBuffer: true });
  const composer = new EffectComposer(renderer, target);
  composer.addPass(new RenderPass(scene, camera));
  const bloom = new UnrealBloomPass(new THREE.Vector2(innerWidth, innerHeight), 0.16, 0.3, 1.45);
  composer.addPass(bloom);
  composer.addPass(new OutputPass());
  // 模式切换期间会在基准值上叠加辉光尖峰，所以基准值要单独记，不能直接读 bloom.strength
  let bloomBase = TUNING.bloom.solid;
  // 特效总开关：关掉后 applyBloom 会把辉光压到 0，体积装饰也在各自更新处判断
  let fxEnabled = true;
  // ISOLATE 研究台态：背景、雾、布光、辉光都走独立一档
  let studyOn = false;
  let studyDeck = null;

  const currentMode = () => (blueprintOn ? 'blueprint' : xrayOn ? 'xray' : holoOn ? 'holo' : 'solid');
  // 辉光基准跟着当前模式走；调参面板改完 TUNING 后调一次就能实时看到。
  // 氛围只改增益，不改后处理链路：关掉"特效"也保留 35% 的基础光晕，
  // 不再一刀切成 0（那样车漆立刻变成塑料，之前那版就是这个问题）。
  function applyBloom() {
    const mode = currentMode();
    const mood = moodActive() ? moodOf(lightMood) : null;
    const gain = mood ? mood.bloom : 1;
    // 研究台单独一档：台面刻度与镀铬件会自发光，阈值要抬高一点才不糊成一片
    bloomBase = (studyOn ? 0.19 : TUNING.bloom[mode]) * gain;
    bloom.strength = bloomBase * (fxEnabled ? 1 : 0.35);
    bloom.threshold = (studyOn ? 1.12 : TUNING.bloomThreshold[mode]) - (gain - 1) * 0.22;
    bloom.enabled = true;
  }
  // 扫描 / 点火 / BOOST 的辉光尖峰都从这层"保底辉光"上叠加
  const bloomFloor = () => bloomBase * (fxEnabled ? 1 : 0.35);

  // 机位按汽车商业摄影的规范重排：摄影机压到轮轴—引擎盖高度之间（y 1.2 左右），
  // 用 30–32° 的竖直视角（≈ 42–48mm 等效）取 3/4，避免广角把车头拉大。
  // 注视点故意压到 0.18（车底附近）：画面里车会坐在安全区中央，而不是被底部控制台切掉。
  // 机位用「方向 + 距离」描述而不是死坐标：焦距固定时，距离决定车在画面里的占比。
  // 这样调构图只要改 dist，不会连机位高度一起漂。
  const views = {
    front: { dir: [0.66, 0.105, -0.744], dist: 9.65, target: [0, 0.06, 0], label: 'FRONT / 3⁄4' },
    side: { dir: [1, 0.062, 0.012], dist: 10.3, target: [0, 0.06, 0], label: 'PROFILE / SIDE' },
    rear: { dir: [-0.60, 0.108, 0.793], dist: 9.7, target: [0, 0.06, 0], label: 'REAR / 3⁄4' },
    top: { position: [0.01, 8.5, -0.01], target: [0, 0, 0], label: 'AERIAL / TOP' },
    interior: { position: [-1.55, 1.35, -0.2], target: [-0.2, 0.72, 0.15], label: 'COCKPIT / DRIVER' },
    engine: { position: [2.6, 1.8, 3.2], target: [0, 0.68, 1.1], label: 'POWERTRAIN / V8' },
  };
  // 把「方向 + 距离」解成实际坐标；也接受老式的 position 直给（top/interior/engine）
  function viewPoint(view) {
    if (view.position) return new THREE.Vector3(...view.position);
    return new THREE.Vector3(...view.dir).normalize().multiplyScalar(view.dist).add(new THREE.Vector3(...view.target));
  }
  const baseFov = () => (mobile() ? 50 : 31);
  const appliedShake = new THREE.Vector3();
  let igniteStart = 0;
  let boostStart = 0;
  const defaultMinDistance = controls.minDistance;

  // ——————————— 电影相机 V2.0 · 统一相机权威 ———————————
  // 旧版这里同时有三套写相机的东西：shotState（P0 弧线镜头）、cameraTween（视角补间）、
  // OrbitControls（每帧 update 按 minDistance 夹半径）。连点零件时互相拽，画面就回弹。
  // 现在位置 / 注视点 / 焦距全部由 CameraRig 从同一条 Hermite 轨迹算出来，
  // 播放期间连 controls.update() 都不执行 —— 物理上不存在争抢。
  let safeInsets = null;
  function safeRectNow() {
    // 开场遮幅会吃掉上下各 5%，构图求解必须把它算进安全区
    const chrome = document.documentElement.classList.contains('cine-chrome');
    const inset = chrome ? { top: innerHeight * 0.052, bottom: innerHeight * 0.052 } : safeInsets;
    return readSafeRect(inset);
  }
  const rig = createCameraRig({ camera, controls, baseFov, getSafeRect: safeRectNow });

  const captureCamera = () => rig.capture();
  const cancelShot = () => rig.stop({ handoff: true });

  // 兼容 P0 的调用约定（position / target / fovDelta）：内部仍然是同一条轨迹，
  // 0.95s 推进 + 0.9s 停靠，末两帧重合，速度收敛到 0。
  function focusShot(shot, { onDone = null, box = null, framing = 0.7 } = {}) {
    if (!shot) return null;
    const fov = baseFov() + (shot.fovDelta || 0);
    return rig.play({
      id: 'focus',
      framing,
      keys: [
        { t: 0.00, pos: shot.position, target: shot.target, fov },
        { t: 0.95, pos: shot.position, target: shot.target, fov },
        { t: 1.85, pos: shot.position, target: shot.target, fov },
      ],
    }, { box, framing, onDone });
  }

  // 不写死时长：从制图台回整车 9m、从特写回整车 2m，同一个 1.05s 会一边冲刺一边拖沓
  const restoreShot = (snapshot, onDone = null) => rig.restore(snapshot, { onDone });

  // 背景/雾色不硬切：模式切换时用约 200ms 过渡，避免扫描线两侧色差突兀
  const bgTarget = new THREE.Color(0x050607);
  let fogDensityTarget = 0.034;
  let scanStart = 0;
  let fovKick = 0;
  let lastFrameTime = 0;

  function tweenTo(position, target, duration = 1200, opts = {}) {
    return rig.moveTo(position.toArray(), target.toArray(), duration / 1000, opts);
  }
  // 沿当前视线把机位推远/拉近（拆解类镜头部件会飞出构图）。瞬时调整，不算镜头。
  function dolly(factor) { return rig.nudge(factor); }
  function setView(name, immediate = false) {
    const view = views[name];
    if (!view) return;
    const toTarget = new THREE.Vector3(...view.target);
    const toPosition = viewPoint(view);
    // 竖屏水平视野窄，机位后撤以保证整车入镜
    if (mobile()) toPosition.sub(toTarget).multiplyScalar(1.35).add(toTarget);
    controls.minDistance = defaultMinDistance;
    if (immediate) rig.jump({ position: toPosition, target: toTarget, fov: baseFov() }, { keepMin: true });
    else rig.moveTo(toPosition.toArray(), toTarget.toArray(), 1.45, { label: 'view', fov: baseFov() });
    return view;
  }
  // ——————————— ISOLATE：单件研究台 ———————————
  // 引擎由 main 创建后挂进来；这里只管环境、布光与机位。
  // 机位取 3/4 俯视：能看到 V 型开口的双 plenum、中央盾徽与下方排气弯管。
  // 俯角要够高才看得进 V 谷：低机位只能看到两片缸盖的外侧，双 plenum 全被挡住
  // 引擎是 3/4 俯视看 V 谷；轮毂要「贴到辐条高度」侧看，凹面与卡钳才读得出来
  const STUDY_SHOTS = {
    engine: { position: [1.95, 2.82, -1.28], target: [0, 0.60, 0.06], fov: 33, via: [0.62, 2.95, 2.30] },
    wheel: { position: [1.86, 1.26, 1.30], target: [0, 0.46, 0], fov: 29, via: [0.95, 1.80, 2.60] },
  };
  function attachStudy(root, deck, mount = {}) {
    const pos = mount.position || [0, 0.72, 0];
    const scale = mount.scale ?? 0.9;
    if (root) {
      root.position.set(pos[0], pos[1], pos[2]);
      root.scale.setScalar(scale);
      scene.add(root);
    }
    if (deck) {
      deck.position.set(0, 0, 0);
      scene.add(deck);
      studyDeck = deck;
      deck.visible = false;
    }
    return root;
  }
  function setStudy(on) {
    const value = Boolean(on);
    if (value === studyOn) return studyOn;
    studyOn = value;
    if (studyDeck) studyDeck.visible = value;
    // 制图台是更低的子状态：它有自己的深蓝黑场，退出时按当前空间还原
    if (value) {
      bgTarget.set(0x04090f);
      fogDensityTarget = 0.014;
      setGroundOn(false);
      hallEnabled = false;
    } else {
      applyEnv();
    }
    syncHall();
    blueprintGrid.visible = !value && blueprintOn;
    // 研究台允许贴到 1.1m 看缸盖细节；退出时恢复车展的下限
    controls.minDistance = value ? 1.15 : defaultMinDistance;
    if (!value) studyBaseDist = 0;
    applyLighting();
    applyBloom();
    return studyOn;
  }
  // 展开五层时画面会变高，镜头按基准距离后撤；factor=1 回到进入时的距离。
  // 用绝对基准距离而不是相对倍率，反复展开/合拢才不会漂移。
  let studyBaseDist = 0;
  function studyDolly(factor, duration = 820) {
    const target = controls.target.clone();
    const offset = camera.position.clone().sub(target);
    if (!studyBaseDist) studyBaseDist = offset.length();
    offset.setLength(studyBaseDist * factor);
    tweenTo(target.clone().add(offset), target, duration);
    controls.minDistance = Math.min(1.15, studyBaseDist * factor * 0.6);
  }
  // 推进到研究台机位；退出走 restoreShot 的反向回程
  function studyShot(subject = 'engine', opts = {}) {
    // 研究台转场也从镜头库取：先抬头脱离整车构图，再绕过尾翼俯冲到制图台，
    // 不再是"斜着直线插过去"（那条直线会从车身里穿过去）。
    const lib = opts.shot;
    if (lib) return rig.play(lib, { fromCurrent: true, framing: 0, onDone: opts.onDone });
    const shot = STUDY_SHOTS[subject] || STUDY_SHOTS.engine;
    return rig.moveTo(shot.position, shot.target, 1.6, {
      fov: mobile() ? shot.fov + 13 : shot.fov, label: 'study', onDone: opts.onDone,
    });
  }
  // 只给聚焦补光摆位、不动相机：镜头库的特写全靠这两盏灯塑形，
  // 缺了它们焦点部件就是一块平光（实测右前轮整片死黑）。
  function aimFocus(box) {
    if (!box || box.isEmpty()) return null;
    const center = box.getCenter(new THREE.Vector3());
    const size = box.getSize(new THREE.Vector3());
    const radius = Math.max(size.length() * 0.5, 0.22);
    const dir = camera.position.clone().sub(controls.target);
    if (dir.lengthSq() < 1e-5) dir.set(0.6, 0.5, 0.7);
    dir.normalize();
    // 强度按半径平方缩放：灯是跟着零件尺寸贴上去的，小零件灯更近，
    // 固定功率会把卡钳直接烧成一个白盘（实测）。
    const scale = Math.pow(THREE.MathUtils.clamp(radius / 0.5, 0.4, 2.0), 2);
    focusLight.position.copy(center).addScaledVector(dir, radius * 2.6).add(new THREE.Vector3(0, radius * 1.9, 0));
    focusLight.distance = Math.max(radius * 16, 2.6);
    focusLight.userData.power = THREE.MathUtils.clamp(30 * scale, 7, 44);
    focusLight2.position.copy(center).addScaledVector(dir, -radius * 2.8).add(new THREE.Vector3(0, radius * 1.0, 0));
    focusLight2.distance = Math.max(radius * 16, 2.6);
    focusLight2.userData.power = THREE.MathUtils.clamp(16 * scale, 4, 24);
    applyLighting();
    return { center: center.toArray(), radius: +radius.toFixed(3) };
  }

  // 部件聚焦：沿当前观察方向推近到该部件的包围盒，避免视角突然翻转
  function focusBox(box) {
    if (!box || box.isEmpty()) return null;
    const center = box.getCenter(new THREE.Vector3());
    const size = box.getSize(new THREE.Vector3());
    const radius = Math.max(size.length() * 0.46, 0.36);
    const direction = camera.position.clone().sub(controls.target);
    if (direction.lengthSq() < 1e-4) direction.set(0.82, 0.46, 0.98);
    direction.normalize();
    // 分布式部件（如四个车轮）包围盒接近整车，按包围盒拟合会反而后退；
    // 用当前视距的 0.76 作为上限，保证一定有"进入"的推近感
    const currentDistance = camera.position.distanceTo(controls.target);
    // 竖屏水平视野很窄，必须按"垂直/水平中更小的视角"拟合，否则整车会被切出画面
    const vFov = THREE.MathUtils.degToRad(camera.fov);
    const hFov = 2 * Math.atan(Math.tan(vFov * 0.5) * camera.aspect);
    const fitFov = Math.min(vFov, hFov);
    const fitted = radius / Math.tan(fitFov * 0.5) * 1.34;
    // 取"装得下包围盒"与"不比当前更远"的交集：紧凑部件推近，分布式部件只保证不裁切
    const distance = THREE.MathUtils.clamp(fitted, 1.05, Math.max(currentDistance, 1.05));
    const position = center.clone().addScaledVector(direction, distance);
    position.y = Math.max(position.y, center.y + radius * 0.22, 0.4);
    // 双点光贴着焦点部件的两侧，制造明暗交界，让金属件有立体感
    focusLight.position.copy(center).addScaledVector(direction, radius * 0.72).add(new THREE.Vector3(0, radius * 0.95, 0));
    focusLight.distance = Math.max(radius * 7, 2.4);
    focusLight.userData.power = 30;
    focusLight2.position.copy(center).addScaledVector(direction, -radius * 0.85).add(new THREE.Vector3(0, radius * 0.35, 0));
    focusLight2.distance = Math.max(radius * 7, 2.4);
    focusLight2.userData.power = 15;
    applyLighting();
    controls.minDistance = Math.min(defaultMinDistance, Math.max(0.55, distance * 0.86));
    tweenTo(position, center, 1250);
    return { center: center.toArray(), radius: +radius.toFixed(3) };
  }
  controls.addEventListener('start', () => {
    cancelShot();                 // 用户一上手，镜头导演立刻让位
    if (studio.onUserInteraction) studio.onUserInteraction();
  });

  function resize() {
    camera.aspect = innerWidth / innerHeight;
    camera.fov = baseFov();
    if (mobile()) camera.setViewOffset(innerWidth, innerHeight, 0, innerHeight * 0.085, innerWidth, innerHeight);
    else camera.clearViewOffset();
    camera.updateProjectionMatrix();
    renderer.setSize(innerWidth, innerHeight);
    composer.setSize(innerWidth, innerHeight);
    labelRenderer.setSize(innerWidth, innerHeight);
    invalidateSafeRect();         // HUD 面板位置随断点变化，构图安全区要重新量
  }
  addEventListener('resize', resize);
  resize();

  let blueprintOn = false;
  let xrayOn = false;
  let holoOn = false;
  let focusLightingOn = false;
  // 灯光只调强度、不切 visible：可见灯数量一变，three 会给场景里所有材质换一套
  // 带不同 NUM_*_LIGHTS 的着色器，首次切换要现场编译几十套程序（这里实测要好几秒）
  function applyLighting() {
    if (studyOn) {
      // 研究台：冷白顶光 + 青色轮廓 + 暖橙侧光；车展那套暖光全部退场
      key.intensity = 0.1;
      redRim.intensity = 0;
      redFill.intensity = 0;
      focusLight.intensity = 0;
      focusLight2.intensity = 0;
      // 冷顶光负责塑形，暖侧光负责「热」：排气与涡轮靠 0xff9a63 那盏打出橙边，
      // 冷暖对撞才有暴力感。首版把柔光开到 9.5，铝件全部过曝成白塑料，别再往上加。
      studyKey.intensity = 1.95;
      studyRim.intensity = 1.85;
      studyWarm.intensity = 1.55;
      studyUnder.intensity = 0.85;
      studySpot.intensity = 58;
      studyHeat.intensity = 42;
      markCineBase();
      return;
    }
    studyKey.intensity = 0;
    studyRim.intensity = 0;
    studyWarm.intensity = 0;
    studyUnder.intensity = 0;
    studySpot.intensity = 0;
    studyHeat.intensity = 0;
    focusLight.intensity = focusLightingOn ? (focusLight.userData.power || 0) : 0;
    focusLight2.intensity = focusLightingOn ? (focusLight2.userData.power || 0) : 0;
    // 记录基准：电影布光与光照氛围都在这个基准上做乘算，模式切换后依然成立。
    // key / redRim / redFill 不再在这里直接写强度 —— 唯一写入口是 applyCinemaLight，
    // 否则"基准"和"乘算结果"会互相污染。
    markCineBase();
    applyCinemaLight(0);
  }

  const studio = {
    scene, camera, renderer, composer, bloom, controls, setView, dolly, resize, focusBox,
    // P0 零件聚焦镜头：人工机位 + 避障弧线 + 分段时序 + 可打断 + 反向回程
    focusShot, cancelShot, restoreShot, captureCamera, aimFocus,
    // 电影相机 V2.0：唯一相机权威 + 随镜头切换的布光预设
    rig,
    setCinemaLight,
    // 空间环境（展厅/工程/座舱/风洞）：只覆盖底色、雾、地面与建筑，
    // 不影响单个模式的工程配色 —— 传 null 即回到当前模式的默认值
    setSpaceEnv(env = {}) {
      spaceEnv = {
        bg: env.bg ?? null,
        fog: env.fog ?? null,
        ground: env.ground ?? null,
        hall: env.hall !== false,
      };
      applyEnv();
      // 氛围只在展厅生效：进入工程/座舱/风洞时辉光要跟着回落到该空间的一档，
      // 否则夜战氛围的 1.45× 会跟着进座舱，把仪表烧成一片白。
      applyBloom();
      return { ...spaceEnv };
    },
    currentSpaceEnv: () => ({ ...spaceEnv }),
    // 光照氛围：只改乘算权重，不新增灯、不切 visible
    setLightMood,
    currentMood,
    // 硬复位：把所有「靠动画自己收尾」的瞬态量一次性归零。
    // 连点复位时，上一次的 BOOST、点火冲击、扫描尖峰还在跑，叠加起来就是越复越亮；
    // 只清 intensity 不够，焦距 / 曝光 / 电影混音 / 聚焦补光功率都要显式写回。
    resetTransient() {
      boostStart = 0;
      igniteStart = 0;
      fovKick = 0;
      appliedShake.set(0, 0, 0);
      shockwave.visible = false;
      camera.fov = baseFov();
      camera.updateProjectionMatrix();
      // 氛围、电影布光、曝光一起回到出厂态：只清辉光会留下"夜战"的红轮廓
      lightMood = 'gallery';
      CINE_LIGHTS.forEach((light) => {
        moodMix[light.name ?? ''] = 1;
        if (light.userData.studioColor) light.color.copy(light.userData.studioColor);
      });
      cinePreset = null;
      cineTarget = 0;
      cineMix = 0;
      exposureValue = 0.88;
      exposureTarget = 0.88;
      reflectValue = 0.65;
      reflectTarget = 0.65;
      renderer.toneMappingExposure = 0.88;
      mirror.material.uniforms.uReflect.value = 0.65;
      applyBloom();
      applyCinemaLight(0);
      bloom.strength = bloomBase * (fxEnabled ? 1 : 0.35);
      focusLight.userData.power = 0;
      focusLight2.userData.power = 0;
      focusLight.intensity = 0;
      focusLight2.intensity = 0;
      return true;
    },
    // 风洞流线：只在 AERO LAB 打开
    setAeroFlow(on) {
      aeroFlow.setVisible(!!on);
      return !!on;
    },
    setHallVisible(on) {
      hallEnabled = !!on;
      syncHall();
    },
    safeRect: safeRectNow,
    cinemaMix: () => cineApplied,
    shotActive: () => rig.isActive(),
    shotInfo: () => ({ label: rig.label(), progress: rig.progress(), speed: rig.speed(), metrics: rig.metrics() }),
    // ISOLATE 单件研究台：挂载、环境、机位
    attachStudy, setStudy, studyShot, studyDolly,
    studyActive: () => studyOn,
    // 调参面板改完辉光参数后调它，立刻按当前模式重新套用
    refreshBloom: applyBloom,
    // 空间标注：传入 [{ object, title, sub }]，把 CSS2D 标签挂到对应 3D 对象上。
    // 传 [] 或 null 清空。setLabelsVisible 控制显隐（不销毁）。
    // 标签直接挂到各自对象下（跟随部件拆解飞散），这里只保存引用做统一显隐。
    labelGroup: null,
    _labels: [],
    setLabels(entries) {
      if (!this.labelGroup) {
        // 标签真正的挂点是各自对象，这个 group 只是用来统一显隐的容器。
        // 不把 label add 进来（add 会夺走它原本的父级），只记引用。
        this.labelGroup = new THREE.Group();
        this.labelGroup.name = '__labels';
        this.labelGroup.visible = true;
        scene.add(this.labelGroup);
      }
      // 清掉旧标签
      this._labels.forEach((label) => label.removeFromParent());
      this._labels = [];
      (entries || []).forEach(({ object, title, sub }) => {
        if (!object) return;
        const el = document.createElement('div');
        el.className = 'part-label';
        el.innerHTML = `<b>${title}</b>${sub ? `<i>${sub}</i>` : ''}`;
        const label = new CSS2DObject(el);
        object.add(label);
        this._labels.push(label);
      });
    },
    setLabelsVisible(on) {
      this._labels.forEach((label) => { label.visible = !!on; });
    },
    // 特效总开关：辉光不再归零，只压到 35% 的基础光晕；体积光束由车灯与氛围决定。
    // 这样"关特效"是降噪而不是把画面变成塑料。
    setFx(on) {
      fxEnabled = !!on;
      applyBloom();
      return fxEnabled;
    },
    get fxOn() { return fxEnabled; },
    currentMode,
    onUserInteraction: null,
    // 蓝图模式：切到深蓝工程环境，关闭写实摄影棚的消耗型装饰
    setBlueprint(on) {
      blueprintOn = on;
      applyEnv();
      shockwave.visible = false;
      blueprintGrid.visible = on;
      applyLighting();
      applyBloom();
      return on;
    },
    update(time) {
      const dt = lastFrameTime ? Math.min(0.05, time - lastFrameTime) : 0.016;
      aeroFlow.update(dt);
      lastFrameTime = time;
      const bgLerp = 1 - Math.exp(-dt * 9);
      scene.background.lerp(bgTarget, bgLerp);
      scene.fog.color.lerp(bgTarget, bgLerp);
      scene.fog.density += (fogDensityTarget - scene.fog.density) * bgLerp;
      // 地面淡出比淡入快一点：进入技术视图时要干脆，回到实体时倒影慢慢浮起来更自然
      const groundLerp = 1 - Math.exp(-dt * (groundFadeTarget > groundFade ? TUNING.groundIn : TUNING.groundOut));
      groundFade += (groundFadeTarget - groundFade) * groundLerp;
      if (Math.abs(groundFadeTarget - groundFade) < 0.002) groundFade = groundFadeTarget;
      applyGroundFade();
      camera.position.sub(appliedShake);
      appliedShake.set(0, 0, 0);
      // 电影相机是唯一写入者：播放期间它自己写 position / target / fov，
      // 之后既不做目标点夹取，也不跑 controls.update()（否则半径会被夹回去）。
      applyCinemaLight(dt);
      const rigActive = rig.update(dt);
      if (!rigActive) {
        controls.target.x = THREE.MathUtils.clamp(controls.target.x, -1.6, 1.6);
        controls.target.y = THREE.MathUtils.clamp(controls.target.y, 0.15, 1.8);
        // 前灯 target z≈-1.90，必须放宽到 ±2.3，否则特写会被夹回 -1.8 偏出构图
        controls.target.z = THREE.MathUtils.clamp(controls.target.z, -2.3, 2.3);
        controls.update();
      }

      if (boostStart) {
        const t = (performance.now() - boostStart) / 1000;
        if (t > 1.5) {
          boostStart = 0;
          shockwave.visible = false;
          camera.fov = baseFov();
          camera.updateProjectionMatrix();
        } else {
          // FOV 冲击：瞬间拉宽再回弹，制造推背感
          const punch = Math.exp(-t * 3.2);
          camera.fov = baseFov() + 15 * punch;
          camera.updateProjectionMatrix();
          // 高频微震
          appliedShake.set(
            (Math.random() - 0.5) * 0.08 * punch,
            (Math.random() - 0.5) * 0.055 * punch,
            (Math.random() - 0.5) * 0.05 * punch
          );
          camera.position.add(appliedShake);
          // 冲击波向外扩散
          shockwave.scale.setScalar(1 + t * 9);
          shockwave.material.opacity = Math.max(0, 0.9 * (1 - t / 0.9));
        }
      }

      // 着车：不是"加速"，而是车被点着了 —— 冲击波更小更快，机头下沉后回弹
      if (igniteStart) {
        const t = (performance.now() - igniteStart) / 1000;
        if (t > 1.0) {
          igniteStart = 0;
          shockwave.visible = false;
          bloom.strength = bloomFloor();
          if (!rig.isActive()) {
            camera.fov = baseFov();
            camera.updateProjectionMatrix();
          }
        } else {
          const e = Math.min(1, t / 0.8);
          shockwave.scale.setScalar(0.55 + e * 2.9);
          shockwave.material.opacity = Math.max(0, 0.62 * (1 - e) * (1 - e));
          const punch = Math.exp(-t * 6);
          // 电影镜头自己管焦距：这里再写一次会和 rig 每帧打架，
          // 表现为点火瞬间焦距来回跳（实测单帧 4.5°）。冲击只保留机位抖动。
          if (!rig.isActive()) {
            camera.fov = baseFov() + 4.5 * punch;
            camera.updateProjectionMatrix();
          }
          appliedShake.set(
            (Math.random() - 0.5) * 0.028 * punch,
            (Math.random() - 0.5) * 0.02 * punch,
            (Math.random() - 0.5) * 0.018 * punch
          );
          camera.position.add(appliedShake);
          // 点火把画面顶亮一瞬，与排气火焰同步
          bloom.strength = bloomFloor() + TUNING.scanBoost * 0.55 * punch;
        }
      }

      if (scanStart) {
        const t = (performance.now() - scanStart) / 780;
        if (t >= 1) {
          scanStart = 0;
          scanGroup.visible = false;
          bloom.strength = bloomFloor();
          fovKick = 0;
        } else {
          const e = easeInOut(Math.min(1, t));
          // 光带从地面升起穿过整车，离场比进场慢，尾巴收得干净
          scanGroup.position.y = -0.1 + e * 2.2;
          const env = Math.min(1, t / 0.1) * (1 - Math.pow(Math.max(0, t - 0.5) / 0.5, 2));
          scanRing.material.opacity = 0.9 * env;
          scanRing2.material.opacity = 0.34 * env;
          scanDisc.material.opacity = 0.15 * env;
          scanGroup.scale.setScalar(1 + Math.sin(Math.min(1, t) * Math.PI) * 0.05);
          bloom.strength = bloomFloor() + TUNING.scanBoost * env;
          fovKick = 2.3 * Math.sin(Math.min(1, t / 0.62) * Math.PI);
        }
      }
      if (!boostStart && !igniteStart && !rig.isActive()) {
        // 收镜后保持镜头最后一帧的焦距（曾经在这里回落 baseFov，
        // 特写一结束画面就"缩一下"，尺寸突变就是这么来的）。
        // 切视角 / 复位会通过 rig.jump / moveTo 把焦距写回来。
        const fov = (rig.heldFov() || baseFov()) + fovKick;
        if (Math.abs(camera.fov - fov) > 0.002) {
          camera.fov = fov;
          camera.updateProjectionMatrix();
        }
      }

      dust.rotation.y = time * 0.006;
    },
    boost() {
      rig.stop({ handoff: true });
      boostStart = performance.now();
      shockwave.material.color.setHex(0xff4a26);
      shockwave.scale.setScalar(1);
      shockwave.visible = true;
    },
    // 着车瞬间：地面冲击波 + 机头下沉，量级比 BOOST 小，是"点火"不是"加速"
    ignition() {
      igniteStart = performance.now();
      shockwave.material.color.setHex(0xffc27a);
      shockwave.scale.setScalar(0.55);
      shockwave.visible = true;
    },
    // 由模式切换调用：一束光带自下而上扫过车身，切换瞬间被它完全盖住
    modeScan(color) {
      scanStart = performance.now();
      scanGroup.visible = true;
      scanGroup.position.y = -0.1;
      scanGroup.scale.setScalar(1);
      [scanRing, scanRing2, scanDisc].forEach((mesh) => mesh.material.color.set(color));
      scanRing.material.opacity = 0;
      scanRing2.material.opacity = 0;
      scanDisc.material.opacity = 0;
    },
    // 聚焦时其余部件变成不受光的幽灵体，红色轮廓光会成为唯一光源把轮胎染红，
    // 因此聚焦态收敛补光，让目标部件回到中性棚拍照明
    // 工程透视：撤掉写实布景与灯光，只留深空底与淡淡的地面网格
    // 全息扫描：黑青底、撤掉地面，让车体像悬在空中
    setHolo(on) {
      holoOn = on;
      applyEnv();
      blueprintGrid.visible = false;
      applyLighting();
      applyBloom();
      return on;
    },
    setXray(on) {
      xrayOn = on;
      applyEnv();
      blueprintGrid.visible = on;
      applyLighting();
      applyBloom();
      return on;
    },
    setFocusLighting(on) {
      // 幽灵材质不受光，提亮主光只会作用在焦点部件上
      focusLightingOn = on;
      applyLighting();
      // 聚焦是技术观察：撤掉地台、接触阴影与刻度环，让焦点部件悬在纯黑空间里。
      // 退出时若仍处在透视/蓝图/全息，地面必须继续保持关闭，不能硬开回来
      applyEnv();
      if (on) {
        fogDensityTarget = 0.02;
        setGroundOn(false);
        hallEnabled = false;
        syncHall();
      }
      // 金属件几乎没有漫反射，只靠点光会发黑；聚焦时提高环境反射让刹车盘/轮毂有实体感
      scene.environmentIntensity = on ? 1.85 : 0.78;
      return on;
    },
    // 逐行揭示用的投影工具：把世界 Y 投成屏幕像素，给 3D 光环定位
    screenBand(box) {
      if (!box || box.isEmpty()) return null;
      const center = box.getCenter(new THREE.Vector3());
      const probe = new THREE.Vector3();
      const project = (y) => {
        probe.set(center.x, y, center.z).project(camera);
        return (1 - probe.y) * 0.5 * innerHeight;
      };
      return { bottom: project(box.min.y), top: project(box.max.y), project };
    },
    // 设置屏幕空间切线（像素，从视口顶部算）；传 null 撤掉掩膜
    setRevealCut(screenY) {
      if (screenY === null || screenY === undefined) {
        revealMask.visible = false;
        return;
      }
      revealMask.visible = true;
      revealMaskMaterial.uniforms.uLine.value = Math.max(0, Math.min(1, screenY / innerHeight));
      revealMaskMaterial.uniforms.uUseCurve.value = 0;
      renderer.getDrawingBufferSize(revealSize);
      revealMaskMaterial.uniforms.uHeight.value = revealSize.y;
      revealMaskMaterial.uniforms.uWidth.value = revealSize.x;
    },
    // 传入每列切线高度（0..1，从视口顶部算）；传 null 退回水平直线
    setRevealCurve(values) {
      if (!values || !values.length) {
        revealMaskMaterial.uniforms.uUseCurve.value = 0;
        return;
      }
      const cols = resolveCutCols();
      // 列数变了就重建纹理，并同步着色器里的 uCols
      if (cols !== curveTexCols) {
        const next = makeCurveTexture(cols);
        revealCurveTexture.dispose();
        revealCurveTexture = next;
        curveTexCols = cols;
        revealMaskMaterial.uniforms.uCurve.value = next;
        revealMaskMaterial.uniforms.uCols.value = cols;
      }
      for (let i = 0; i < cols; i++) {
        const v = Math.max(0, Math.min(1, values[Math.min(i, values.length - 1)]));
        revealCurveData[i * 4] = v;
        revealCurveData[i * 4 + 1] = v;
        revealCurveData[i * 4 + 2] = v;
        revealCurveData[i * 4 + 3] = 1;
      }
      revealCurveTexture.needsUpdate = true;
      revealMaskMaterial.uniforms.uUseCurve.value = 1;
    },
    // 揭示阶段由外部逐帧给定高度，光带不再自己跑动画
    revealScan(y, weight, color) {
      scanStart = 0;
      const w = Math.max(0, Math.min(1, weight ?? 1));
      scanGroup.visible = w > 0.02;
      if (!scanGroup.visible) {
        bloom.strength = bloomFloor();
        return;
      }
      if (color !== undefined) [scanRing, scanRing2, scanDisc].forEach((mesh) => mesh.material.color.set(color));
      scanGroup.position.y = y;
      // 揭示时光带要在车身附近停留半秒，环太大就会变成一圈抢戏的光晕，收到车身尺度
      scanGroup.scale.setScalar(0.66 + 0.03 * Math.sin(Math.PI * w));
      scanRing.material.opacity = 0.5 * w;
      scanRing2.material.opacity = 0.18 * w;
      scanDisc.material.opacity = 0.085 * w;
      bloom.strength = bloomFloor() + 0.2 * Math.min(1, w * 1.5);
    },
    endRevealScan() {
      scanStart = 0;
      scanGroup.visible = false;
      bloom.strength = bloomFloor();
    },
    render() { composer.render(); labelRenderer.render(scene, camera); },
    setQuality(high) {
      renderer.setPixelRatio(Math.min(devicePixelRatio, high ? (mobile() ? 1.25 : 1.6) : 1));
      renderer.shadowMap.enabled = high;
      bloom.enabled = high;
      composer.setPixelRatio(renderer.getPixelRatio());
      resize();
    },
  };
  return studio;
}
