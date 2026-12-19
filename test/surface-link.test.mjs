// SPDX-License-Identifier: AGPL-3.0-or-later
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { createNiftiGeometry } from "../build/geometry/nifti-volume.mjs";
import { createSurfaceLink } from "../build/geometry/surface-link.mjs";

// Run the repository's actual FreeSurfer ASCII parsers with a minimal worker port.
function parse(worker, data) {
  const path = new URL("../src/brainbrowser/workers/" + worker + ".worker.js", import.meta.url);
  let receive, result;
  const self = {
    addEventListener(name, callback) { assert.equal(name, "message"); receive = callback; },
    postMessage(message) { result = message; }
  };
  runInNewContext(readFileSync(path, "utf8"), { self, __coverage__: globalThis.__coverage__ });
  receive({ data: { data } });
  return result;
}

const surface = parse("freesurferasc", "#!ascii\n3 1\n0 0 0 0\n1 2 1 0\n2 2 0 0\n0 1 2 0\n");
const intensity = parse("freesurferasc.intensity", "0 0 0 0 2\n1 1 2 1 -1.25\n2 2 2 0 4\n");
const mesh = { ...surface, values: intensity.values, labels: ["start", "landmark", "end"] };
const matrix = [[0, -3, 0, 10], [2, 0, 0, 20], [0, 0, 4, 30]];
const image = createNiftiGeometry({
  type: "nifti", data: Float32Array.from({ length: 120 }, (_, i) => i),
  header: { time: { space_length: 2 }, nifti: {
    dimensions: [4, 5, 3], xyztUnits: 10, qform: { code: 0, qfac: 1 }, sform: { code: 1, matrix }
  } }
});
const registration = { surfaceToWorld: [[0, -3, 0, 7], [2, 0, 0, 22], [0, 0, 4, 30]] };
const point = { space: "worldMM", xyz: [1, 24, 34] };

test("FreeSurfer vertex, scalar and volume sample agree on a reflected and permuted landmark", () => {
  assert.deepEqual(Array.from(surface.shapes[0].indices), [0, 1, 2]);
  const link = createSurfaceLink(mesh, image, { registration, maxDistanceMM: 0 });
  const found = link.probeVertex(1, 1);
  assert.equal(found.linked, true);
  assert.equal(found.vertex, 1);
  assert.equal(found.label, "landmark");
  assert.equal(found.scalar, -1.25);
  assert.deepEqual(found.worldMM, point.xyz);
  assert.deepEqual(found.location.nearestStoredVoxel, [2, 3, 1]);
  assert.equal(found.value, 94); // 60 + 20 + 3*4 + 2
  assert.equal(found.distanceMM, 0);
  const reverse = link.probeVolume({ space: "rasVoxel", xyz: [1, 2, 1] });
  assert.equal(reverse.vertex, 1);
  assert.equal(reverse.value, 34);
  assert.equal(reverse.label, "landmark");
});

test("host cursor reuse preserves the original off-centre vertex and volume probes", () => {
  const location = { decoderCache: "host-only" };
  const host = { ...image, locate(position) {
    Object.assign(location, structuredClone(image.locate(position)));
    return location;
  } };
  const link = createSurfaceLink({ vertices: [1.5, 24, 34] }, host, {
    registration: "same-world", maxDistanceMM: .5
  });
  // The second lookup for distance uses the voxel centre at x=1.
  const vertex = link.probeVertex(0, 1);
  assert.equal(vertex.value, 94);
  assert.equal(vertex.distanceMM, .5);
  assert.deepEqual(vertex.location.worldMM, [1.5, 24, 34]);
  const volume = link.probeVolume(point);
  host.locate({ space: "storedVoxel", xyz: [0, 0, 0] });
  assert.deepEqual(volume.location, image.locate(point));
  assert.deepEqual(vertex.location, image.locate({ space: "worldMM", xyz: [1.5, 24, 34] }));
  for (const hit of [volume, vertex]) {
    assert.ok(Object.isFrozen(hit.location));
    assert.ok(Object.isFrozen(hit.location.worldMM));
  }
});

test("surface probes retain index-only locations when world geometry is unavailable", () => {
  const host = { ...image, locate(position) {
    return { ...image.locate(position), worldMM: null, rasVoxel: null };
  } };
  const hit = createSurfaceLink(mesh, host, { registration, maxDistanceMM: 1 })
    .probeVolume({ space: "storedVoxel", xyz: [2, 3, 1] });
  assert.equal(hit.reason, "missing-world");
  assert.equal(hit.location.worldMM, null);
  assert.equal(hit.location.rasVoxel, null);
  assert.deepEqual(hit.location.nearestStoredVoxel, [2, 3, 1]);
  assert.equal(hit.value, null);
});

test("invalid coordinates and unavailable voxel centres never trigger a surface measurement", () => {
  const host = {
    ...image,
    locate(position) {
      const hit = image.locate(position);
      return position.space === "worldMM" ? hit : { ...hit, worldMM: null };
    },
    sample() { assert.fail("unregistered sample"); }
  };
  const link = createSurfaceLink(mesh, host, { registration, maxDistanceMM: 1 });
  assert.equal(link.probeVolume({ space: "storedVoxel", xyz: [0, NaN, 0] }).reason, "invalid-position");
  assert.equal(link.probeVertex(1).reason, "missing-world");
});

test("registration is explicit and incompatible geometry does not select unrelated tissue", () => {
  for (const [input, reason] of [
    [undefined, "missing-registration"],
    [{ surfaceToWorld: [[0, 0, 0, 0], matrix[1], matrix[2]] }, "invalid-registration"],
    ["same-world", "out-of-bounds"]
  ]) {
    const link = createSurfaceLink(mesh, image, { registration: input, maxDistanceMM: 1 });
    assert.equal(link.probeVertex(1).reason, reason);
    assert.equal(link.probeVertex(1).value, null);
    assert.equal(link.probeVolume(point).vertex, null);
  }
  const config = { registration, maxDistanceMM: 1 };
  assert.equal(createSurfaceLink(null, image, config).probeVolume(point).reason, "missing-mesh");
  assert.equal(createSurfaceLink(null, image, config).probeVertex(0).reason, "missing-mesh");
  assert.equal(createSurfaceLink(mesh, null, config).probeVertex(0).reason, "missing-volume");
  const link = createSurfaceLink(mesh, image, config);
  assert.equal(link.probeVertex(3).reason, "invalid-vertex");
  assert.equal(link.probeVolume(point, 2).reason, "invalid-frame");
});

test("cutoff is inclusive in registered millimetres and nearest ties preserve the lower ID", () => {
  const vertices = [0.5, 24, 34, 1.5, 24, 34];
  const at = maxDistanceMM => createSurfaceLink({ vertices }, image, { registration: "same-world", maxDistanceMM });
  const close = at(0.5);
  const far = at(0.49);
  vertices[0] = 200;
  assert.equal(close.probeVolume(point).vertex, 0);
  assert.equal(close.probeVolume(point).distanceMM, 0.5);
  assert.equal(close.probeVertex(0).value, 34);
  assert.equal(close.probeVertex(0).scalar, null);
  assert.equal(far.probeVertex(0).reason, "too-far");
  assert.equal(far.probeVolume(point).reason, "too-far");
  assert.equal(far.probeVolume(point).vertex, null);
  assert.equal(far.probeVolume({ space: "worldMM", xyz: [1.4, 24, 34] }).vertex, 1);
});

test("reject incomplete coordinates, mismatched attributes and unbounded search radii", () => {
  const options = { registration, maxDistanceMM: 1 };
  for (const invalid of [{ vertices: [1] }, { vertices: [NaN, 1, 1] },
    { ...mesh, labels: ["single"] }, { ...mesh, labels: ["A", null, "C"] }, { ...mesh, values: [42] }]) {
    assert.throws(() => createSurfaceLink(invalid, image, options));
  }
  assert.throws(() => createSurfaceLink({ vertices: [0, Number.MAX_VALUE, 0] }, image, options),
    /Invalid registered coordinates/);
  assert.throws(() => createSurfaceLink(mesh, image, { ...options, maxDistanceMM: Infinity }));
});

test("missing scalar metadata never turns into a zero measurement", () => {
  for (const value of [null, "2", NaN, 0]) {
    const link = createSurfaceLink({ ...mesh, values: [2, value, 4] }, image, { registration, maxDistanceMM: 0 });
    assert.equal(link.probeVolume(point).scalar, value === 0 ? 0 : null);
  }
});

test("dense planar ties keep original vertex IDs and sample attributes after indexing", () => {
  // The root and most leaves contain duplicates at the same distance.
  const count = 2049;
  const vertices = new Float64Array(count * 3);
  const values = new Int16Array(count);
  const labels = Array.from({ length: count }, (_, i) => "site-" + i);
  for (let i = 0; i < count; i++) {
    vertices.set([i % 2 ? -1 : 1, 0, 0], i * 3);
    values[i] = i - 10;
  }
  vertices[0] = -4;
  const map = [[0.5, 0, 0, 1], [0, 2, 0, 24], [0, 0, 1, 34]];
  const link = createSurfaceLink({ vertices, values, labels }, image, {
    registration: { surfaceToWorld: map }, maxDistanceMM: 0.5
  });
  vertices.fill(0);
  values.fill(0);
  labels.fill("edited");
  map[0][3] = 50;
  const hit = link.probeVolume(point);
  assert.equal(hit.vertex, 1);
  assert.equal(hit.scalar, -9);
  assert.equal(hit.label, "site-1");
  assert.deepEqual(hit.worldMM, [0.5, 24, 34]);
  assert.equal(hit.distanceMM, 0.5);
  assert.equal(link.probeVertex(1).value, 34);
});

test("registered spatial index matches exhaustive lookup on a folded mesh under shear", () => {
  const vertices = [];
  const expected = [];
  for (let i = 0; i < 5000; i++) {
    const x = (i % 100) / 10, y = Math.floor(i / 100) / 10, z = Math.sin(2 * x + y);
    vertices.push(x, y, z);
    expected.push([x + 0.25 * y - 2, 22 + 0.5 * y, 34 - z * 2]);
  }
  const link = createSurfaceLink({ vertices }, image, {
    registration: { surfaceToWorld: [[1, 0.25, 0, -2], [0, 0.5, 0, 22], [0, 0, -2, 34]] },
    maxDistanceMM: 0.75
  });
  let linked = 0;
  for (let step = 0; step < 80; step++) {
    const xyz = [step % 10 - 2, 22 + step % 4, 31 + step % 7];
    let best = Infinity, id;
    expected.forEach(([x, y, z], i) => {
      const d = Math.hypot(x - xyz[0], y - xyz[1], z - xyz[2]);
      if (d < best) { best = d; id = i; }
    });
    const hit = link.probeVolume({ space: "worldMM", xyz });
    assert.ok(Math.abs(hit.distanceMM - best) < 1e-12);
    assert.equal(hit.vertex, best <= 0.75 ? id : null);
    if (hit.linked) linked++;
  }
  assert.ok(linked > 0 && linked < 80);
});
