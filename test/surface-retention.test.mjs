// SPDX-License-Identifier: AGPL-3.0-or-later
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import test from "node:test";
import { setImmediate } from "node:timers/promises";
import * as THREE from "three";
import { createLineSegments, createSurface, createSurfaceModel } from "../build/viewer/surface.mjs";

// A host can keep an inactive handle or an entire cleanup stack for the
// lifetime of a panel. Neither should pin the arrays of a previous scan.
function mount(kind) {
  const vertices = new Float32Array(3 * 131072);
  const data = { vertices, indices: new Uint32Array(kind === "line" ? [0,1] : [0,1,2]) };
  const model = kind === "split" && createSurfaceModel(THREE, { left: data, right: data });
  const shape = model ? model.shape("left") : kind === "line" ?
    createLineSegments(THREE, data) : createSurface(THREE, data);
  const geometry = shape.object.geometry;
  const texture = new THREE.DataTexture(new Uint8Array(256 * 256 * 4), 256, 256);
  const marker = new THREE.Mesh(new THREE.PlaneGeometry(), new THREE.MeshBasicMaterial({ map: texture }));
  const detach = shape.annotate(1, marker);
  const refs = {
    vertices: vertices.buffer, indices: data.indices.buffer, colors: geometry.attributes.color.array.buffer,
    marker, texture: texture.image.data.buffer
  };
  if (kind !== "line") refs.normals = geometry.attributes.normal.array.buffer;
  if (kind === "detach") {
    detach();
    refs.mesh = shape.object;
  }
  (model || shape).dispose();
  const weak = Object.entries(refs).map(([name, target]) => [name, new WeakRef(target)]);
  return { shape: kind === "detach" ? null : shape, detach, weak };
}

if (process.argv[2] === "--probe") {
  const retained = ["surface", "line", "split", "detach"].map(mount);
  for (let n = 0; n < 5; n++) {
    await setImmediate();
    global.gc();
  }
  const survivors = retained.map(({ weak }) => weak.filter(([, ref]) => ref.deref()).map(([name]) => name));
  for (const { shape, detach } of retained) {
    detach();
    if (shape) assert.throws(() => shape.vertex(0), /disposed/);
  }
  assert.deepEqual(survivors, [[], [], [], []]);
} else {
  test("disposed surface handles and stale detach functions release mesh and marker buffers", () => {
    execFileSync(process.execPath, ["--expose-gc", import.meta.filename, "--probe"]);
  });
}
