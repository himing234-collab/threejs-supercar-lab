// 风洞流线（AERO LAB 空间专用）
//
// 明确是**视觉模拟**，不是流体计算：曲线的形状是手工给的三个剖面（车顶 / 侧面 / 车底），
// 沿 X 复制几道，再用「沿参数滚动的亮段」制造流动感。
// 这不是为了物理正确，是为了让风洞空间有它自己的语言 —— 否则它只是把全息模式换个名字。
//
// 实现上只有一个 LineSegments（1 个 draw call）：
// 每条曲线采样 64 段，把每段的参数 t 写进顶点属性，着色器里
// pow(fract(t - time), 6) 就是一段段向前跑的光条。

import * as THREE from 'three';

// 侧视剖面：[z, y]。z 负是车头。车身 z −2.35…+2.35、车顶 y≈1.20。
const PROFILES = {
  roof: [
    [-6.50, 0.45], [-4.40, 0.86], [-2.40, 1.26], [-0.60, 1.44],
    [0.80, 1.40], [2.20, 1.06], [3.60, 0.72], [5.00, 0.55],
  ],
  side: [
    [-6.50, 0.30], [-4.40, 0.46], [-2.40, 0.63], [-0.60, 0.75],
    [0.80, 0.81], [2.20, 0.70], [3.60, 0.56], [5.00, 0.48],
  ],
  floor: [
    [-6.50, 0.09], [-4.40, 0.13], [-2.40, 0.17], [-0.60, 0.20],
    [0.80, 0.20], [2.20, 0.18], [3.60, 0.16], [5.00, 0.15],
  ],
};

// 每个剖面复制到哪些 X 位置。车半宽约 0.95m。
const LANES = {
  roof: [-1.02, -0.62, -0.22, 0.18, 0.58, 0.98],
  side: [-1.22, -1.52, 1.22, 1.52],
  floor: [-0.62, 0.62],
};

const SEGMENTS = 64;

function makeCurve(points, x) {
  return new THREE.CatmullRomCurve3(
    points.map(([z, y]) => new THREE.Vector3(x, y, z)),
    false,
    'catmullrom',
    0.35
  );
}

export function createAeroFlow() {
  const positions = [];
  const params = [];
  const seeds = [];
  const v = new THREE.Vector3();

  Object.entries(PROFILES).forEach(([key, pts]) => {
    LANES[key].forEach((x, laneIndex) => {
      const curve = makeCurve(pts, x);
      const seed = (laneIndex * 0.37 + (key === 'roof' ? 0.0 : key === 'side' ? 0.21 : 0.63)) % 1;
      let prev = curve.getPoint(0, new THREE.Vector3());
      for (let i = 1; i <= SEGMENTS; i += 1) {
        const t1 = i / SEGMENTS;
        const next = curve.getPoint(t1, v.clone());
        const t0 = (i - 1) / SEGMENTS;
        positions.push(prev.x, prev.y, prev.z, next.x, next.y, next.z);
        params.push(t0, t1);
        seeds.push(seed, seed);
        prev = next;
      }
    });
  });

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('aT', new THREE.Float32BufferAttribute(params, 1));
  geometry.setAttribute('aSeed', new THREE.Float32BufferAttribute(seeds, 1));

  const material = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
      uOpacity: { value: 0 },
      uColor: { value: new THREE.Color(0x7fe6ff) },
    },
    vertexShader: `
      attribute float aT;
      attribute float aSeed;
      uniform float uTime;
      varying float vA;
      void main() {
        // 一段很窄的亮带沿参数向前跑；pow 让亮带边缘干净，不做成整条发光的管
        float head = fract(aT - uTime * 0.42 + aSeed);
        vA = pow(head, 7.0);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform vec3 uColor;
      uniform float uOpacity;
      varying float vA;
      void main() {
        if (vA < 0.004) discard;
        gl_FragColor = vec4(uColor, vA * uOpacity);
      }
    `,
  });

  const lines = new THREE.LineSegments(geometry, material);
  lines.name = '__aeroFlow';
  lines.frustumCulled = false;
  lines.visible = false;
  lines.renderOrder = 3;

  let target = 0;
  let mix = 0;

  return {
    object: lines,
    setVisible(on) {
      target = on ? 1 : 0;
      if (target > 0) lines.visible = true;
    },
    update(dt) {
      if (!lines.visible) return;
      mix += (target - mix) * (1 - Math.exp(-dt * 3.4));
      if (target === 0 && mix < 0.004) {
        mix = 0;
        lines.visible = false;
        return;
      }
      material.uniforms.uOpacity.value = 0.92 * mix;
      material.uniforms.uTime.value += dt;
    },
  };
}
