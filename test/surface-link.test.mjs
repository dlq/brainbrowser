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
  runInNewContext(readFileSync(path, "utf8"), { self });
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
    { ...mesh, labels: ["single"] }, { ...mesh, values: [42] }]) {
    assert.throws(() => createSurfaceLink(invalid, image, options));
  }
  assert.throws(() => createSurfaceLink(mesh, image, { ...options, maxDistanceMM: Infinity }));
});
