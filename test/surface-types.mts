// SPDX-License-Identifier: AGPL-3.0-or-later
// Emit declarations for a strict host that re-exports concrete Three.js objects.
import * as THREE from "three";
import { createLineSegments, createSurface, createSurfaceModel, type IndexedSurface } from "@brainbrowser/viewer/surface";

export function hardEdges(input: IndexedSurface, cornerNormals: Float32Array) {
  return createSurface(THREE, { ...input, cornerNormals });
}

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

export function hemispheres(scene: THREE.Scene, ray: THREE.Raycaster, left: IndexedSurface, right: IndexedSurface) {
  const model = createSurfaceModel(THREE, { left, right });
  scene.add(model.object);
  model.setView("lateral", model.center);
  model.separateHalves(5);
  const selection = model.pick(ray.intersectObject(model.object));
  if (selection) model.shape(selection.part)?.annotate(selection.index, new THREE.Object3D());
  return model;
}
