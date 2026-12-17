// SPDX-License-Identifier: AGPL-3.0-or-later
// Emit declarations for a strict host that re-exports concrete Three.js objects.
import * as THREE from "three";
import { createLineSegments, createSurface, type IndexedSurface } from "@brainbrowser/viewer/surface";

export function mount(scene: THREE.Scene, ray: THREE.Raycaster, input: IndexedSurface, pairs: Uint32Array) {
  const mesh = createSurface(THREE, input);
  const lines = createLineSegments(THREE, { vertices: input.vertices, indices: pairs });
  scene.add(mesh.object, lines.object);
  const marker = new THREE.Object3D();
  const hit = mesh.pick(ray.intersectObject(mesh.object));
  if (hit) mesh.annotate(hit.index, marker);
  const segment = lines.pick(ray.intersectObject(lines.object))?.segment;
  mesh.setWireframe(true);
  return { mesh, lines, segment };
}
