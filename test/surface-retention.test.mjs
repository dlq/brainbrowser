// SPDX-License-Identifier: AGPL-3.0-or-later
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import test from "node:test";
import { setImmediate } from "node:timers/promises";
import * as THREE from "three";
import { parse } from "./parse-worker.mjs";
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

  test("surface setup rejects malformed coordinates and the reserved 16-bit restart index", () => {
    const indices = new Uint16Array([0,1,2]);
    for (const vertices of [new Float32Array(8), new Float32Array(9).fill(Infinity)]) {
      assert.throws(() => createSurface(THREE, { vertices, indices }), /finite XYZ triples/);
    }
    const vertices = new Float32Array(3 * 65536);
    indices[2] = 65535;
    assert.throws(() => createSurface(THREE, { vertices, indices }), /Uint32/);
    const surface = createSurface(THREE, { vertices, indices: new Uint32Array(indices) });
    assert.equal(surface.vertex(65535).index, 65535);
    surface.dispose();
  });

  test("invalid edits leave live scalars, colours, opacity and marker ownership intact", () => {
    const surface = createSurface(THREE, {
      vertices: new Float32Array([0,0,0, 1,0,0, 0,1,0]), indices: new Uint16Array([0,1,2])
    });
    const group = new THREE.Group(), marker = new THREE.Object3D();
    group.add(surface.object, marker);
    const blue = () => [0,0,1];
    surface.setScalars([1,2,3], blue);
    const color = surface.object.geometry.attributes.color;
    const before = color.array.slice(), version = color.version;
    for (const values of [[4,5], [4,5,NaN]]) {
      assert.throws(() => surface.setScalars(values, () => [1,0,0]), RangeError);
    }
    for (const bad of [[1,0], [1,0,2]]) {
      assert.throws(() => surface.setScalars([4,5,6], v => v === 6 ? bad : [1,0,0]), RangeError);
    }
    assert.deepEqual(color.array, before);
    assert.equal(color.version, version);
    assert.equal(surface.vertex(0).scalar, 1);
    assert.throws(() => surface.setOpacity(NaN), RangeError);
    assert.equal(surface.object.material.opacity, 1);
    assert.throws(() => surface.annotate(0, marker), /attached marker/);
    assert.throws(() => surface.annotate(0, group), /ancestor/);
    assert.equal(marker.parent, group);
    assert.equal(surface.object.parent, group);
    surface.dispose();
    assert.throws(() => surface.setScalars([1,2,3], blue), /disposed/);
    assert.equal(marker.parent, group);
  });

  test("picks follow the visible annotation group and a failed attachment leaves no marker", () => {
    const root = new THREE.Group(), label = new THREE.Group();
    const marker = new THREE.Mesh(new THREE.SphereGeometry(0.8), new THREE.MeshBasicMaterial());
    root.add(label);
    label.add(marker);
    for (const create of [createSurface, createLineSegments]) {
      const line = create === createLineSegments;
      const shape = create(THREE, { vertices: new Float32Array([0,0,0, 10,0,0, 0,10,0]),
        indices: new Uint16Array(line ? [0,1] : [0,1,2]) });
      shape.setScalars([71,92,47], () => [1,0,0]);
      marker.position.set(6, line ? 0 : 1, 2);
      const detach = shape.annotate(0, root);
      shape.object.scale.x = 2;
      shape.object.updateMatrixWorld(true);
      const origin = marker.getWorldPosition(new THREE.Vector3());
      origin.z += 3;
      const hits = new THREE.Raycaster(origin, new THREE.Vector3(0,0,-1)).intersectObject(shape.object, true);
      assert.deepEqual(shape.pick(hits), { index: 0, point: [0,0,0], scalar: 71, annotation: true });
      for (const node of [marker, marker.material, label, root]) {
        node.visible = false;
        assert.equal(shape.pick(hits).scalar, 92);
        node.visible = true;
      }
      detach();
      assert.equal(shape.pick(hits).scalar, 92);
      // A partial or stale host hit must not mask the next valid intersection.
      const hit = hits.find(entry => entry.object === shape.object);
      const invalid = line ? [undefined, -1, 0.5, 1, 2].map(index => ({ ...hit, index })) :
        [null, {}, ...[-1, 0.5, 3].map(a => ({ ...hit.face, a }))].map(face => ({ ...hit, face }));
      assert.equal(shape.pick(invalid), null);
      assert.equal(shape.pick([...invalid, hit]).scalar, 92);
      const fail = () => { throw new Error("Host rejected marker"); };
      root.addEventListener("added", fail);
      assert.throws(() => shape.annotate(0, root), /Host rejected marker/);
      root.removeEventListener("added", fail);
      assert.equal(root.parent, null);
      shape.dispose();
    }
    marker.geometry.dispose();
    marker.material.dispose();
  });

  test("incomplete surface and line setup releases owned buffers and materials exactly once", () => {
    for (const create of [createSurface, createLineSegments]) {
      const line = create === createLineSegments;
      const failure = new Error("host rejected colours");
      const disposed = [];
      let mesh;
      class Renderable extends (line ? THREE.LineSegments : THREE.Mesh) {
        constructor(geometry, material) {
          super(geometry, material);
          material.addEventListener("dispose", () => disposed.push(material));
          if (geometry) return; // The wireframe shares the fill geometry.
          mesh = this;
          this.geometry.addEventListener("dispose", () => {
            disposed.push(this.geometry);
            throw new Error("secondary disposal failure");
          });
          this.geometry.setAttribute = function (name, attribute) {
            THREE.BufferGeometry.prototype.setAttribute.call(this, name, attribute);
            if (name === "color") throw failure;
          };
        }
      }
      const data = { vertices: new Float32Array(9), indices: new Uint16Array(line ? [0,1] : [0,1,2]) };
      assert.throws(() => create({ ...THREE, Mesh: Renderable, LineSegments: Renderable }, data),
        error => error === failure);
      assert.equal(disposed.length, line ? 2 : 3);
      assert.equal(new Set(disposed).size, disposed.length);
      assert.deepEqual(mesh.children, []);
      assert.deepEqual(mesh.geometry.attributes, {});
      assert.equal(mesh.geometry.index, null);
    }
  });

  test("only visible marker faces intercept picks over a wireframe", () => {
    const surface = createSurface(THREE, {
      vertices: new Float32Array([0,0,0, 10,0,0, 0,10,0]), indices: new Uint16Array([0,1,2])
    });
    const geometry = new THREE.PlaneGeometry(2, 2).translate(6, 1, 2);
    geometry.addGroup(0, 3, 0);
    geometry.addGroup(3, 3, 1);
    const materials = [new THREE.MeshBasicMaterial(), new THREE.MeshBasicMaterial()];
    const marker = new THREE.Mesh(geometry, materials);
    surface.annotate(0, marker);
    surface.setWireframe(true);
    surface.object.updateMatrixWorld(true);
    // Both marker triangles cover positions nearest to original vertex 1.
    for (const [x, y, slot] of [[5.75, 1.5, 0], [6.25, 0.5, 1]]) {
      materials[slot].visible = false;
      const ray = new THREE.Raycaster(new THREE.Vector3(x,y,5), new THREE.Vector3(0,0,-1));
      const hits = ray.intersectObject(surface.object, true);
      assert.equal(hits[0].object, marker);
      assert.equal(hits[0].face.materialIndex, slot);
      assert.equal(surface.pick(hits).index, 1);
      materials[slot].visible = true;
      materials[1 - slot].visible = false;
      assert.equal(surface.pick(hits).index, 0);
    }
    surface.dispose();
    geometry.dispose();
    for (const material of materials) material.dispose();
  });

  test("a throwing host listener still releases both hemispheres and reports the first error", () => {
    const data = { vertices: new Float32Array([0,0,0, 1,0,0, 0,1,0]), indices: new Uint16Array([0,1,2]) };
    const model = createSurfaceModel(THREE, { left: data, right: data });
    const scene = new THREE.Scene();
    scene.add(model.object);
    const left = model.shape("left"), right = model.shape("right");
    const marker = new THREE.Object3D(), other = new THREE.Object3D();
    const first = new Error("marker removed");
    marker.addEventListener("removed", () => { throw first; });
    const detach = left.annotate(0, marker);
    left.annotate(1, other);
    const meshes = [left.object, right.object];
    const resources = meshes.flatMap(mesh => [mesh.geometry, mesh.material, mesh.children[0].material]);
    const disposed = [];
    for (const asset of resources) asset.addEventListener("dispose", () => disposed.push(asset));
    left.object.geometry.addEventListener("dispose", () => { throw new Error("geometry released"); });

    assert.throws(() => model.dispose(), error => error === first);
    model.dispose();
    detach();
    assert.equal(scene.children.length, 0);
    assert.equal(model.object.children.length, 0);
    assert.equal(marker.parent, null);
    assert.equal(other.parent, null);
    for (const mesh of meshes) {
      assert.equal(mesh.parent, null);
      assert.equal(mesh.children.length, 0);
      assert.equal(mesh.geometry.index, null);
      assert.deepEqual(mesh.geometry.attributes, {});
    }
    for (const asset of resources) assert.equal(disposed.filter(item => item === asset).length, 1);
  });
}

test("shared MNI line endpoints retain authored RGBA, original picks and scalar IDs", async () => {
  const model = await parse("mniobj", "L 1 3 0 0 0 1 0 0 2 0 0 2 1 1 0 0 1 0 1 0 0.5 2 4 0 1 1 2");
  const group = model.shapes[0];
  const input = { vertices: model.vertices, indices: group.indices, colors: model.colors, cornerColors: group.color };
  for (const cornerColors of [new Float32Array(4), new Float32Array(16).fill(NaN), new Float32Array(16).fill(2)]) {
    assert.throws(() => createLineSegments(THREE, { ...input, cornerColors }), /segment endpoint/);
  }
  const path = createLineSegments(THREE, input);
  try {
    const { geometry, material } = path.object;
    const rgba = [1,0,0,1, 1,0,0,1, 0,1,0,.5, 0,1,0,.5];
    assert.equal(geometry.index, null);
    assert.deepEqual([...geometry.attributes.position.array], [0,0,0, 1,0,0, 1,0,0, 2,0,0]);
    assert.deepEqual([...geometry.attributes.color.array], rgba);
    assert.equal(material.transparent, true);
    assert.equal(material.depthWrite, false);
    const pick = x => path.pick(new THREE.Raycaster(new THREE.Vector3(x,0,1), new THREE.Vector3(0,0,-1), 0, 2)
      .intersectObject(path.object).filter(hit => hit.index === (x < 1 ? 0 : 2)));
    assert.deepEqual(pick(.75).segment, [0,1]);
    assert.deepEqual(pick(1.25).segment, [1,2]);
    assert.equal(pick(.75).index, 1);
    assert.equal(pick(1.25).index, 1);
    path.setScalars([10,20,30], value => [value / 40, 0, 0]);
    assert.equal(path.vertex(1).scalar, 20);
    assert.deepEqual([...geometry.attributes.color.array], [.25,0,0,1, .5,0,0,1, .5,0,0,.5, .75,0,0,.5]);
    assert.deepEqual([...group.color], rgba, "original palette is immutable");
  } finally {
    path.dispose();
  }
});
