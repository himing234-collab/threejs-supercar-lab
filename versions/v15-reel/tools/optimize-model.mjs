// 构建期模型优化：dedup → weld → 分档 simplify（逐图元）→ prune → Draco 重编码
//
// 为什么分档（实测包围盒与三角面密度得出）：
//   · interior_light 单网格 52,534 面，占全车 14.6%，是贯穿车舱的灯带
//   · steering_leather / steering_carbon / steering_column 密度 2.9–3.6 万面/㎡
//   · 这些内饰被 opacity 0.93 的玻璃挡住，只有透视模式能看个轮廓
//   · body 80,566 面 / 密度 3,017，是主角，保真度优先
//
// 关键约束（改这里必须回头看 car.js）：
//  1. `body` / `glass` 在加载时由 extractDoors() 按平面切成「车身 + 左右车门」，
//     简化会让门缝切线变粗糙，所以这两个网格完全不碰。
//  2. 网格名称与层级必须保留：轮毂枢轴、部件拾取、聚焦都按名称/父子关系工作。
//  3. 模型没有内嵌贴图，只有 POSITION/NORMAL/TEXCOORD_0；TEXCOORD_0 仍被外部
//     AO 贴图使用，不能删，因此 meshoptimizer 的「按位置焊接」方案不适用。
//
// 用法：npm run model:opt  [--dry]
//       REORDER=1  额外做顶点缓存重排（视觉上会改蓝图线框，见下方说明）
//       SIMPLIFY=0 只做去重/焊接/重编码，不减面
import { NodeIO } from '@gltf-transform/core';
import { KHRONOS_EXTENSIONS, KHRDracoMeshCompression } from '@gltf-transform/extensions';
import { dedup, weld, reorder, prune, simplifyPrimitive } from '@gltf-transform/functions';
import { MeshoptSimplifier, MeshoptEncoder } from 'meshoptimizer';
import draco3d from 'draco3dgltf';
import { statSync } from 'node:fs';

// 源模型放 assets-src/，不进 public（否则 1.6MB 原始模型会被一起打进部署包）
const SRC = 'assets-src/ferrari_458.src.glb';
const OUT = 'public/models/ferrari_458.glb';

// 分档：ratio 是目标三角面比例，error 是允许误差（相对该网格自身半径）
const TIERS = [
  { label: 'protected 运行时切分，禁止简化', test: (n) => n === 'body' || n === 'glass', ratio: 1, error: 0 },
  {
    label: 'hidden    内饰，被玻璃挡住',
    test: (n) => /^(interior_light|interior_dark|leather|leather_red|carpet)$/.test(n) || /^steering_/.test(n),
    ratio: 0.10,
    error: 0.004,
  },
  {
    label: 'mechanical 机械件，处于暗部',
    test: (n) => /^(brakes?|nuts|plastic_gray|grills|wipers|metal)$/.test(n),
    ratio: 0.28,
    error: 0.0012,
  },
  {
    label: 'exterior  外露可见，保守',
    test: () => true,
    ratio: 0.45,
    error: 0.0004,
  },
];

const tierOf = (name) => TIERS.find((t) => t.test(name)) ?? TIERS[TIERS.length - 1];

const io = new NodeIO().registerExtensions(KHRONOS_EXTENSIONS).registerDependencies({
  'draco3d.decoder': await draco3d.createDecoderModule(),
  'draco3d.encoder': await draco3d.createEncoderModule(),
});

const doc = await io.read(SRC);
doc.setLogger({ debug() {}, info() {}, warn: (m) => console.warn('WARN', m), error: (m) => console.error('ERR', m) });

const primStats = (prim) => {
  const pos = prim.getAttribute('POSITION');
  const idx = prim.getIndices();
  return { tris: Math.round(idx ? idx.getCount() / 3 : pos.getCount() / 3), verts: pos.getCount() };
};

const snapshot = () => {
  const map = new Map();
  let tris = 0;
  let verts = 0;
  for (const mesh of doc.getRoot().listMeshes()) {
    const s = primStats(mesh.listPrimitives()[0]);
    tris += s.tris;
    verts += s.verts;
    map.set(mesh.getName(), { ...s, tier: tierOf(mesh.getName()).label });
  }
  return { tris, verts, map };
};

await MeshoptSimplifier.ready;
await MeshoptEncoder.ready;

const before = snapshot();
const srcSize = statSync(SRC).size;
console.log(`[原始] 三角面 ${before.tris.toLocaleString()} · 顶点 ${before.verts.toLocaleString()} · ${(srcSize / 1048576).toFixed(2)} MB`);

await doc.transform(dedup({}));
await doc.transform(weld({ tolerance: 0 }));
const welded = snapshot();
console.log(`[weld] 顶点 ${before.verts.toLocaleString()} → ${welded.verts.toLocaleString()}（${(((welded.verts - before.verts) / before.verts) * 100).toFixed(1)}%）`);

// 逐图元简化：simplify 变换没有 filter 参数，而 Root.listMeshes() 只读 JSON 数组，
// 摘节点也摘不掉，所以直接用导出的 simplifyPrimitive 自己控制作用域。
const tierTris = new Map();
for (const tier of TIERS) tierTris.set(tier.label, { before: 0, after: 0, prims: 0 });

for (const mesh of doc.getRoot().listMeshes()) {
  for (const prim of mesh.listPrimitives()) {
    const tier = tierOf(mesh.getName());
    const stat = tierTris.get(tier.label);
    const pre = primStats(prim);
    stat.before += pre.tris;
    stat.prims++;
    if (tier.ratio < 1 && process.env.SIMPLIFY !== '0') {
      simplifyPrimitive(prim, {
        simplifier: MeshoptSimplifier,
        ratio: tier.ratio,
        error: tier.error,
        lockBorder: true,
      });
    }
    stat.after += primStats(prim).tris;
  }
}

console.log('\n=== 分档结果 ===');
for (const [label, s] of tierTris) {
  if (!s.prims) continue;
  const pct = s.before ? (((s.before - s.after) / s.before) * 100).toFixed(1) : '0.0';
  console.log(`${label}  ${String(s.prims).padStart(3)} 图元  ${String(s.before).padStart(7)} → ${String(s.after).padStart(7)} 面  -${pct}%`);
}

// reorder 会改变三角面绘制顺序；蓝图线框是半透明叠加、不写深度，
// 结果依赖绘制顺序，因此默认关闭，仅在 REORDER=1 时启用
if (process.env.REORDER === '1') {
  await doc.transform(reorder({ encoder: MeshoptEncoder, target: 'performance' }));
}
await doc.transform(prune({}));

const after = snapshot();
console.log(`\n[结果] 三角面 ${before.tris.toLocaleString()} → ${after.tris.toLocaleString()}（-${(((before.tris - after.tris) / before.tris) * 100).toFixed(1)}%）`);
console.log(`[结果] 顶点   ${before.verts.toLocaleString()} → ${after.verts.toLocaleString()}（-${(((before.verts - after.verts) / before.verts) * 100).toFixed(1)}%）`);

// 保护网格必须一枚三角面都不能少
let protectedIntact = true;
for (const [name, s] of before.map) {
  if (s.tier.startsWith('protected')) {
    const now = after.map.get(name);
    if (!now || now.tris !== s.tris) {
      protectedIntact = false;
      console.log(`!! 保护网格被改动: ${name} ${s.tris} → ${now?.tris}`);
    }
  }
}
console.log(`[校验] body/glass 完整: ${protectedIntact ? '是' : '否'}`);

if (process.argv.includes('--dry')) {
  console.log('\n(dry run，未写文件)');
} else {
  doc
    .createExtension(KHRDracoMeshCompression)
    .setRequired(true)
    .setEncoderOptions({ method: KHRDracoMeshCompression.EncoderMethod.EDGEBREAKER, encodeSpeed: 5, decodeSpeed: 5 });
  await io.write(OUT, doc);
  const outSize = statSync(OUT).size;
  console.log(`\n[输出] ${(outSize / 1048576).toFixed(2)} MB（原始 ${(srcSize / 1048576).toFixed(2)} MB，${(((outSize - srcSize) / srcSize) * 100).toFixed(1)}%）`);
}
