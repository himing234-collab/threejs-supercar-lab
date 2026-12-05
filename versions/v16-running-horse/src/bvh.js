import * as THREE from 'three';
import { computeBoundsTree, disposeBoundsTree, acceleratedRaycast } from 'three-mesh-bvh';

// three-mesh-bvh 的接入层。
// 两件事：把 computeBoundsTree / acceleratedRaycast 挂到 three 的原型上；
// 再给车身网格批量建 BVH —— 之后拾取走层次包围盒，曲面切线走平面求交。

let installed = false;

export function installBVH() {
  if (installed) return;
  installed = true;
  if (!THREE.BufferGeometry.prototype.computeBoundsTree) {
    THREE.BufferGeometry.prototype.computeBoundsTree = computeBoundsTree;
    THREE.BufferGeometry.prototype.disposeBoundsTree = disposeBoundsTree;
  }
  // 没有 boundsTree 的网格会自动回退到原生 raycast，所以全局替换是安全的
  if (THREE.Mesh.prototype.raycast !== acceleratedRaycast) {
    THREE.Mesh.prototype.raycast = acceleratedRaycast;
  }
}

/**
 * 给一组网格建 BVH（几何体共享时只建一次）。
 * @returns {{ meshes: number, triangles: number, ms: number }}
 */
export function buildBVH(objects, onProgress) {
  const start = performance.now();
  const done = new Set();
  let triangles = 0;
  objects.forEach((object, index) => {
    const geometry = object?.geometry;
    if (!object?.isMesh || !geometry?.attributes?.position) return;
    if (done.has(geometry)) return;
    done.add(geometry);
    if (!geometry.boundsTree) geometry.computeBoundsTree({ maxLeafTris: 12 });
    const position = geometry.attributes.position;
    triangles += (geometry.index ? geometry.index.count : position.count) / 3;
    if (onProgress) onProgress((index + 1) / objects.length);
  });
  const stats = { meshes: done.size, triangles: Math.round(triangles), ms: performance.now() - start };
  window.__BVH_BUILD__ = { ...stats, meshes: stats.meshes };
  return stats;
}

export function hasBVH(object) {
  return Boolean(object?.geometry?.boundsTree);
}
